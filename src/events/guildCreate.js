// Developed by Cosmin

const { MessageFlags } = require('discord.js');
const config = require('../settings');
const botLogger = require('../services/botLogger');
const emojis = require('../services/emojiMap');
const ui = require('../services/ui');

module.exports = {
    name: 'guildCreate',

    async execute(guild, client) {
        botLogger.logGuildJoin(guild, client).catch(() => {});
        require('../services/botStyle').ensureDefault(client, guild.id).catch(() => {});

        try {
            const owner = await guild.fetchOwner();
            if (!owner) return;

            const botName = client.user.username;
            const prefix = config.PREFIX;
            const inviteUrl =
                `https://discord.com/oauth2/authorize?client_id=${client.user.id}` +
                `&integration_type=0&scope=bot+applications.commands&permissions=2147551232`;

            const buttons = [];
            if (config.SUPPORT_SERVER) {
                buttons.push(ui.link('Get support', config.SUPPORT_SERVER));
            }
            buttons.push(ui.link('Add to another server', inviteUrl));

            const container = ui.card({
                title: `${emojis.verified} Thanks for adding ${botName}`,
                lines: [
                    `**${guild.name}** is all set.`,
                    '',
                    '**Quick start**',
                    `- \`${prefix}help\` or \`/help\` for every command, grouped by module`,
                    `- \`${prefix}status\` for live status, network stats and the 24h schedule`,
                    `- \`${prefix}setprefix <prefix>\` to change the prefix for this server`,
                ],
                rows: [ui.row(buttons)],
                footer: `${guild.memberCount} members · prefix ${prefix}`,
                thumbnail: client.user.displayAvatarURL({ size: 256 }),
            });

            await owner.send({ components: [container], flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            console.error('guildCreate DM error:', error.message);
        }
    }
};
