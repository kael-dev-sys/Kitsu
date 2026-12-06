// Developed by Cosmin

const { MessageFlags } = require('discord.js');
const statusView = require('../../../services/statusView');

const V2 = MessageFlags.IsComponentsV2;

module.exports = {
  name: 'status',
  description: 'Shows the bot status, or a user status with a 24h presence timeline',
  usage: 'status [user|bot]',
  category: 'general',

  async execute(message, args) {
    const client = message.client;
    const guild = message.guild;
    const raw = (args[0] || '').trim();

    // No target, or "bot", shows the bot's own status panel.
    if (!raw || /^(bot|kitsu)$/i.test(raw)) {
      const card = await statusView.bot(client, guild);
      return message.reply({ components: [card], flags: V2, allowedMentions: { parse: [] } });
    }

    let user = null;

    if (/^(me|self)$/i.test(raw)) {
      user = message.author;
    } else if (message.mentions.users.size > 0) {
      user = message.mentions.users.first();
    } else {
      const id = raw.replace(/\D/g, '');
      if (id) {
        try { user = await client.users.fetch(id); } catch (_) { /* try a name next */ }
      }
      if (!user && guild) {
        const q = raw.replace(/^@/, '').toLowerCase();
        const cached = guild.members.cache.find((member) =>
          member.user?.username?.toLowerCase() === q ||
          member.displayName?.toLowerCase() === q);
        if (cached) user = cached.user;
        if (!user) {
          const found = await guild.members.search({ query: q, limit: 5 }).catch(() => null);
          if (found?.size) user = found.first().user;
        }
      }
    }

    if (!user) {
      return message.reply('Could not find that user. Mention them, use an ID, or use `status bot`.');
    }

    const member = guild ? await guild.members.fetch(user.id).catch(() => null) : null;
    const card = await statusView.user(client, guild, user, member);
    return message.reply({
      components: [card],
      flags: V2,
      allowedMentions: { parse: [] },
    });
  },
};
