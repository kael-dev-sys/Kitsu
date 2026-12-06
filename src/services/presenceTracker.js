// Developed by Cosmin
// kitsu · 24-hour presence history.
// Discord does not send presence history, so we keep a small in-memory ring of
// status changes (online / idle / dnd / offline) for the last 24 hours. It starts
// empty when the process starts, then fills as presenceUpdate events arrive.
// The bot's own rotations are recorded under the "global" key by services/status.

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const MAX_EVENTS = 120;          // per person; normally far fewer in 24h
const MAX_USERS = 50_000;        // safety cap for very large bot fleets
const PRUNE_MS = 10 * 60 * 1000;

const store = new Map(); // "guildId:userId" → { at: [{ at, status }] }

const keyOf = (guildId, userId) => `${guildId}:${userId}`;

const EMOJI = { online: '🟢', idle: '🌙', dnd: '⛔', offline: '⚫' };
const LABEL = { online: 'Online', idle: 'Idle', dnd: 'DND', offline: 'Offline' };
const ORDER = ['online', 'idle', 'dnd', 'offline'];

const normal = (status) => (Object.prototype.hasOwnProperty.call(EMOJI, status) ? status : 'offline');

function trim(entry, now = Date.now()) {
    const cut = now - DAY;
    while (entry.at.length && entry.at[0].at < cut) entry.at.shift();
    if (entry.at.length > MAX_EVENTS) entry.at.splice(0, entry.at.length - MAX_EVENTS);
}

function record(guildId, userId, status, at = Date.now()) {
    if (!guildId || !userId) return;
    const statusNow = normal(status);
    const key = keyOf(guildId, userId);
    let entry = store.get(key);

    if (!entry) {
        if (store.size >= MAX_USERS) return;
        entry = { at: [] };
        store.set(key, entry);
    }

    const last = entry.at[entry.at.length - 1];
    if (last && last.status === statusNow) return;

    entry.at.push({ at, status: statusNow });
    trim(entry, at);
}

function history(guildId, userId, now = Date.now()) {
    const entry = store.get(keyOf(guildId, userId));
    if (!entry) return [];
    trim(entry, now);
    if (!entry.at.length) { store.delete(keyOf(guildId, userId)); return []; }
    return entry.at.map((event) => ({ ...event }));
}

function statusAt(events, time) {
    for (let i = events.length - 1; i >= 0; i--) {
        if (events[i].at <= time) return events[i].status;
    }
    return null;
}

/**
 * 24 hourly cells (oldest → newest), plus a short duration summary.
 * Cells before the first recorded change are null and render as ⬜.
 */
function timeline(guildId, userId, now = Date.now()) {
    const events = history(guildId, userId, now);
    const start = now - DAY;
    const cells = [];
    const counts = {};

    for (let i = 0; i < 24; i++) {
        // Use the end of each hour block; the newest block uses "now" so a
        // change recorded this second is visible immediately.
        const at = i === 23 ? now : start + (i + 1) * HOUR - 1;
        const status = statusAt(events, at);
        cells.push(status);
        if (status) counts[status] = (counts[status] || 0) + 1;
    }

    const known = cells.filter(Boolean).length;
    const bar = cells.map((status) => (status ? EMOJI[status] : '⬜')).join('');
    const summary = ORDER
        .filter((status) => counts[status])
        .map((status) => `${counts[status]}h ${LABEL[status]}`)
        .join(' · ');

    return { cells, bar, counts, summary, known, coverage: known / 24, events: events.length };
}

function seed(client) {
    for (const guild of client.guilds.cache.values()) {
        for (const presence of guild.presences.cache.values()) {
            const member = guild.members.cache.get(presence.userId);
            if (!presence.userId || member?.user?.bot) continue;
            record(guild.id, presence.userId, presence.status || 'offline');
        }
    }
}

function prune() {
    const now = Date.now();
    for (const [key, entry] of store) {
        trim(entry, now);
        if (!entry.at.length) store.delete(key);
    }
}

const timer = setInterval(prune, PRUNE_MS);
timer.unref?.();

module.exports = { record, history, timeline, seed, prune, EMOJI, LABEL, MAX_EVENTS, MAX_USERS };
