// Developed by Cosmin

const {
    SlashCommandBuilder,
    MessageFlags,
    PermissionFlagsBits,
} = require('discord.js');
const ui = require('../../../services/ui');
const nickLock = require('../../../services/nickLock');

const USAGE_LINES = [
    '`nick set @user <nickname>` · `nick reset @user`',
    '`nick lock @user [nickname]` · `nick unlock @user`',
    '`nick view [@user]` · `nick channel setup`',
    '`nick @user [nickname]` (shorthand set/remove)',
];

function usageCard() {
    return ui.card({ title: 'Nickname Management', lines: USAGE_LINES });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('nick')
        .setDescription("Change, reset, lock or view a member's server nickname")
        .addStringOption(o => o.setName('input').setDescription('e.g. set @user NewName').setRequired(false)),

    name: 'nick',
    aliases: ['nickname', 'setnick'],
    description: "Change, reset, lock or view a member's server nickname",
    category: 'moderation',

    async execute(interactionOrMessage, args = []) {
        const isSlash = interactionOrMessage.isChatInputCommand?.();
        const message = interactionOrMessage;
        if (isSlash) {
            const input = interactionOrMessage.options.getString('input') || '';
            args = String(input).trim().split(/\s+/).filter(Boolean);
        }

        const reply = (components, ephemeral = false) =>
            ui.send(message, components, { ephemeral, extra: { allowedMentions: { users: [] } } });

        const guild = message.guild;
        if (!guild) return reply(ui.fail('This command can only be used inside a server.'), true);

        const executor = message.member;
        const author = message.user ?? message.author;
        // fetch the bot's own member so role hierarchy/permissions reflect the current state
        const me = await guild.members.fetch(guild.client.user.id).catch(() => guild.members.me);

        if (!executor?.permissions?.has?.(PermissionFlagsBits.ManageNicknames)) {
            return reply(ui.fail('You need the **Manage Nicknames** permission to use this command.'), true);
        }
        if (!me?.permissions?.has?.(PermissionFlagsBits.ManageNicknames)) {
            return reply(ui.fail('I need the **Manage Nicknames** permission to change nicknames.'), true);
        }

        // A mention/<@id> or a raw user id. The id check used to be double-escaped
        // (\\d), so mentions never matched and every target looked "not in server".
        const isMemberToken = (token) =>
            /^<@!?\d+>$/.test(String(token || '')) || /^\d{15,22}$/.test(String(token || ''));

        const parseMember = async (token) => {
            const m = String(token || '').match(/^<@!?(\d+)>$/) || String(token || '').match(/^(\d{15,22})$/);
            if (m) {
                const id = m[1];
                const cached = guild.members.cache.get(id);
                if (cached) return cached;
                try { return await guild.members.fetch(id); } catch (e) { console.error('[nick] fetch failed:', id, e?.message || e); }
            }
            const q = String(token || '').replace(/^@/, '').trim().toLowerCase();
            if (q) {
                const byCache = guild.members.cache.find(mem =>
                    mem.user?.username?.toLowerCase() === q ||
                    mem.displayName?.toLowerCase() === q ||
                    mem.user?.tag?.toLowerCase() === q);
                if (byCache) return byCache;
                try {
                    const found = await guild.members.search({ query: q, limit: 5 }).catch(() => null);
                    if (found?.size) return found.first();
                } catch (_) {}
            }
            return null;
        };

        const guardTarget = (target, token) => {
            if (!target) return `Could not find that member (got: ${String(token || '').slice(0, 40)}). Use a mention or user ID, and make sure they are in this server.`;
            if (target.id === guild.ownerId) return "I cannot change the server owner's nickname.";
            if (target.roles.highest.position >= executor.roles.highest.position && executor.id !== guild.ownerId)
                return 'You cannot change the nickname of someone with an equal or higher role than yours.';
            if (target.roles.highest.position >= me.roles.highest.position) {
                console.error('[nick] blocked: bot top role', me.roles.highest.name, me.roles.highest.position, 'vs target top role', target.roles.highest.name, target.roles.highest.position);
                return 'I cannot change the nickname of someone with an equal or higher role than mine. Move my role above theirs in Server Settings → Roles.';
            }
            return null;
        };

        const sub = (args[0] || '').toLowerCase();

        // backward compat: nick @user [nickname]
        if (!sub || isMemberToken(args[0])) {
            if (isMemberToken(args[0])) {
                const target = await parseMember(args[0]);
                const err = guardTarget(target, args[0]);
                if (err) return reply(ui.fail(err), true);
                const newNick = args.slice(1).join(' ').trim() || null;
                try {
                    await target.setNickname(newNick, `Nickname changed by ${author.tag}`);
                    const action = newNick ? `set to **${newNick}**` : 'removed';
                    return reply(ui.success(`Nickname for ${target} has been ${action}.`));
                } catch (e) {
                    return reply(ui.fail('Failed to change the nickname. Make sure I have the required permissions.'), true);
                }
            }
            return reply(usageCard(), true);
        }

        switch (sub) {
            case 'set': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target, args[1]);
                if (err) return reply(ui.fail(err), true);
                const newNick = args.slice(2).join(' ').trim() || null;
                if (!newNick) return reply(usageCard(), true);
                try {
                    await target.setNickname(newNick, `Nickname set by ${author.tag}`);
                    return reply(ui.success(`Nickname for ${target} set to **${newNick}**.`));
                } catch (e) {
                    return reply(ui.fail('Failed to change the nickname.'), true);
                }
            }
            case 'reset': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target, args[1]);
                if (err) return reply(ui.fail(err), true);
                try {
                    await target.setNickname(null, `Nickname reset by ${author.tag}`);
                    return reply(ui.success(`Nickname for ${target} reset.`));
                } catch (e) {
                    return reply(ui.fail('Failed to reset the nickname.'), true);
                }
            }
            case 'lock': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target, args[1]);
                if (err) return reply(ui.fail(err), true);
                const lockedNick = args.slice(2).join(' ').trim() || target.displayName;
                try {
                    await target.setNickname(lockedNick, `Nickname locked by ${author.tag}`);
                    nickLock.lock(guild.id, target.id, lockedNick);
                    return reply(ui.success(`Nickname for ${target} locked to **${lockedNick}**.`));
                } catch (e) {
                    return reply(ui.fail('Failed to lock the nickname.'), true);
                }
            }
            case 'unlock': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target, args[1]);
                if (err) return reply(ui.fail(err), true);
                nickLock.unlock(guild.id, target.id);
                return reply(ui.success(`Nickname for ${target} unlocked.`));
            }
            case 'view': {
                const target = args[1] ? await parseMember(args[1]) : executor;
                if (!target) return reply(ui.fail('Could not find that member.'), true);
                const locked = nickLock.isLocked(guild.id, target.id) ? ` (locked: **${nickLock.lockedNick(guild.id, target.id)}**)` : '';
                return reply(ui.success(`**${target.displayName}**${locked}`));
            }
            case 'channel': {
                if ((args[1] || '').toLowerCase() !== 'setup') return reply(usageCard(), true);
                return reply(ui.success('Nickname channel setup is not automated yet; create a channel and point the bot to it in settings.'), true);
            }
            default:
                return reply(usageCard(), true);
        }
    },
};
