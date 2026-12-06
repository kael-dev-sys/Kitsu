// Developed by Cosmin
// kitsu · live network numbers shown on the bot status panel.
// Everything here is read from the gateway cache: servers, protected members,
// how many people are online / streaming / listening, and how many servers have
// antinuke or automod switched on (the guard numbers come from the database).

const { ActivityType } = require('discord.js');

const CACHE_MS = 20_000;
const GUARD_MS = 60_000;

let presenceCache = { at: 0, client: null, data: null };
let guardCache = { at: 0, data: null };
const guildGuardCache = new Map();

const count = (value) => Math.max(0, Number(value) || 0);

/** Servers, members and live activity counts, cached briefly. */
function collect(client) {
    if (
        presenceCache.data &&
        presenceCache.client === client &&
        Date.now() - presenceCache.at < CACHE_MS
    ) {
        return presenceCache.data;
    }

    let servers = 0;
    let members = 0;
    let bots = 0;
    let online = 0;
    let streaming = 0;
    let listening = 0;
    let playing = 0;
    let watching = 0;

    for (const guild of client.guilds.cache.values()) {
        servers++;
        members += count(guild.memberCount || guild.members.cache.size);

        for (const member of guild.members.cache.values()) {
            if (member.user?.bot) bots++;
        }

        for (const presence of guild.presences.cache.values()) {
            if (presence.user?.bot) continue;
            if (!presence.status || presence.status === 'offline') continue;

            online++;
            const activities = presence.activities || [];
            if (activities.some((activity) => activity.type === ActivityType.Streaming)) streaming++;
            if (activities.some((activity) => activity.type === ActivityType.Listening)) listening++;
            if (activities.some((activity) => activity.type === ActivityType.Playing)) playing++;
            if (activities.some((activity) => activity.type === ActivityType.Watching)) watching++;
        }
    }

    const data = {
        servers,
        members,
        bots,
        humans: Math.max(0, members - bots),
        online,
        streaming,
        listening,
        playing,
        watching,
    };

    presenceCache = { at: Date.now(), client, data };
    return data;
}

/** How many servers currently guard with antinuke / automod. */
async function guardTotals() {
    if (guardCache.data && Date.now() - guardCache.at < GUARD_MS) return guardCache.data;

    try {
        const { AntinukeConfig, AutomodConfig } = require('../database/schemas');
        const [antinuke, automod] = await Promise.all([
            AntinukeConfig.count({ where: { enabled: true } }),
            AutomodConfig.count({ where: { enabled: true } }),
        ]);
        guardCache = { at: Date.now(), data: { available: true, antinuke, automod } };
    } catch (_) {
        guardCache = { at: Date.now(), data: { available: false, antinuke: 0, automod: 0 } };
    }

    return guardCache.data;
}

/** Guard state for one server, used for the "this server" line. */
async function guardFor(guildId) {
    if (!guildId) return null;

    const hit = guildGuardCache.get(guildId);
    if (hit && Date.now() - hit.at < GUARD_MS) return hit.data;

    try {
        const { AntinukeConfig, AutomodConfig } = require('../database/schemas');
        const [antinuke, automod] = await Promise.all([
            AntinukeConfig.findOne({ where: { guildId }, attributes: ['enabled'] }).catch(() => null),
            AutomodConfig.findOne({ where: { guildId }, attributes: ['enabled'] }).catch(() => null),
        ]);
        const data = {
            available: true,
            antinuke: !!antinuke?.enabled,
            automod: !!automod?.enabled,
        };
        guildGuardCache.set(guildId, { at: Date.now(), data });
        return data;
    } catch (_) {
        return { available: false, antinuke: false, automod: false };
    }
}

module.exports = { collect, guardTotals, guardFor };
