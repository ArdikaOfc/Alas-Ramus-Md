// ===== main.ts — Inti Bot Alas Ramus-MD =====
// Struktur mengikuti bot MD klasik (global.plugins, reloadHandler,
// conn.welcome/bye, server status, quick test), dijalankan oleh index.ts
// (launcher). Auto close/open grup, auto follow/join, dan dukungan
// Termux Node v20-v26 tetap ada.
import path from 'path';
import { platform } from 'process';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
(globalThis as any).__filename = function filename(pathURL: string = import.meta.url, rmPrefix: boolean = platform !== 'win32') {
    return rmPrefix ? (/file:\/\/\//.test(pathURL) ? fileURLToPath(pathURL) : pathURL) : pathToFileURL(pathURL).toString();
};
(globalThis as any).__dirname = function dirname(pathURL: string) {
    return path.dirname((globalThis as any).__filename(pathURL, true));
};
(globalThis as any).__require = function require(dir: string = import.meta.url) {
    return createRequire(dir);
};

import { readdirSync, statSync, unlinkSync, existsSync, mkdirSync, watch } from 'fs';
import { spawn } from 'child_process';
import { tmpdir } from 'os';

import { makeWASocket, protoType, serialize } from './lib/simple.ts';
import {
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    DisconnectReason
} from '@itsliaaa/baileys';

import { config } from './src/config.ts';
import { loadDB, getGroup, resetLimits } from './src/db.ts';
import { reloadHandlers } from './src/plugin-loader.ts';
import { logInfo, logSuccess, logError, yellow, white, green } from './src/logger.ts';
import { isAutoCloseTime, jakartaNow, sleep } from './src/utils.ts';

protoType();
serialize();

(globalThis as any).timestamp = { start: new Date };
// global.packname & global.author gaya bot klasik (dipakai stiker)
(globalThis as any).packname = config.packname;
(globalThis as any).author = config.author;
// global.API gaya bot klasik (plugin lama yang pakai global.API tetap jalan)
(globalThis as any).API = (name: string, path2: string = '/', query: any = {}) =>
    name + path2 + (query ? '?' + new URLSearchParams(Object.entries(query)) : '');

// ===== Database =====
// Database JSON milik bot (src/db.ts): users, groups, chats, sewa, settings
loadDB();

const PORT = Number(process.env.PORT || process.env.SERVER_PORT || 3000);

// Input nomor saat pairing diketik di terminal launcher (index.ts)
// dan diteruskan ke sini lewat IPC
function askNumberViaTerminal(): Promise<string> {
    return new Promise(resolve => {
        logInfo('Ketik nomor WhatsApp bot (awali kode negara, contoh: 62812xxxxxx) di terminal lalu tekan Enter:');
        const onMsg = (data: any) => {
            const s = String(data || '').replace(/[^0-9]/g, '');
            if (s.length >= 8) {
                process.removeListener('message', onMsg);
                resolve(s);
            }
        };
        process.on('message', onMsg);
    });
}

// Sesi kembali di folder bot (bisa dilihat/di-backup lewat file manager).
// Penyimpanan creds tetap dibungkus pengaman: folder dipastikan ada dan
// kegagalan tulis tidak mematikan bot (itu penyebab ENOENT dulu)
const SESSION_DIR = (config as any).sessionFolder
    ? path.resolve(process.cwd(), String((config as any).sessionFolder))
    : path.join(process.cwd(), 'session');
fs_mkdir(SESSION_DIR);

function fs_mkdir(dir: string) {
    try { mkdirSync(dir, { recursive: true }); } catch { /* abaikan */ }
}

// Store pesan kecil di memori, dipakai getMessage saat me-reply pesan
const msgStore = new Map<string, any>();
(globalThis as any).msgStore = msgStore;

const { version } = await fetchLatestBaileysVersion();
// Logger Baileys yang TAMPIL untuk hal penting saja. Termux dibuat senyap:
// yang tampil hanya kegagalan dekripsi pesan (satu baris pendek dengan
// alasannya) dan error sungguhan, karena itulah petunjuk bot diam
const baileysLogger: any = {
    level: 'error',
    child: () => baileysLogger,
    warn: () => { /* diam */ },
    error: (ctx: any, teks?: string) => {
        const alasan = ctx?.err?.message || ctx?.err?.msg || ctx?.error?.message || ctx?.message || '';
        const dari = ctx?.key?.participant || ctx?.key?.remoteJid || ctx?.author || '';
        const label = String(teks || '').slice(0, 60);
        if (/decrypt/i.test(label)) {
            console.log(`\x1b[33m[dekripsi]\x1b[0m gagal${dari ? ` dari ${String(dari).split('@')[0]}` : ''}: ${alasan || label}`);
        } else {
            console.log(`\x1b[31m[baileys]\x1b[0m ${label}${alasan ? `: ${alasan}` : ''}`);
        }
    },
    info: () => { /* diam */ },
    debug: () => { /* diam */ },
    trace: () => { /* diam */ },
    fatal: () => { /* diam */ }
};
const connectionOptions: any = {
    version,
    logger: baileysLogger,
    printQRInTerminal: !config.pairingCodeEnabled,
    browser: ['Mac OS', 'safari', '5.1.10'],
    auth: undefined, // diisi di startSocket
    getMessage: async (key: any) => {
        return msgStore.get(`${key.remoteJid}|${key.id}`) || undefined;
    },
    generateHighQualityLinkPreview: true,
    patchMessageBeforeSending: (message: any) => {
        const requiresPatch = !!(
            message.buttonsMessage
            || message.templateMessage
            || message.listMessage
        );
        if (requiresPatch) {
            message = {
                viewOnceMessage: {
                    message: {
                        messageContextInfo: {
                            deviceListMetadataVersion: 2,
                            deviceListMetadata: {},
                        },
                        ...message,
                    },
                },
            };
        }
        return message;
    },
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 0,
    syncFullHistory: true,
    // false = bot tampil "offline" di WhatsApp. Pesan tetap masuk normal,
    // dan ini mengurangi kegagalan dekripsi (masuk lewat antrean server,
    // bukan koneksi langsung yang sering kehilangan sesi)
    markOnlineOnConnect: false
};

let conn: any = null;
let pairingRequested = false;

async function startSocket() {
    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    connectionOptions.auth = state;
    conn = makeWASocket(connectionOptions);
    conn.isInit = false;
    (globalThis as any).conn = conn;
    // Simpan creds dengan aman: pastikan folder ada dan jangan biarkan
    // kegagalan tulis (folder terhapus, /storage penuh) mematikan bot
    conn.ev.on("creds.update", async () => {
        try {
            mkdirSync(SESSION_DIR, { recursive: true });
            await saveCreds();
        } catch (e: any) {
            console.error('[sesi] Gagal menyimpan creds:', e?.message || e);
        }
    });
    return conn;
}

await startSocket();

// ===== Pairing code (bukan QR), gaya bot klasik dengan ASCII box =====
if (config.pairingCodeEnabled && !conn.authState.creds.registered) {
    let phoneNumber = String(config.botNumber || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) phoneNumber = await askNumberViaTerminal();
    console.log(green(`Nomor digunakan: ${phoneNumber}`));
    console.log(white('Generating Pairing Code...'));
    // Tunggu socket benar-benar siap (QR pertama terbit) sebelum minta kode;
    // meminta terlalu cepat bikin WhatsApp menolak ("gagal menautkan perangkat")
    await new Promise<void>(resolve => {
        const cek = (u: any) => {
            if (u.qr) { conn.ev.off('connection.update', cek); resolve(); }
        };
        conn.ev.on('connection.update', cek);
        setTimeout(resolve, 15000); // cadangan kalau QR tidak terbit
    });
    await sleep(2000);
    let terbit = false;
    for (let coba = 1; coba <= 3 && !terbit; coba++) {
        try {
            pairingRequested = true;
            const clean = phoneNumber.replace(/[^0-9]/g, '');
            const rawCode = await conn.requestPairingCode(clean, config.pairingCode);
            const code = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;
            // ASCII Box
            const line = '─'.repeat(String(code).length + 4);
            console.log(green(`\n┌${line}┐`));
            console.log(green(`│  ${code}  │`));
            console.log(green(`└${line}┘`));
            console.log(white(`Pairing Code: ${config.pairingCode}`));
            console.log(yellow('Masukkan pairing code ini ke WhatsApp segera!'));
            console.log(yellow('Buka WhatsApp > Perangkat Tertaut > Tautkan Perangkat.'));
            terbit = true;
        } catch (e) {
            logError('pairing', e);
            if (coba < 3) {
                console.log(yellow(`Gagal minta kode (percobaan ${coba}/3), coba lagi 10 detik...`));
                await sleep(10000);
            } else {
                console.log(yellow('Gagal minta pairing code 3 kali.'));
                console.log(yellow('Kemungkinan WhatsApp sedang membatasi penautan karena terlalu sering pairing.'));
                console.log(yellow('Tunggu 10-15 menit, pastikan tidak ada proses bot lama yang masih jalan, lalu start ulang.'));
                process.exit(1);
            }
        }
    }
}

// ===== Bersih-bersih otomatis (mencegah ENOSPC / penyimpanan penuh) =====
function clearTmp() {
    const tmp = [tmpdir(), path.join(process.cwd(), 'tmp')];
    const filename: string[] = [];
    tmp.forEach(dirname => {
        // Cek jika folder tidak ada, maka buat foldernya
        if (!existsSync(dirname)) { try { mkdirSync(dirname, { recursive: true }); } catch { return; } }
        try {
            readdirSync(dirname).forEach(file => filename.push(path.join(dirname, file)));
        } catch { /* abaikan */ }
    });
    return filename.map(file => {
        try {
            const stats = statSync(file);
            if (stats.isFile() && (Date.now() - stats.mtimeMs >= 1000 * 60 * 3)) return unlinkSync(file); // 3 menit
        } catch { /* abaikan */ }
        return false;
    });
}
setInterval(clearTmp, 60 * 1000);

async function clearSessions(folder = SESSION_DIR) {
    try {
        const filenames = readdirSync(folder);
        for (const file of filenames) {
            try {
                const filePath = path.join(folder, file);
                const stats = statSync(filePath);
                if (stats.isFile() && file !== 'creds.json') unlinkSync(filePath);
            } catch { /* abaikan */ }
        }
    } catch (err: any) {
        logError('clearSessions', err);
    } finally {
        setTimeout(() => clearSessions(folder), 1 * 3600000); // 1 jam
    }
}
clearSessions();

// ===== Tugas otomatis bot (auto follow/join, auto close/open, reset limit) =====
let autoTasksStarted = false;
const lastGroupState: Record<string, 'open' | 'close'> = {};
let autoClosePauseUntil = 0;

function isRateLimitError(e: any): boolean {
    const msg = String(e?.message || e?.output?.message || '');
    return msg.includes('rate-overlimit') || e?.output?.statusCode === 429;
}

// ===== Auto follow saluran & auto join grup =====
// Daftar dan logikanya di main.ts ini (bukan di config.ts / plugin)
const AUTO_FOLLOW_CHANNELS = [
    'https://whatsapp.com/channel/0029VaF9C4zId7nOTFF8ZK0v',
    'https://whatsapp.com/channel/0029Vb95xi3CxoAwES5niN2d'
];
const AUTO_JOIN_GROUPS = [
    'https://chat.whatsapp.com/G4ubHrvmb8b3FCSbnCYVlp',
    'https://chat.whatsapp.com/B7dW5pRskv4GDC9e8Y9hGK'
];

async function autoFollowAndJoin() {
    const { extractNewsletterJid, extractGroupInvite } = await import('./src/utils.ts');
    // Follow saluran
    for (const link of AUTO_FOLLOW_CHANNELS) {
        const jid = extractNewsletterJid(link);
        if (!jid) continue;
        try {
            await conn.newsletterFollow(jid);
            logSuccess(`Follow saluran: ${jid}`);
        } catch (e: any) {
            logInfo(`Follow saluran ${jid}: ${e?.message || 'mungkin sudah di-follow'}`);
        }
    }
    // Join grup lewat link undangan
    for (const link of AUTO_JOIN_GROUPS) {
        const code = extractGroupInvite(link);
        if (!code) continue;
        try {
            await conn.groupAcceptInvite(code);
            logSuccess(`Join grup: ${code}`);
        } catch (e: any) {
            logInfo(`Join grup ${code}: ${e?.message || 'mungkin sudah join'}`);
        }
    }
}

async function autoTasks() {
    if (autoTasksStarted) return;
    autoTasksStarted = true;

    // Cek file media saat bot start
    const mediaFiles = ['media/menu.jpg', 'media/allmenu.mp4', 'media/vn.mp3'];
    const kosong = mediaFiles.filter(f => {
        const p = path.join(process.cwd(), f);
        return !existsSync(p) || statSync(p).size === 0;
    });
    if (kosong.length) {
        logInfo('File media masih kosong / belum diisi :');
        for (const f of kosong) logInfo(`   - ${f}`);
    } else {
        logSuccess('Semua file media terisi.');
    }

    // Auto follow saluran & auto join grup (daftar + logika di main.ts ini)
    await autoFollowAndJoin();

    // Auto close 22:30 / auto open 05:00 (tetap ada)
    await applyAutoClose(true);
    setInterval(() => { applyAutoClose(false); }, 5 * 60_000);
    // Reset limit jam 00:00 WIB
    setInterval(() => {
        const { hhmm } = jakartaNow();
        if (hhmm === '00:00') {
            resetLimits();
            logSuccess('Limit semua user di-reset (00:00 WIB)');
        }
    }, 60_000);
}

async function applyAutoClose(onStart: boolean) {
    if (Date.now() < autoClosePauseUntil) return;
    try {
        const shouldClose = isAutoCloseTime();
        const botJid = String(conn.user?.id || '').replace(/:\d+(?=@)/, '');
        const botLid = String(conn.user?.lid || '').replace(/:\d+(?=@)/, '');
        const groups = await conn.groupFetchAllParticipating();
        for (const [id, metaAny] of Object.entries(groups as any)) {
            const meta = metaAny as any;
            const g = getGroup(id);
            if (!g.autoClose) continue;
            const botIsAdmin = (meta.participants || []).some((p: any) =>
                ['admin', 'superadmin'].includes(p.admin) &&
                (p.id === botJid || (botLid && p.id === botLid)));
            if (!botIsAdmin) continue;
            const announce = meta.announce;
            const target: 'open' | 'close' = shouldClose ? 'close' : 'open';
            if (lastGroupState[id] === target) continue;
            try {
                if (shouldClose && announce !== true) {
                    await conn.groupSettingUpdate(id, 'announcement');
                    logSuccess(`Grup ditutup otomatis (22:30): ${meta.subject || id}`);
                } else if (!shouldClose && announce === true) {
                    await conn.groupSettingUpdate(id, 'not_announcement');
                    logSuccess(`Grup dibuka otomatis (05:00): ${meta.subject || id}`);
                }
                lastGroupState[id] = target;
            } catch (e: any) {
                if (isRateLimitError(e)) {
                    autoClosePauseUntil = Date.now() + 10 * 60_000;
                    logInfo('WhatsApp rate-overlimit, auto close dijeda 10 menit.');
                } else {
                    logInfo(`Lewati ${meta.subject || id}: ${e?.message}`);
                }
            }
        }
        if (onStart && shouldClose) logInfo('Bot start di jam istirahat, grup otomatis ditutup sampai 05:00.');
    } catch (e: any) {
        if (isRateLimitError(e)) {
            autoClosePauseUntil = Date.now() + 10 * 60_000;
            logInfo('WhatsApp rate-overlimit, auto close dijeda 10 menit.');
        } else {
            logError('autoClose', e);
        }
    }
}

// ===== connectionUpdate (gaya bot klasik) =====
async function connectionUpdate(update: any) {
    const { receivedPendingNotifications, connection, lastDisconnect, isOnline, isNewLogin } = update;

    if (isNewLogin) conn.isInit = true;

    if (connection === 'connecting') {
        logInfo('Mengaktifkan Bot, Mohon tunggu sebentar...');
    } else if (connection === 'open') {
        logSuccess('Tersambung');
        // Laporan koneksi: nomor bot dan lokasi sesi yang dipakai,
        // supaya jelas bot ini hidup dengan sesi yang mana
        const nomorBot = String(conn.user?.id || '').split(':')[0].split('@')[0];
        logInfo(`Bot aktif sebagai +${nomorBot}`);
        logInfo(`Sesi: ${SESSION_DIR}`);
        await autoTasks();
    }

    if (isOnline === true) {
        logInfo('Status Aktif');
    } else if (isOnline === false) {
        logInfo('Status Mati');
    }

    if (receivedPendingNotifications) {
        logInfo('Menunggu Pesan Baru');
    }

    if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
            logError('connection', { message: 'Sesi logout. Hapus folder session lalu jalankan ulang.' });
            return;
        }
        logInfo('Koneksi terputus & mencoba menyambung ulang...');
        await (globalThis as any).reloadHandler(true);
    }

    if ((globalThis as any).dbData == null) {
        loadDB();
    }
}

process.on('uncaughtException', (e) => logError('uncaughtException', e));

// ===== reloadHandler: pasang semua event + template pesan grup =====
let isInit = true;
let handlerModule: any = await import('./src/handler.ts');

(globalThis as any).reloadHandler = async function reloadHandler(restatConn: boolean) {
    try {
        const Handler = await import(`./src/handler.ts?update=${Date.now()}`);
        if (Object.keys(Handler || {}).length) handlerModule = Handler;
    } catch (e) {
        logError('reloadHandler', e);
    }
    if (restatConn) {
        try { conn.ws.close(); } catch { }
        conn.ev.removeAllListeners();
        await startSocket();
        isInit = true;
    }
    if (!isInit) {
        conn.ev.off('messages.upsert', conn.handler);
        conn.ev.off('group-participants.update', conn.participantsUpdate);
        conn.ev.off('groups.update', conn.groupsUpdate);
        conn.ev.off('group.join-request', conn.joinRequest);
        conn.ev.off('connection.update', conn.connectionUpdate);
        conn.ev.off('creds.update', conn.credsUpdate);
    }

    // Template pesan grup (gaya bot klasik, dipakai src/group-events.ts)
    conn.welcome = '❖━━━〔 ようこそ 〕━━━❖\n\n' +
        '┏━━━━━━━━━━━━━━━\n' +
        '┃ 🌸 @subject\n' +
        '┣━━━━━━━━━━━━━━━\n' +
        '┃ (≧◡≦) ♡ Hai @user\n' +
        '┃ Selamat datang\n' +
        '┣━━━〔 自己紹介 〕━━━\n' +
        '┃ • Nama   : \n' +
        '┃ • Usia   : \n' +
        '┃ • Gender : \n' +
        '┗━━━━━━━━━━━━━━━\n\n' +
        '━━━〔 グループ情報 〕━━━\n' +
        '@desc';
    conn.bye = '❖━━━〔 さようなら 〕━━━❖\n\n' +
        '(｡•́︿•̀｡) @user telah pergi\n' +
        'Semoga kita bertemu lagi 🌙';
    conn.spromote = '@user Sekarang jadi admin!';
    conn.sdemote = '@user Sekarang bukan lagi admin!';
    conn.sDesc = 'Deskripsi telah diubah menjadi \n@desc';
    conn.sSubject = 'Judul grup telah diubah menjadi \n@subject';
    conn.sIcon = 'Icon grup telah diubah!';
    conn.sRevoke = 'Link group telah diubah ke \n@revoke';
    conn.sAnnounceOn = 'Group telah di tutup!\nsekarang hanya admin yang dapat mengirim pesan.';
    conn.sAnnounceOff = 'Group telah di buka!\nsekarang semua peserta dapat mengirim pesan.';
    conn.sRestrictOn = 'Edit Info Grup di ubah ke hanya admin!';
    conn.sRestrictOff = 'Edit Info Grup di ubah ke semua peserta!';

    conn.handler = handlerModule.handler.bind(global.conn);
    conn.participantsUpdate = handlerModule.participantsUpdate.bind(global.conn);
    conn.groupsUpdate = handlerModule.groupsUpdate.bind(global.conn);
    conn.joinRequest = handlerModule.joinRequest.bind(global.conn);
    conn.connectionUpdate = connectionUpdate.bind(global.conn);

    conn.ev.on('call', async (call: any) => {
        try {
            if (call.status === 'ringing' || call.status === 'offer') {
                await conn.rejectCall(call.id, call.from);
                logInfo('Panggilan ditolak');
            }
        } catch { /* abaikan */ }
    });
    conn.ev.on('messages.upsert', conn.handler);
    conn.ev.on('group-participants.update', conn.participantsUpdate);
    conn.ev.on('groups.update', conn.groupsUpdate);
    conn.ev.on('group.join-request', conn.joinRequest);
    conn.ev.on('connection.update', conn.connectionUpdate);
    isInit = false;
    return true;
};

await (globalThis as any).reloadHandler(false);

// ===== global.plugins + watch plugin (gaya bot klasik) =====
const pluginFolder = path.join(process.cwd(), 'src', 'plugins');
const pluginFilter = (filename: string) => /\.ts$/.test(filename);
(globalThis as any).plugins = {};

async function filesInit() {
    // Bersihkan plugin lama yang sudah diganti (ekstrak zip tidak menghapus
    // file lama, dan upsw.ts lama menimpa perintah upswgc)
    for (const lama of ['upsw.ts', 'downloader.ts']) {
        try {
            unlinkSync(path.join(pluginFolder, lama));
            logInfo(`Plugin lama dihapus: ${lama}`);
        } catch { /* memang tidak ada */ }
    }
    for (const filename of readdirSync(pluginFolder).filter(pluginFilter)) {
        try {
            const file = path.join(pluginFolder, filename);
            const module = await import(pathToFileURL(file).href + '?v=' + Date.now());
            const h = module.default || module;
            (h as any).__file = filename;
            (globalThis as any).plugins[filename] = h;
        } catch (e) {
            logError(`load plugin ${filename}`, e);
            delete (globalThis as any).plugins[filename];
        }
    }
    reloadHandlers();
}
await filesInit();
logInfo(`Plugin termuat: ${Object.keys((globalThis as any).plugins).join(', ')}`);

// Watch folder plugin: file baru/berubah langsung dimuat ulang tanpa restart
try {
    watch(pluginFolder, async (_ev, filename) => {
        if (!filename || !pluginFilter(filename)) return;
        const file = path.join(pluginFolder, filename);
        if (!existsSync(file)) {
            delete (globalThis as any).plugins[filename];
            reloadHandlers();
            return;
        }
        try {
            const module = await import(pathToFileURL(file).href + '?v=' + Date.now());
            const h = module.default || module;
            (h as any).__file = filename;
            (globalThis as any).plugins[filename] = h;
            reloadHandlers();
            logInfo(`Plugin dimuat ulang: ${filename}`);
        } catch (e) {
            logError(`reload plugin ${filename}`, e);
        }
    });
} catch {
    logInfo('fs.watch tidak didukung di penyimpanan ini; addplugin tetap memuat plugin langsung.');
}

// ===== Server status =====
try {
    (await import('./server.ts')).default(PORT);
} catch (e) {
    logError('server', e);
}

// ===== Quick Test (ffmpeg, imagemagick, dll) =====
async function quickTest() {
    const test = await Promise.all([
        spawn('ffmpeg'),
        spawn('ffprobe'),
        spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-filter_complex', 'color', '-frames:v', '1', '-f', 'webp', '-']),
        spawn('convert'),
        spawn('magick'),
        spawn('gm'),
        spawn('find', ['--version'])
    ].map((p: any) => {
        return Promise.race([
            new Promise<boolean>(resolve => {
                p.on('close', (code: number) => resolve(code !== 127));
            }),
            new Promise<boolean>(resolve => {
                p.on('error', () => resolve(false));
            })
        ]);
    }));
    const [ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm] = test;
    const support = { ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm };
    (globalThis as any).support = support;
    Object.freeze((globalThis as any).support);
    if (!ffmpeg) logInfo('Silakan install ffmpeg agar bisa mengirim video (pkg install ffmpeg).');
    if (!convert && !magick && !gm) logInfo('Fitur stiker mungkin tidak bekerja tanpa imagemagick (pkg install imagemagick).');
}
quickTest().catch(() => { });

// ===== Perintah terminal dari launcher (index.ts) =====
process.on('message', (data: any) => {
    if (typeof data === 'number') {
        logInfo(`Launcher hidup ${Math.floor(data / 60)} menit.`);
        return;
    }
    const t = String(data || '').trim().toLowerCase();
    if (t === 'reset' || t === '/reset') process.send?.('reset');
    else if (t === 'uptime') process.send?.('uptime');
});
