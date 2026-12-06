// Developed by Cosmin
// kitsu — enforce locked nicknames.

const nickLock = require('../services/nickLock');

module.exports = {
    name: 'guildMemberUpdate',

    async execute(oldMember, newMember) {
        if (!newMember || newMember.user?.bot) return;
        if (!nickLock.isLocked(newMember.guild.id, newMember.id)) return;

        const locked = nickLock.lockedNick(newMember.guild.id, newMember.id);
        const expected = locked ?? newMember.user.username;
        if (newMember.displayName === expected) return;

        try {
            await newMember.setNickname(locked, 'Nickname lock enforced');
        } catch (_) { /* missing permissions or hierarchy */ }
    },
};
