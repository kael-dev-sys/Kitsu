// Developed by Cosmin
// kitsu · keeps posted bot status panels fresh.
// A status card shows uptime, ping, network counts and the 24h timeline, so the
// message is re-rendered every minute while it stays around. Discord does not
// edit messages on its own, and this registry is in memory: a restart simply
// stops the old refreshes.
// Interval: STATUS_REFRESH_MS, default 1 minute, clamped to 1-5 minutes.

const { MessageFlags } = require('discord.js');

const V2 = MessageFlags.IsComponentsV2;
const DEFAULT_MS = 60_000;
const MIN_MS = 60_000;
const MAX_MS = 5 * 60_000;
const TTL = 24 * 60 * 60 * 1000;
const MAX_TRACKED = 100;

const tracked = new Map(); // messageId -> { message, render, at }
let timer = null;
let busy = false;

function interval() {
    const raw = Number(process.env.STATUS_REFRESH_MS);
    if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_MS;
    return Math.min(MAX_MS, Math.max(MIN_MS, raw));
}

function forget(id, error) {
    const code = error?.code ?? error?.rawError?.code;
    // 10008 unknown message, 50001 missing access, 50013 missing permissions:
    // the card cannot be edited again, so stop trying.
    if (!error || [10008, 50001, 50013].includes(code)) tracked.delete(id);
}

function tick() {
    if (busy || !tracked.size) return;
    busy = true;

    const now = Date.now();
    const entries = [...tracked.entries()];

    (async () => {
        for (const [id, entry] of entries) {
            if (now - entry.at > TTL) {
                tracked.delete(id);
                continue;
            }

            try {
                const card = await entry.render();
                await entry.message.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } });
            } catch (error) {
                // Rate limits and short outages recover on the next tick; a
                // deleted message or a lost permission does not.
                forget(id, error);
            }
        }
    })().finally(() => {
        busy = false;
    });
}

/** Start refreshing one posted status card every minute. */
function track(client, message, render) {
    if (!client || !message?.id || typeof message.edit !== 'function' || typeof render !== 'function') return null;

    if (tracked.size >= MAX_TRACKED) {
        const oldest = tracked.keys().next().value;
        if (oldest) tracked.delete(oldest);
    }

    tracked.set(message.id, { message, render, at: Date.now() });

    if (!timer) {
        timer = setInterval(tick, interval());
        timer.unref?.();
    }

    return message.id;
}

module.exports = { track, tick, interval, tracked };
