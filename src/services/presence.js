// Developed by Cosmin
// kitsu — presence: a 24-hour online / idle / dnd rotation with a note per block.
// The schedule and timezone are configured in .env (STATUS_SCHEDULE,
// STATUS_TIMEZONE). Set STATUS_SCHEDULE=off to keep one fixed STATUS/ACTIVITY_TEXT.
// The mobile icon is not touched here: it comes from services/gateway.js.

const status = require('./status');
const tracker = require('./presenceTracker');

const FALLBACK = '{prefix}help · kitsu';

const fill = (template) => status.fill(template || FALLBACK);

function startPresence(client) {
  const timer = status.start(client);
  // Give the 24h presence timeline a baseline for everyone already online.
  tracker.seed(client);
  return timer;
}

module.exports = { startPresence, fill };
