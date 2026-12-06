// Developed by Cosmin
// kitsu · gateway watchdog.
// discord.js normally reconnects on its own. If the gateway stays dead (or the
// websocket silently stops delivering events), this exits the process so the
// host (Render, pm2, Docker…) starts a fresh one instead of running a zombie
// bot that looks "deployed" but never answers.

const { printWarn } = require('./consoleLogger');

const CHECK_MS = 30_000;
const GRACE_MS = 2 * 60_000;

function start(client) {
    let downSince = null;

    const timer = setInterval(() => {
        if (client.isReady()) {
            downSince = null;
            return;
        }

        if (!downSince) {
            downSince = Date.now();
            return;
        }

        const downFor = Date.now() - downSince;
        if (downFor < GRACE_MS) return;

        printWarn(`[watchdog] gateway offline for ${Math.round(downFor / 1000)}s — restarting the process`);
        clearInterval(timer);
        try { client.destroy(); } catch { /* already gone */ }
        process.exit(1);
    }, CHECK_MS);

    timer.unref?.();
    return timer;
}

module.exports = { start, CHECK_MS, GRACE_MS };
