// Developed by Cosmin
// kitsu — locked nicknames (in-memory; resets on restart).

const LOCKED = new Map(); // guildId:userId -> locked nickname (string or null)

function key(guildId, userId) { return `${guildId}:${userId}`; }

function lock(guildId, userId, nick) { LOCKED.set(key(guildId, userId), nick ?? null); }
function unlock(guildId, userId) { LOCKED.delete(key(guildId, userId)); }
function isLocked(guildId, userId) { return LOCKED.has(key(guildId, userId)); }
function lockedNick(guildId, userId) { return LOCKED.get(key(guildId, userId)); }

module.exports = { lock, unlock, isLocked, lockedNick };
