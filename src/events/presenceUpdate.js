// Developed by Cosmin

const { Events } = require('discord.js');
const tracker = require('../services/presenceTracker');

module.exports = {
    name: Events.PresenceUpdate,
    execute(_oldPresence, newPresence) {
        try {
            if (!newPresence?.guild || !newPresence.userId) return;
            const member = newPresence.guild.members.cache.get(newPresence.userId);
            if (newPresence.user?.bot || member?.user?.bot) return;
            tracker.record(newPresence.guild.id, newPresence.userId, newPresence.status || 'offline');
        } catch (_) { /* presence history is best-effort */ }
    },
};
