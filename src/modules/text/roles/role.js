// Developed by Cosmin
// kitsu — role: unified role management (prefix-first, slash via a single input line).

const {
    SlashCommandBuilder,
    PermissionFlagsBits,
} = require('discord.js');
const ui = require('../../../services/ui');
const rt = require('../../../services/roleTools');

const HISTORY = new Map();   // guildId:userId -> [{ action, role, by, at }]
const TEMP = new Map();     // key -> { timeout, expiresAt, roleId, userId, guildId }
const LOCKED = new Set();   // guildId:roleId
const LIMITS = new Map();   // guildId:roleId -> number

const USAGE = [
    '`role <@user> <role1, role2>` · `role assign <@user> <role1, role2>` · `role remove <@user> <role1, role2>`',
    '`role create <name1, name2>` · `role delete <roles | all>` · `role edit <@role>`',
    '`role info <@role>` · `role icon <@role>` · `role history <@user> [page]`',
    '`role limit <@role> [max|0]` · `role lock <@role>`',
    '`role autorole add <@role> <add|remove> <everyone|humans|bots> [delay] [remove_on_change]`',
    '`role autorole list` · `remove <@role>` · `reset`',
    '`role mass <all|humans|bots> <@role> <add|remove>` · `role mass cancel`',
    '`role temp assign <@user> <@role> <duration> [reason]` · `role temp extend <@user> <@role> <duration>`',
];

function usageCard() {
    return ui.card({ title: 'Role Management', lines: USAGE });
}

function histKey(guildId, userId) { return `${guildId}:${userId}`; }
function roleKey(guildId, roleId) { return `${guildId}:${roleId}`; }
function tempKey(guildId, userId, roleId) { return `${guildId}:${userId}:${roleId}`; }

function logHistory(guildId, userId, action, role, by) {
    const k = histKey(guildId, userId);
    const arr = HISTORY.get(k) || [];
    arr.unshift({ action, role: role.name, roleId: role.id, by, at: Date.now() });
    if (arr.length > 30) arr.length = 30;
    HISTORY.set(k, arr);
}

function parseDuration(s) {
    const m = String(s || '').match(/^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
    if (!m || !m[0]) return null;
    const d = Number(m[1] || 0), h = Number(m[2] || 0), mn = Number(m[3] || 0), sc = Number(m[4] || 0);
    const ms = ((d * 24 + h) * 60 + mn) * 60 * 1000 + sc * 1000;
    return ms > 0 ? ms : null;
}

async function parseUser(guild, token) {
    const m = String(token || '').match(/^<@!?(\d+)>$/) || String(token || '').match(/^(\d{15,22})$/);
    if (m) {
        const id = m[1];
        const cached = guild.members.cache.get(id);
        if (cached) return cached;
        try { return await guild.members.fetch(id); } catch (_) {}
    }
    const q = String(token || '').replace(/^@/, '').trim().toLowerCase();
    if (q) {
        const byCache = guild.members.cache.find(mem =>
            mem.user?.username?.toLowerCase() === q ||
            mem.displayName?.toLowerCase() === q);
        if (byCache) return byCache;
    }
    return null;
}

function parseRoles(guild, tokens) {
    const out = [];
    for (const t of tokens) {
        for (const part of String(t).split(',')) {
            const r = rt.findRole(guild, part.trim());
            if (r && !out.includes(r)) out.push(r);
        }
    }
    return out;
}

function splitArgs(str) { return String(str || '').trim().split(/\s+/).filter(Boolean); }

async function doAssign(message, member, target, roles, remove) {
    const { guild, author } = message;
    const verb = remove ? 'Removed' : 'Assigned';
    const okList = [], failList = [];
    for (const role of roles) {
        const blocked = rt.roleBlocked(guild, member, role);
        if (blocked) { failList.push(`${role} (${blocked})`); continue; }
        try {
            if (remove) await target.roles.remove(role, `role by ${author.tag}`);
            else await target.roles.add(role, `role by ${author.tag}`);
            okList.push(role);
            logHistory(guild.id, target.id, remove ? 'remove' : 'assign', role, author.tag);
        } catch (e) {
            failList.push(`${role} (${String(e.message || e).slice(0, 60)})`);
        }
    }
    const lines = [];
    if (okList.length) lines.push(`${ui.emojis?.success || '✓'} **${verb}** ${okList.join(', ')} ${remove ? 'from' : 'to'} ${target}`);
    if (failList.length) lines.push(`${ui.emojis?.error || '✗'} ${failList.join('\\n')}`);
    if (!okList.length && !failList.length) lines.push('Nothing to do.');
    return rt.send(message, ui.card({ title: `Role ${verb}`, lines }));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('role')
        .setDescription('Role management: assign, create, edit, info, temp and more')
        .addStringOption(o => o.setName('input').setDescription('e.g. assign @user @role').setRequired(false)),

    name: 'role',
    aliases: ['r'],
    description: 'Role management',
    category: 'moderation',

    async execute(interactionOrMessage, args = []) {
        const isSlash = interactionOrMessage.isChatInputCommand?.();
        const message = interactionOrMessage;
        if (isSlash) {
            const input = interactionOrMessage.options.getString('input') || '';
            args = splitArgs(input);
        }

        const guild = message.guild;
        const member = message.member;
        const author = message.user ?? message.author;
        if (!guild) return rt.bad(message, 'This command can only be used in a server.');
        if (!member?.permissions?.has?.(PermissionFlagsBits.ManageRoles)) return rt.bad(message, 'Missing **Manage Roles** permission');

        const reply = (components) => rt.send(message, components);

        if (!args.length) return reply(usageCard());

        const first = String(args[0]).toLowerCase();

        // default: role @user roles...
        const firstMember = await parseUser(guild, args[0]);
        if (firstMember) {
            const roles = parseRoles(guild, args.slice(1));
            if (!roles.length) return reply(usageCard());
            return doAssign(message, member, firstMember, roles, false);
        }

        switch (first) {
            case 'assign':
            case 'add':
            case 'give': {
                const target = await parseUser(guild, args[1]);
                const roles = parseRoles(guild, args.slice(2));
                if (!target || !roles.length) return reply(usageCard());
                return doAssign(message, member, target, roles, false);
            }
            case 'remove':
            case 'take':
            case 'strip': {
                const target = await parseUser(guild, args[1]);
                const roles = parseRoles(guild, args.slice(2));
                if (!target || !roles.length) return reply(usageCard());
                return doAssign(message, member, target, roles, true);
            }
            case 'create': {
                const names = args.slice(1).join(' ').split(',').map(s => s.trim()).filter(Boolean);
                if (!names.length) return reply(usageCard());
                const created = [];
                for (const name of names) {
                    try {
                        const r = await guild.roles.create({ name, reason: `role create by ${author.tag}` });
                        created.push(r);
                    } catch (e) {
                        await rt.bad(message, `Couldn't create **${name}**: ${String(e.message || e).slice(0, 80)}`);
                    }
                }
                if (created.length) return rt.ok(message, `**Created** ${created.join(', ')}`);
                return;
            }
            case 'delete':
            case 'del': {
                if ((args[1] || '').toLowerCase() === 'all') {
                    const manageable = guild.roles.cache.filter(r => r.id !== guild.id && !r.managed && r.position < guild.members.me.roles.highest.position);
                    if (!manageable.size) return rt.warn(message, 'No roles to delete.');
                    const id = `roledeleteall_${message.id || Date.now()}`;
                    const confirm = ui.box('warning')
                        .addTextDisplayComponents(ui.text(`**Delete ALL ${manageable.size} manageable roles?**\\n${ui.sub('This cannot be undone')}`))
                        .addActionRowComponents(ui.confirmRow(id, { yes: 'Delete all', no: 'Cancel', danger: true }));
                    const prompt = await rt.send(message, confirm);
                    let click;
                    try {
                        click = await prompt.awaitMessageComponent({ filter: i => i.user.id === author.id && i.customId.startsWith(id), time: 30000 });
                    } catch (_) {
                        return prompt.edit({ components: [ui.info('Timed out')], flags: 32768 }).catch(() => {});
                    }
                    if (click.customId === `${id}_no`) return click.update({ components: [ui.info('Cancelled')], flags: 32768 }).catch(() => {});
                    await click.update({ components: [ui.info('Deleting…')], flags: 32768 }).catch(() => {});
                    let done = 0;
                    for (const r of manageable.values()) {
                        try { await r.delete(`role delete all by ${author.tag}`); done++; } catch (_) {}
                    }
                    return prompt.edit({ components: [ui.success(`Deleted ${done} role(s).`)], flags: 32768 }).catch(() => {});
                }
                const roles = parseRoles(guild, args.slice(1));
                if (!roles.length) return reply(usageCard());
                for (const r of roles) {
                    try { await r.delete(`role delete by ${author.tag}`); } catch (e) { await rt.bad(message, `Couldn't delete ${r}: ${String(e.message || e).slice(0, 80)}`); }
                }
                return rt.ok(message, `**Deleted** ${roles.join(', ')}`);
            }
            case 'info': {
                const role = rt.findRole(guild, args.slice(1).join(' '));
                if (!role) return reply(usageCard());
                const members = role.members?.size ?? guild.members.cache.filter(m => m.roles.cache.has(role.id)).size;
                const lines = [
                    `**Name** ${role.name}`,
                    `**ID** ${role.id}`,
                    `**Color** #${role.color.toString(16).padStart(6, '0')}`,
                    `**Members** ${members}`,
                    `**Position** ${role.position}`,
                    `**Mentionable** ${role.mentionable ? 'Yes' : 'No'} · **Hoisted** ${role.hoist ? 'Yes' : 'No'}`,
                    `**Managed** ${role.managed ? 'Yes' : 'No'}`,
                    `**Created** <t:${Math.floor(role.createdTimestamp / 1000)}:R>`,
                ];
                return rt.send(message, ui.card({ title: 'Role Info', lines }));
            }
            case 'edit': {
                const role = rt.findRole(guild, args[1]);
                if (!role) return reply(usageCard());
                const blocked = rt.roleBlocked(guild, member, role);
                if (blocked) return rt.bad(message, blocked);
                const sub = (args[2] || '').toLowerCase();
                if (sub === 'name' && args[3]) {
                    const newName = args.slice(3).join(' ');
                    await role.setName(newName, `role edit by ${author.tag}`);
                    return rt.ok(message, `Renamed to **${newName}**`);
                }
                if (sub === 'color' && args[3]) {
                    const hex = args[3].replace('#', '');
                    const n = parseInt(hex, 16);
                    if (isNaN(n)) return rt.bad(message, 'Invalid color. Use #RRGGBB.');
                    await role.setColor(n, `role edit by ${author.tag}`);
                    return rt.ok(message, `Color set to #${hex}`);
                }
                if (sub === 'hoist') {
                    const on = !/^(off|false|no)$/i.test(args[3] || 'on');
                    await role.setHoist(on, `role edit by ${author.tag}`);
                    return rt.ok(message, `Hoist ${on ? 'enabled' : 'disabled'}`);
                }
                if (sub === 'mentionable') {
                    const on = !/^(off|false|no)$/i.test(args[3] || 'on');
                    await role.setMentionable(on, `role edit by ${author.tag}`);
                    return rt.ok(message, `Mentionable ${on ? 'enabled' : 'disabled'}`);
                }
                return rt.send(message, ui.card({ title: 'Role Edit', lines: [
                    `**${role.name}**`,
                    '`role edit @role name <new name>`',
                    '`role edit @role color #RRGGBB`',
                    '`role edit @role hoist on|off`',
                    '`role edit @role mentionable on|off`',
                ] }));
            }
            case 'icon': {
                // delegate to roleicon command
                const roleicon = require('./roleicon');
                return roleicon.execute(message, args.slice(1));
            }
            case 'history': {
                const target = await parseUser(guild, args[1]);
                if (!target) return reply(usageCard());
                const page = Math.max(1, Number(args[2]) || 1);
                const arr = HISTORY.get(histKey(guild.id, target.id)) || [];
                const perPage = 8;
                const total = Math.max(1, Math.ceil(arr.length / perPage));
                const p = Math.min(page, total);
                const slice = arr.slice((p - 1) * perPage, p * perPage);
                const lines = slice.length
                    ? slice.map(e => `**${e.action}** ${e.role} · <@${e.by}> · <t:${Math.floor(e.at / 1000)}:R>`).join('\\n')
                    : ui.sub('No history yet.');
                return rt.send(message, ui.card({ title: `Role History · ${target.user?.username || target.id}`, lines: [lines, ui.sub(`Page ${p}/${total}`)] }));
            }
            case 'limit': {
                const role = rt.findRole(guild, args.slice(1, -1).join(' ') || args[1]);
                // role limit @role [max|0]
                const roleArg = args[1];
                const r = rt.findRole(guild, roleArg);
                if (!r) return reply(usageCard());
                const maxRaw = args[2];
                if (maxRaw === undefined) {
                    const cur = LIMITS.get(roleKey(guild.id, r.id));
                    return rt.send(message, ui.card({ title: 'Role Limit', lines: [`${r}`, `Current limit: ${cur ? cur : 'none (0 = unlimited)'} `] }));
                }
                const n = Number(maxRaw);
                if (isNaN(n) || n < 0) return rt.bad(message, 'Limit must be a number (0 = unlimited).');
                if (n === 0) LIMITS.delete(roleKey(guild.id, r.id));
                else LIMITS.set(roleKey(guild.id, r.id), n);
                return rt.ok(message, `Limit for ${r} set to ${n === 0 ? 'unlimited' : n}.`);
            }
            case 'lock': {
                const r = rt.findRole(guild, args.slice(1).join(' '));
                if (!r) return reply(usageCard());
                const k = roleKey(guild.id, r.id);
                if (LOCKED.has(k)) { LOCKED.delete(k); return rt.ok(message, `**Unlocked** ${r}`); }
                LOCKED.add(k);
                return rt.ok(message, `**Locked** ${r}`);
            }
            case 'autorole':
            case 'ar': {
                const autorole = require('./autorole');
                return autorole.execute(message, args.slice(1));
            }
            case 'mass':
            case 'mr': {
                const massrole = require('./massrole');
                return massrole.execute(message, args.slice(1));
            }
            case 'temp': {
                const sub = (args[1] || '').toLowerCase();
                if (sub === 'assign' || sub === 'add' || sub === 'give') {
                    const target = await parseUser(guild, args[2]);
                    const role = rt.findRole(guild, args[3]);
                    const dur = parseDuration(args[4]);
                    const reason = args.slice(5).join(' ') || `temp role by ${author.tag}`;
                    if (!target || !role || !dur) return reply(usageCard());
                    const blocked = rt.roleBlocked(guild, member, role);
                    if (blocked) return rt.bad(message, blocked);
                    const k = tempKey(guild.id, target.id, role.id);
                    const existing = TEMP.get(k);
                    if (existing) clearTimeout(existing.timeout);
                    await target.roles.add(role, reason);
                    const expiresAt = Date.now() + dur;
                    const timeout = setTimeout(async () => {
                        try { await target.roles.remove(role, 'temp role expired'); } catch (_) {}
                        TEMP.delete(k);
                    }, dur);
                    TEMP.set(k, { timeout, expiresAt, roleId: role.id, userId: target.id, guildId: guild.id });
                    logHistory(guild.id, target.id, 'temp-assign', role, author.tag);
                    return rt.ok(message, `**Temp role assigned** ${role} to ${target} for ${args[4]}.`);
                }
                if (sub === 'extend') {
                    const target = await parseUser(guild, args[2]);
                    const role = rt.findRole(guild, args[3]);
                    const dur = parseDuration(args[4]);
                    if (!target || !role || !dur) return reply(usageCard());
                    const k = tempKey(guild.id, target.id, role.id);
                    const existing = TEMP.get(k);
                    if (!existing) return rt.warn(message, 'That temp role is not active.');
                    clearTimeout(existing.timeout);
                    const newExpires = Math.max(existing.expiresAt, Date.now()) + dur;
                    const newDur = newExpires - Date.now();
                    const timeout = setTimeout(async () => {
                        try { await target.roles.remove(role, 'temp role expired'); } catch (_) {}
                        TEMP.delete(k);
                    }, newDur);
                    TEMP.set(k, { ...existing, timeout, expiresAt: newExpires });
                    return rt.ok(message, `**Extended** ${role} on ${target} by ${args[4]}.`);
                }
                return reply(usageCard());
            }
            default:
                return reply(usageCard());
        }
    },
};
