// Developed by Cosmin

const {
    SlashCommandBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    MessageFlags,
    PermissionFlagsBits,
    ChannelType,
} = require('discord.js');
const emojis = require('../../../services/emojiMap');
const nickLock = require('../../../services/nickLock');

const USAGE = '### Nickname Error\nUse `nick set @user <nickname>`, `nick reset @user`, `nick lock @user [nickname]`, `nick unlock @user`, `nick view [@user]`, or `nick channel setup`.';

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

        const guild = message.guild;
        const executor = message.member;
        const author = message.user ?? message.author;

        function reply(container, ephemeral = false) {
            const opts = { components: [container], flags: ephemeral ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral : MessageFlags.IsComponentsV2, allowedMentions: { users: [] } };
            if (isSlash) return message.reply(opts);
            return message.reply(opts);
        }
        function errorMsg(text) {
            return new ContainerBuilder().setAccentColor(0xED4245)
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${emojis.error} ${text}`));
        }
        function okMsg(text) {
            return new ContainerBuilder().setAccentColor(0x2B2D31)
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${emojis.success} ${text}`));
        }

        if (!guild) return reply(errorMsg('This command can only be used inside a server.'), true);

        if (!executor?.permissions?.has?.(PermissionFlagsBits.ManageNicknames)) {
            return reply(errorMsg('You need the **Manage Nicknames** permission to use this command.'), true);
        }
        if (!guild.members.me?.permissions?.has?.(PermissionFlagsBits.ManageNicknames)) {
            return reply(errorMsg('I need the **Manage Nicknames** permission to change nicknames.'), true);
        }

        const parseMember = async (token) => {
            const m = String(token || '').match(/^<@!?(\d+)>$/) || String(token || '').match(/^(\d{15,22})$/);
            if (!m) return null;
            return guild.members.fetch(m[1]).catch(() => null);
        };

        const guardTarget = (target) => {
            if (!target) return 'Could not find that member in this server.';
            if (target.id === guild.ownerId) return "I cannot change the server owner's nickname.";
            if (target.roles.highest.position >= executor.roles.highest.position && executor.id !== guild.ownerId)
                return 'You cannot change the nickname of someone with an equal or higher role than yours.';
            if (target.roles.highest.position >= guild.members.me.roles.highest.position)
                return 'I cannot change the nickname of someone with an equal or higher role than mine.';
            return null;
        };

        const sub = (args[0] || '').toLowerCase();

        // backward compat: nick @user [nickname]
        if (!sub || /^<@!?/.test(args[0] || '') || /^\d{15,22}$/.test(args[0] || '')) {
            if (/^<@!?/.test(args[0] || '') || /^\d{15,22}$/.test(args[0] || '')) {
                const target = await parseMember(args[0]);
                const err = guardTarget(target);
                if (err) return reply(errorMsg(err), true);
                const newNick = args.slice(1).join(' ').trim() || null;
                try {
                    await target.setNickname(newNick, `Nickname changed by ${author.tag}`);
                    const action = newNick ? `set to **${newNick}**` : 'removed';
                    return reply(okMsg(`Nickname for ${target} has been ${action}.`));
                } catch (e) {
                    return reply(errorMsg('Failed to change the nickname. Make sure I have the required permissions.'), true);
                }
            }
            return reply(errorMsg(USAGE), true);
        }

        switch (sub) {
            case 'set': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target);
                if (err) return reply(errorMsg(err), true);
                const newNick = args.slice(2).join(' ').trim() || null;
                if (!newNick) return reply(errorMsg(USAGE), true);
                try {
                    await target.setNickname(newNick, `Nickname set by ${author.tag}`);
                    return reply(okMsg(`Nickname for ${target} set to **${newNick}**.`));
                } catch (e) {
                    return reply(errorMsg('Failed to change the nickname.'), true);
                }
            }
            case 'reset': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target);
                if (err) return reply(errorMsg(err), true);
                try {
                    await target.setNickname(null, `Nickname reset by ${author.tag}`);
                    return reply(okMsg(`Nickname for ${target} reset.`));
                } catch (e) {
                    return reply(errorMsg('Failed to reset the nickname.'), true);
                }
            }
            case 'lock': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target);
                if (err) return reply(errorMsg(err), true);
                const lockedNick = args.slice(2).join(' ').trim() || target.displayName;
                try {
                    await target.setNickname(lockedNick, `Nickname locked by ${author.tag}`);
                    nickLock.lock(guild.id, target.id, lockedNick);
                    return reply(okMsg(`Nickname for ${target} locked to **${lockedNick}**.`));
                } catch (e) {
                    return reply(errorMsg('Failed to lock the nickname.'), true);
                }
            }
            case 'unlock': {
                const target = await parseMember(args[1]);
                const err = guardTarget(target);
                if (err) return reply(errorMsg(err), true);
                nickLock.unlock(guild.id, target.id);
                return reply(okMsg(`Nickname for ${target} unlocked.`));
            }
            case 'view': {
                const target = args[1] ? await parseMember(args[1]) : executor;
                if (!target) return reply(errorMsg('Could not find that member.'), true);
                const locked = nickLock.isLocked(guild.id, target.id) ? ` (locked: **${nickLock.lockedNick(guild.id, target.id)}**)` : '';
                return reply(okMsg(`**${target.displayName}**${locked}`));
            }
            case 'channel': {
                if ((args[1] || '').toLowerCase() !== 'setup') return reply(errorMsg(USAGE), true);
                // simple: ensure a channel named nick-requests? Just report.
                return reply(okMsg('Nickname channel setup is not automated yet; create a channel and point the bot to it in settings.'), true);
            }
            default:
                return reply(errorMsg(USAGE), true);
        }
    },
};
