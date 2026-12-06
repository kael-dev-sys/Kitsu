// Developed by Cosmin
// kitsu · renders the shared status panels used by `,status` and /general status.

const { ActivityType } = require('discord.js');
const ui = require('./ui');
const status = require('./status');
const tracker = require('./presenceTracker');
const netStats = require('./networkStats');
const emojis = require('./emojiMap');

const number = (value) => (Number(value) || 0).toLocaleString('en-US');

const ICON = {
    online: 'success',
    idle: 'timer',
    dnd: 'error',
    offline: 'info',
    invisible: 'info',
};

const statusIcon = (value) => emojis[ICON[value] || 'info'] || '';
const line = (key, text) => (emojis[key] ? `${emojis[key]} ${text}` : text);

const META = {
    online: { mark: 'O', label: 'Online' },
    idle: { mark: 'I', label: 'Idle' },
    dnd: { mark: 'D', label: 'Do Not Disturb' },
    offline: { mark: '-', label: 'Offline' },
    invisible: { mark: '-', label: 'Invisible' },
};

const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const meta = (value) => META[value] || META.offline;

function duration(ms) {
    const total = Math.max(0, Math.floor(Number(ms) / 1000));
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const parts = [];
    if (d) parts.push(`${d}d`);
    if (h) parts.push(`${h}h`);
    if (m) parts.push(`${m}m`);
    return parts.join(' ') || `${total}s`;
}

function until(date) {
    if (!date) return null;
    const minutes = Math.max(0, Math.round((date.getTime() - Date.now()) / 60_000));
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h ? `${h}h ${m}m` : `${m}m`;
}

function historyLine(bar, summary, known) {
    if (!known) {
        return 'No presence history yet. The timeline fills in while the bot stays online.';
    }
    const tracked = known < 24 ? `\n${ui.sub(`${known}/24 hours tracked since the bot started`)}` : '';
    return `${bar}\n${summary || 'No status changes'}${tracked}`;
}

/** The bot's own status, uptime, network stats, guard coverage and 24h availability. */
async function bot(client, guild = null) {
    const block = status.current();
    const next = status.next();
    const now = meta(block.status);
    const avatar = client.user.displayAvatarURL({ size: 256 });
    const net = netStats.collect(client);
    const guard = await netStats.guardTotals();
    const here = guild ? await netStats.guardFor(guild.id) : null;

    const c = ui.box('base');
    const heading = [statusIcon(block.status), `**${now.label}**`].filter(Boolean).join(' ');
    c.addSectionComponents(
        ui.section(
            `### ${client.user.username} · status\n${heading}` +
            (block.note ? `\n${block.note}` : ''),
            avatar
        )
    );

    c.addSeparatorComponents(ui.sep());
    c.addTextDisplayComponents(ui.text([
        `**Uptime:** \`${duration(client.uptime)}\``,
        `**Ping:** \`${client.ws.ping >= 0 ? `${client.ws.ping} ms` : '—'}\``,
        next ? line('timer', `**Next switch:** ${meta(next.block.status).label} in \`${until(next.at)}\` (${clock(next.block.start)})`) : null,
    ].filter(Boolean).join('\n')));

    c.addSeparatorComponents(ui.sep());
    const activityBits = [
        line('success', `\`${number(net.online)}\` online`),
        net.streaming ? line('stats_activity', `\`${number(net.streaming)}\` streaming`) : null,
        net.listening ? line('music_play', `\`${number(net.listening)}\` listening`) : null,
        net.playing ? `\`${number(net.playing)}\` playing` : null,
        net.watching ? `\`${number(net.watching)}\` watching` : null,
    ].filter(Boolean);
    const activityLine = activityBits.length > 1
        ? activityBits.join(' · ')
        : `${activityBits[0]} · quiet right now, no games, streams or music`;
    c.addTextDisplayComponents(ui.text([
        `**Network**`,
        line('home', `\`${number(net.servers)}\` servers`) + ' · ' +
            line('stats_membership', `\`${number(net.humans)}\` members protected`) +
            (net.bots ? ` · \`${number(net.bots)}\` bot${net.bots === 1 ? '' : 's'}` : ''),
        activityLine,
        guard.available
            ? line('cat_security', `**Guard:** Antinuke \`${number(guard.antinuke)}/${number(net.servers)}\` · Automod \`${number(guard.automod)}/${number(net.servers)}\``)
            : null,
        here?.available
            ? `**This server:** ${here.antinuke ? 'Antinuke on' : 'Antinuke off'} · ${here.automod ? 'Automod on' : 'Automod off'}`
            : null,
    ].filter(Boolean).join('\n')));

    if (status.scheduled && status.blocks.length) {
        const lines = status.blocks.map((blockItem) => {
            const active = blockItem.start === block.start && blockItem.end === block.end;
            const itemMeta = meta(blockItem.status);
            const note = status.fill(blockItem.note, blockItem);
            return `${active ? '>' : '-'} **${itemMeta.label}** · \`${clock(blockItem.start)}–${clock(blockItem.end)}\`${note ? ` · ${note}` : ''}`;
        }).join('\n');

        const planBar = status.scheduleTimeline().map((value) => meta(value).mark).join('');
        c.addSeparatorComponents(ui.sep());
        c.addTextDisplayComponents(ui.text(
            `**24h schedule** · ${status.timezone}\n${lines}\n\n${planBar}\n${ui.sub('O online · I idle · D dnd')}`
        ));
    }

    const history = tracker.timeline('global', client.user.id);
    c.addSeparatorComponents(ui.sep());
    c.addTextDisplayComponents(ui.text(
        `**Last 24h availability**\n${historyLine(history.bar, history.summary, history.known)}`
    ));

    return c;
}

/** A member's current presence, note, platforms, activities and 24h timeline. */
async function user(client, guild, user, member) {
    if (user.id === client.user.id) return bot(client, guild);

    const presence = member?.presence;
    const statusNow = presence?.status || 'offline';
    const now = meta(statusNow);
    const avatar = user.displayAvatarURL({ size: 256 });

    const platforms = [];
    if (presence?.clientStatus?.desktop) platforms.push('Desktop');
    if (presence?.clientStatus?.mobile) platforms.push('Mobile');
    if (presence?.clientStatus?.web) platforms.push('Browser');

    const custom = presence?.activities?.find((activity) => activity.type === ActivityType.Custom);
    const note = custom?.state || custom?.name || '';
    const activities = (presence?.activities || [])
        .filter((activity) => activity.type !== ActivityType.Custom)
        .map((activity) => {
            if (activity.type === ActivityType.Playing) return `Playing ${activity.name}`;
            if (activity.type === ActivityType.Streaming) return `Streaming ${activity.name}`;
            if (activity.type === ActivityType.Listening) return `Listening to ${activity.name}`;
            if (activity.type === ActivityType.Watching) return `Watching ${activity.name}`;
            if (activity.type === ActivityType.Competing) return `Competing in ${activity.name}`;
            return activity.name;
        });

    if (guild && member) tracker.record(guild.id, user.id, statusNow);

    const c = ui.box('base');
    const heading = [statusIcon(statusNow), `**${now.label}**`].filter(Boolean).join(' ');
    c.addSectionComponents(
        ui.section(
            `### ${user.displayName} · status\n${heading}` +
            (note ? `\n${note}` : ''),
            avatar
        )
    );

    c.addSeparatorComponents(ui.sep());
    c.addTextDisplayComponents(ui.text([
        `**Platform:** ${platforms.length ? platforms.join(', ') : 'None (offline)'}`,
        `**Custom status:** ${note || 'None'}`,
        activities.length ? `**Activity:** ${activities.join(' · ')}` : null,
    ].filter(Boolean).join('\n')));

    const history = guild
        ? tracker.timeline(guild.id, user.id)
        : { bar: '', summary: '', known: 0 };

    c.addSeparatorComponents(ui.sep());
    c.addTextDisplayComponents(ui.text(
        `**Last 24h presence**\n${historyLine(history.bar, history.summary, history.known)}`
    ));

    return c;
}

module.exports = { bot, user, duration, META };
