// Developed by Cosmin
// kitsu · 24-hour presence rotation.
// The bot switches between online / idle / dnd on a daily schedule, each block
// with its own custom-status note. The schedule and timezone come from .env:
//   STATUS_TIMEZONE=Asia/Dhaka
//   STATUS_SCHEDULE=[{"start":"08:00","end":"18:00","status":"online","note":"{prefix}help · online"}, …]
// Set STATUS_SCHEDULE=off to keep the old fixed STATUS / ACTIVITY_TEXT instead.

const { ActivityType } = require('discord.js');
const config = require('../settings');
const tracker = require('./presenceTracker');

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const VALID_STATUS = new Set(['online', 'idle', 'dnd', 'invisible']);

const DEFAULT_SCHEDULE = [
    { start: '08:00', end: '18:00', status: 'online', note: '{prefix}help · online' },
    { start: '18:00', end: '23:00', status: 'idle',   note: '{prefix}help · around' },
    { start: '23:00', end: '08:00', status: 'dnd',    note: 'sleeping · back at 08:00' },
];

const LOG = '[presence]';

function parseTime(value) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
}

const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function normalizeBlock(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const start = parseTime(raw.start);
    const end = parseTime(raw.end);
    if (start === null || end === null) return null;
    const status = String(raw.status || '').toLowerCase();
    return {
        start,
        end,
        status: VALID_STATUS.has(status) ? status : 'online',
        note: String(raw.note ?? '').slice(0, 128),
    };
}

function readSchedule() {
    const raw = String(config.STATUS.schedule || '').trim();
    if (/^(off|false|0|no|disabled)$/i.test(raw)) return { enabled: false, blocks: [] };

    if (!raw) {
        return { enabled: true, blocks: DEFAULT_SCHEDULE.map(normalizeBlock).filter(Boolean) };
    }

    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) throw new Error('STATUS_SCHEDULE must be a JSON array');
        const blocks = parsed.map(normalizeBlock).filter(Boolean);
        if (!blocks.length) throw new Error('STATUS_SCHEDULE has no valid blocks');
        blocks.sort((a, b) => a.start - b.start);
        return { enabled: true, blocks };
    } catch (error) {
        console.error(`${LOG} ${error.message} — using the default daily schedule`);
        return { enabled: true, blocks: DEFAULT_SCHEDULE.map(normalizeBlock).filter(Boolean) };
    }
}

const { enabled: scheduled, blocks: BLOCKS } = readSchedule();
let TIMEZONE = String(config.STATUS.timezone || 'UTC').trim() || 'UTC';
try {
    new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE });
} catch (_) {
    console.error(`${LOG} invalid STATUS_TIMEZONE "${TIMEZONE}" — using UTC`);
    TIMEZONE = 'UTC';
}

function minutesNow(date = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: TIMEZONE,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        }).formatToParts(date);
        const hour = Number(parts.find((p) => p.type === 'hour')?.value);
        const minute = Number(parts.find((p) => p.type === 'minute')?.value);
        if (Number.isFinite(hour) && Number.isFinite(minute)) return (hour % 24) * 60 + minute;
    } catch (_) { /* invalid timezone, fall back to UTC */ }
    return date.getUTCHours() * 60 + date.getUTCMinutes();
}

function contains(block, minutes) {
    if (block.start < block.end) return minutes >= block.start && minutes < block.end;
    return minutes >= block.start || minutes < block.end; // crosses midnight
}

function fallbackBlock() {
    return {
        start: 0,
        end: 0,
        status: VALID_STATUS.has(config.STATUS.status) ? config.STATUS.status : 'online',
        note: config.STATUS.text || 'kitsu',
    };
}

function blockAt(date = new Date()) {
    const minutes = minutesNow(date);
    return BLOCKS.find((block) => contains(block, minutes)) || fallbackBlock();
}

function fill(template, block) {
    const status = block?.status || 'online';
    const fallback = config.STATUS.text || 'kitsu';
    return String(template || fallback)
        .replace(/\{prefix\}/g, config.PREFIX)
        .replace(/\{status\}/g, status)
        .slice(0, 128);
}

function current(date = new Date()) {
    const block = blockAt(date);
    return {
        ...block,
        label: `${clock(block.start)}–${clock(block.end)}`,
        note: fill(block.note, block),
    };
}

/** Minutes until the next scheduled block starts, and that block. */
function next(date = new Date()) {
    if (!scheduled || !BLOCKS.length) return null;
    const now = minutesNow(date);
    let best = null;
    for (const block of BLOCKS) {
        let wait = (block.start - now + 1440) % 1440;
        if (wait === 0) wait = 1440;
        if (!best || wait < best.wait) best = { wait, block };
    }
    if (!best) return null;
    return { minutes: best.wait, block: best.block, at: new Date(date.getTime() + best.wait * 60_000) };
}

/** 24 hourly cells (oldest → newest) for the planned schedule. */
function scheduleTimeline(date = new Date()) {
    const start = date.getTime() - DAY;
    const cells = [];
    for (let i = 0; i < 24; i++) cells.push(blockAt(new Date(start + i * HOUR + HOUR / 2)).status);
    return cells;
}

const botHistory = [];

function recordBot(status, note) {
    const last = botHistory[botHistory.length - 1];
    if (last && last.status === status && last.note === note) return;
    const at = Date.now();
    botHistory.push({ at, status, note });
    const cut = at - DAY;
    while (botHistory.length && botHistory[0].at < cut) botHistory.shift();
}

function apply(client) {
    if (!client?.user) return null;
    const block = current();
    try {
        client.user.setPresence({
            status: block.status,
            activities: block.note
                ? [{ type: ActivityType.Custom, name: 'Custom Status', state: block.note }]
                : [],
        });
        recordBot(block.status, block.note);
        tracker.record('global', client.user.id, block.status);
    } catch (error) {
        console.error(`${LOG} could not set presence:`, error?.message || error);
    }
    return block;
}

function start(client) {
    apply(client);
    if (client._kitsuStatusTimer) clearInterval(client._kitsuStatusTimer);
    client._kitsuStatusTimer = setInterval(() => apply(client), 30_000);
    client._kitsuStatusTimer.unref?.();
    return client._kitsuStatusTimer;
}

module.exports = {
    DAY, HOUR, VALID_STATUS, DEFAULT_SCHEDULE,
    scheduled, blocks: BLOCKS, timezone: TIMEZONE,
    fill, current, next, blockAt, scheduleTimeline,
    history: () => botHistory.slice(),
    start, apply,
};
