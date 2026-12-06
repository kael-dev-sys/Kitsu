// Developed by Cosmin
// kitsu · keeps posted bot status panels fresh.
// A status card shows uptime, ping, network counts and the 24h timeline, so the
// message is re-rendered every few minutes while it stays around. Discord does
// not edit messages on its own, and this registry is in memory: a restart simply
// stops the old refreshes.
// Interval: STATUS_REFRESH_MS, default 5 minutes, clamped to 3-5 minutes.

const { MessageFlags } = require('discord.js');

const V2 = MessageFlags.IsComponentsV2;
const DEFAULT_MS = 5 * 60_000;
const MIN_MS = 3 * 60_000;
const MAX_MS = 5 * 60_000;
const TTL = 24 * 60 * 60 * 1000;
const MAX_TRACKED = 100;

const tracked = new Map(); // messageId -> { client, channelId, guildId, render, at }
let timer = null;
let busy = false;

function interval() {
    const raw = Number(process.env.STATUS_REFRESH_MS);
    if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_MS;
    return Math.min(MAX_MS, Math.max(MIN_MS, raw));
}

async function edit(entry) {
    const channel = entry.client.channels.cache.get(entry.channelId)
        || await entry.client.channels.fetch(entry.channelId).catch(() => null);
    if (!channel?.messages) return false;

    const message = await channel.messages.fetch(entry.messageId).catch(() => null);
    if (!message) return false;

    const card = await entry.render();
    await message.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } });
    return true;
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
                if (!(await edit(entry))) tracked.delete(id);
            } catch (_) {
                // deleted message, missing permission, or a gateway hiccup:
                // keep trying, the next tick can recover from a short outage.
            }
        }
    })().finally(() => {
        busy = false;
    });
}

/** Start refreshing one posted status card every few minutes. */
function track(client, message, render) {
    if (!client || !message?.id || !message.channelId || typeof render !== 'function') return null;

    if (tracked.size >= MAX_TRACKED) {
        const oldest = tracked.keys().next().value;
        if (oldest) tracked.delete(oldest);
    }

    tracked.set(message.id, {
        client,
        channelId: message.channelId,
        guildId: message.guildId || null,
        render,
        at: Date.now(),
    });

    if (!timer) {
        timer = setInterval(tick, interval());
        timer.unref?.();
    }

    return message.id;
}

module.exports = { track, tick, interval, tracked };
