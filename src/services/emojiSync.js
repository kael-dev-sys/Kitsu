// Developed by Cosmin

const fs   = require('fs');
const path = require('path');
const { REST } = require('discord.js');
const { spawn } = require('child_process');
const {
    printLoading,
    printSuccess,
    printError,
    printInfo,
    printWarn,
} = require('./consoleLogger');

const TEMP_DIR    = path.join(__dirname, '..', '..', 'tempassets');   // drop images here for a one-off upload (removed afterwards)
const PACK_DIR    = path.join(__dirname, '..', 'media', 'emoji-pack'); // the bundled set; kept on disk
let ASSETS_DIR    = TEMP_DIR;
const EMOJIS_PATH = path.join(__dirname, '..', 'media', 'emojis.json');
const EMOJI_REGEX = /^<(a?):(\w+):(\d+)>$/;

const SUPPORTED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

const col = {
    tag:    '\x1b[38;2;170;115;210m\x1b[1m',
    reset:  '\x1b[0m',
    white:  '\x1b[97m',
    green:  '\x1b[92m',
    yellow: '\x1b[93m',
    red:    '\x1b[91m',
    cyan:   '\x1b[96m',
    gray:   '\x1b[90m',
    dim:    '\x1b[2m',
};

const TAG  = `${col.tag}  [EmojiSync]${col.reset}`;
const LINE = `${col.tag}  ${'─'.repeat(50)}${col.reset}`;

function log(color, symbol, name, msg) {
    process.stdout.write(`${TAG} ${color}  ${symbol} ${col.white}${name}${color}${msg ? ` — ${msg}` : ''}${col.reset}\n`);
}

function decodeClientId(token) {
    try {
        const decoded = Buffer.from(token.split('.')[0], 'base64').toString('utf8');
        if (/^\d{17,20}$/.test(decoded)) return decoded;
        return null;
    } catch {
        return null;
    }
}

function deleteAssetsDir() {
    if (ASSETS_DIR !== TEMP_DIR) return;   // never remove the bundled pack
    try {
        fs.rmSync(ASSETS_DIR, { recursive: true, force: true });
        printSuccess('tempassets/ removed successfully');
    } catch (err) {
        printWarn(`Could not remove tempassets/: ${err.message}`);
    }
}

function restartProcess() {
    process.stdout.write(`\n${TAG} ${col.cyan}  ↻ Restarting bot to apply new emoji IDs...${col.reset}\n`);
    process.stdout.write(`${LINE}\n\n`);

    // Managed hosts (Render, Railway, Heroku…) recycle the service when the main
    // process exits, and a detached copy would fight it for PORT and the gateway,
    // so hand the restart to the platform instead of spawning a second bot.
    if (process.env.RENDER || process.env.PORT) {
        process.stdout.write(`${TAG} ${col.gray}  Managed host detected — exiting so it can restart the bot${col.reset}\n`);
        setTimeout(() => process.exit(0), 300);
        return;
    }

    const child = spawn(process.execPath, [process.argv[1]], {
        detached: true,
        stdio:    'inherit',
        env:      process.env,
    });
    child.unref();

    setTimeout(() => process.exit(0), 300);
}

const isSet = (v) => EMOJI_REGEX.test(String(v || ''));

module.exports = async function runEmojiSync() {
    // tempassets/ wins when present; otherwise the bundled pack is used, but only for keys that are still empty.
    const fromTemp = fs.existsSync(TEMP_DIR);
    ASSETS_DIR = fromTemp ? TEMP_DIR : PACK_DIR;
    if (!fs.existsSync(ASSETS_DIR)) return;
    if (!fromTemp) {
        try {
            const cur = JSON.parse(fs.readFileSync(EMOJIS_PATH, 'utf8'));
            const missing = fs.readdirSync(PACK_DIR).some((f) => {
                const ext = path.extname(f).toLowerCase(), key = path.basename(f, ext);
                return SUPPORTED_EXT.has(ext) && !isSet(cur[key]);
            });
            if (!missing || !require('../settings').BOT_TOKEN) return;
        } catch { return; }
    }

    process.stdout.write(`\n${LINE}\n`);
    process.stdout.write(`${TAG} ${col.white}\x1b[1m Uploading missing emojis from ${fromTemp ? 'tempassets/' : 'media/emoji-pack/'}...${col.reset}\n`);
    process.stdout.write(`${LINE}\n`);

    const config = require('../settings');
    const token  = config.BOT_TOKEN;

    if (!token) {
        printError('BOT_TOKEN is not set in .env — cannot sync emojis');
        deleteAssetsDir();
        return;
    }

    let emojis;
    try {
        emojis = JSON.parse(fs.readFileSync(EMOJIS_PATH, 'utf8'));
    } catch (err) {
        printError(`Failed to read emojis.json: ${err.message}`);
        return;
    }

    const clientId = decodeClientId(token);
    if (!clientId) {
        printError('Could not decode client ID from BOT_TOKEN — verify BOT_TOKEN in .env');
        return;
    }

    process.stdout.write(`${TAG} ${col.gray}  Client ID decoded from token: ${col.white}${clientId}${col.reset}\n`);

    let imageFiles;
    try {
        imageFiles = fs.readdirSync(ASSETS_DIR).filter(f => {
            const ext = path.extname(f).toLowerCase();
            if (!SUPPORTED_EXT.has(ext) || f.startsWith('.')) return false;
            const key = path.basename(f, ext);
            // the pack only uploads what is still missing; tempassets/ uploads everything in it
            return fromTemp || !isSet(emojis[key]);
        });
    } catch (err) {
        printError(`Failed to read tempassets/: ${err.message}`);
        return;
    }

    if (imageFiles.length === 0) {
        printInfo('tempassets/ is empty — nothing to upload, removing folder');
        deleteAssetsDir();
        return;
    }

    process.stdout.write(`${TAG} ${col.gray}  Found ${col.white}${imageFiles.length}${col.gray} image(s) in tempassets/  |  ${col.white}${Object.keys(emojis).length}${col.gray} entries in emojis.json${col.reset}\n`);
    process.stdout.write(`${LINE}\n`);

    const rest = new REST({ version: '10' }).setToken(token);

    let appEmojis = [];
    try {
        const res = await rest.get(`/applications/${clientId}/emojis`);
        appEmojis = Array.isArray(res) ? res : (res.items ?? []);
        process.stdout.write(`${TAG} ${col.gray}  Application currently has ${col.white}${appEmojis.length}${col.gray} emoji(s) uploaded${col.reset}\n`);
        process.stdout.write(`${LINE}\n`);
    } catch (err) {
        printError(`Failed to fetch application emojis: ${err.message}`);
        return;
    }

    const nameToNewEmoji = {};
    let uploaded = 0;
    let skipped  = 0;
    let failed   = 0;

    for (const file of imageFiles) {
        const ext      = path.extname(file).toLowerCase();
        const name     = path.basename(file, ext);
        const animated = ext === '.gif';

        const existing = appEmojis.find(e => e.name === name);

        if (existing) {   // already on the application: reuse it, never delete anything
            nameToNewEmoji[name] = {
                id:       existing.id,
                name:     existing.name,
                animated: existing.animated ?? false,
            };
            skipped++;
            log(col.green, '✓', name, 'already on application — skipped upload');
            continue;
        }

        log(col.cyan, '↑', name, 'uploading...');

        let imageBuffer;
        try {
            imageBuffer = fs.readFileSync(path.join(ASSETS_DIR, file));
        } catch (err) {
            log(col.red, '✗', name, `could not read file: ${err.message}`);
            failed++;
            continue;
        }

        const mimeMap = {
            '.png':  'image/png',
            '.jpg':  'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.webp': 'image/webp',
            '.gif':  'image/gif',
        };
        const mimeType = mimeMap[ext] || 'image/png';
        const image    = `data:${mimeType};base64,${imageBuffer.toString('base64')}`;

        try {
            const newEmoji = await rest.post(`/applications/${clientId}/emojis`, {
                body: { name, image },
            });
            nameToNewEmoji[name] = {
                id:       newEmoji.id,
                name:     newEmoji.name,
                animated: newEmoji.animated ?? animated,
            };
            uploaded++;
            log(col.green, '✓', name, `uploaded — new ID: ${newEmoji.id}`);
        } catch (err) {
            log(col.red, '✗', name, `upload failed: ${err.message}`);
            failed++;
        }
    }

    process.stdout.write(`${LINE}\n`);

    let updated     = false;
    const result    = { ...emojis };
    let fixedCount  = 0;

    for (const [key, emojiStr] of Object.entries(emojis)) {
        const match = String(emojiStr || '').match(EMOJI_REGEX);
        const emojiName = match ? match[2] : key;   // an empty entry is filled from the image named after its key
        const newData   = nameToNewEmoji[key] ?? nameToNewEmoji[emojiName];
        if (!newData) continue;

        const correct = newData.animated
            ? `<a:${newData.name}:${newData.id}>`
            : `<:${newData.name}:${newData.id}>`;

        if (result[key] !== correct) {
            result[key] = correct;
            updated = true;
            fixedCount++;
        }
    }

    if (updated) {
        try {
            fs.writeFileSync(EMOJIS_PATH, JSON.stringify(result, null, 2));
            printSuccess(`emojis.json updated — ${fixedCount} key(s) rewritten with new IDs`);
        } catch (err) {
            printError(`Failed to save emojis.json: ${err.message}`);
        }
    } else {
        printInfo('emojis.json already up to date — no changes needed');
    }

    const parts = [
        uploaded ? `${col.cyan}${uploaded} uploaded${col.reset}` : null,
        skipped  ? `${col.green}${skipped} skipped${col.reset}`  : null,
        failed   ? `${col.red}${failed} failed${col.reset}`      : null,
    ].filter(Boolean);

    process.stdout.write(`${TAG}  ${parts.join(`  ${col.dim}·${col.reset}  `)}\n`);
    process.stdout.write(`${LINE}\n`);

    if (fromTemp) deleteAssetsDir();

    if (updated) {
        restartProcess();
        await new Promise(r => setTimeout(r, 2000));
    }
};
