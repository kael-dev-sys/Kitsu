// Developed by Cosmin
// kitsu · minimal HTTP health endpoint for PaaS hosts (Render, Railway, Fly, …).
// A Discord bot never listens on a port, but Render's "Web Service" type will not
// keep a deploy that opens none, so we bind PORT when the host provides one.
// Nothing starts when PORT is unset, so local runs behave exactly as before.

const http = require('http');
const { printInfo, printWarn } = require('./consoleLogger');

let server = null;
let client = null;

function payload() {
    return JSON.stringify({
        status: client?.isReady?.() ? 'ready' : 'starting',
        bot: client?.user?.tag ?? null,
        guilds: client?.guilds?.cache?.size ?? 0,
        uptime: Math.round(process.uptime())
    });
}

function start() {
    const port = Number(process.env.PORT);
    if (!port || server) return server;

    server = http.createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(payload());
    });

    server.on('error', (error) => {
        printWarn(`Health server could not bind port ${port}: ${error.message}`);
        server = null;
    });

    server.listen(port, '0.0.0.0', () => {
        printInfo(`Health server listening on 0.0.0.0:${port}`);
    });

    return server;
}

function markReady(bot) {
    client = bot;
}

module.exports = { start, markReady };
