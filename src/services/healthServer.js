// Developed by Cosmin
// kitsu · minimal HTTP health endpoint for PaaS hosts (Render, Railway, Fly, …).
// A Discord bot never listens on a port, but Render's "Web Service" type will not
// keep a deploy that opens none, so we bind PORT when the host provides one.
// Nothing starts when PORT is unset, so local runs behave exactly as before.

const http = require('http');
const https = require('https');
const { printInfo, printWarn } = require('./consoleLogger');

let server = null;
let client = null;
let keepAlive = null;

/**
 * Render (and other free PaaS web services) suspend a service after a few
 * minutes without an inbound HTTP request, even though the deploy still shows
 * as live. A suspended bot stops answering Discord until it is redeployed.
 * Pinging our own public URL keeps the service awake. Render provides
 * RENDER_EXTERNAL_URL automatically; KEEPALIVE_URL overrides it.
 */
function startKeepAlive() {
    if (keepAlive) return keepAlive;

    const raw = process.env.KEEPALIVE_URL || process.env.RENDER_EXTERNAL_URL;
    if (!raw) return null;

    let url;
    try { url = new URL(raw); } catch (error) {
        printWarn(`Keep-alive ignored, invalid URL: ${error.message}`);
        return null;
    }

    const every = Math.max(60_000, Number(process.env.KEEPALIVE_MS) || 5 * 60_000);
    const transport = url.protocol === 'http:' ? http : https;

    const ping = () => {
        const req = transport.get(url, { timeout: 15_000 }, (res) => res.resume());
        req.on('timeout', () => req.destroy());
        req.on('error', () => {}); // a failed ping is fine, the next one retries
    };

    ping();
    keepAlive = setInterval(ping, every);
    keepAlive.unref?.();
    printInfo(`Keep-alive ping every ${Math.round(every / 60_000)} min → ${url.origin}`);
    return keepAlive;
}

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
        startKeepAlive();
    });

    return server;
}

function markReady(bot) {
    client = bot;
}

module.exports = { start, markReady };
