import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
const require = createRequire(import.meta.url);
import { config } from './config.ts';
import { getUser, saveDB, getChat } from './db.ts';
import { logChat, logError, logInfo } from './logger.ts';
import { loadExtraHandlers } from './plugin-loader.ts';
import { createSN } from './utils.ts';
import type { BotHandler, HandlerCtx } from './send.ts';

// Plugin inti dimuat lewat import dinamis yang dijaga try/catch: kalau
// SATU file plugin hilang (misal hasil ekstrak zip di Termux tidak
// lengkap), bot tetap hidup dan hanya plugin itu yang mati, dengan
// peringatan jelas di log — bukan uncaughtException yang mematikan semua.
const staticFiles = ['menu.ts', 'system.ts', 'plugin-manager.ts', 'ssweb.ts', 'sticker.ts',
    'group.ts', 'ai.ts', 'game.ts', 'rpg.ts', 'owner.ts', 'sewa.ts',
    'group-setting.ts', 'exec.ts'];
const staticHandlers: BotHandler[] = [];
let handleExec: any = async () => { };
let checkSewa: any = async () => { };
for (const file of staticFiles) {
    try {
        const mod: any = await import(`./plugins/${file}`);
        const h = mod.default;
        if (h) {
            (h as any).__file = file;
            staticHandlers.push(h);
        }
        if (file === 'exec.ts' && mod.handleExec) handleExec = mod.handleExec;
        if (file === 'sewa.ts' && mod.checkSewa) checkSewa = mod.checkSewa;
    } catch (e: any) {
        logError(`plugin inti ${file}`, e?.message || e);
    }
}

export const handlers: BotHandler[] = staticHandlers;

// Semua handler: dari global.plugins (cara bot MD klasik, diisi
// filesInit + watch di main.ts), fallback ke import statis + plugin file
// ===== Data pelacak klien pengirim =====
// Disimpan juga ke file (database/klien-pengirim.json) supaya plugin yang
// di-hot-reload bisa membacanya tanpa terkena cache modul ESM.
const KLIEN_FILE = path.join(process.cwd(), 'database', 'klien-pengirim.json');
const klienPengirim = new Map<string, { perangkat: string; waktu: number }>();
let simpanKlienTimer: ReturnType<typeof setTimeout> | null = null;

try {
    const mentah = JSON.parse(fs.readFileSync(KLIEN_FILE, 'utf8'));
    for (const [k, v] of Object.entries(mentah || {})) klienPengirim.set(k, v as any);
} catch { /* belum ada file */ }

function jadwalkanSimpanKlien() {
    if (simpanKlienTimer) return;
    simpanKlienTimer = setTimeout(() => {
        simpanKlienTimer = null;
        try {
            fs.mkdirSync(path.dirname(KLIEN_FILE), { recursive: true });
            const obj: any = {};
            for (const [k, v] of klienPengirim) obj[k] = v;
            fs.writeFileSync(KLIEN_FILE, JSON.stringify(obj));
        } catch { /* abaikan */ }
    }, 30000);
    if (typeof simpanKlienTimer.unref === 'function') simpanKlienTimer.unref();
}

export async function getAllHandlers(): Promise<BotHandler[]> {
    const extras = await loadExtraHandlers();
    const g = (globalThis as any).plugins;
    const globals: BotHandler[] = g ? Object.values(g) as BotHandler[] : [];
    // Plugin hasil reload watcher/addplugin dicek duluan supaya menimpa
    // versi lamanya. Setiap plugin hanya boleh masuk SEKALI (ditandai __file),
    // kalau tidak daftar perintah di menu jadi dobel.
    const seen = new Set<string>();
    const out: BotHandler[] = [];
    for (const h of [...globals, ...handlers, ...extras]) {
        const f = (h as any).__file;
        if (f) {
            if (seen.has(f)) continue;
            seen.add(f);
        }
        out.push(h);
    }
    // statistik untuk plugin totalfitur (dihitung ulang tiap panggilan,
    // murah: hanya menghitung)
    let totalCommand = 0;
    for (const h of out) {
        const c = (h as any).command;
        if (Array.isArray(c)) totalCommand += c.length;
        else if (c) totalCommand += 1;
    }
    (globalThis as any).statistikPlugin = {
        plugin: out.length,
        fitur: out.filter((h: any) => h.help && h.tags).length,
        command: totalCommand
    };
    return out;
}

function findCommand(cmd: string, hs: BotHandler[]): BotHandler | undefined {
    return hs.find(h => {
        const cmds = h.command as any;
        if (Array.isArray(cmds)) return cmds.includes(cmd);
        // Plugin gaya lama kadang pakai RegExp, contoh: command = /^menu$/
        if (cmds instanceof RegExp && cmds.source !== '(?:)') return cmds.test(cmd);
        return false;
    });
}

function isOwnerJid(jid: string) {
    if (jid === config.ownerNumber) return true;
    // WhatsApp baru kadang mengenali owner sebagai JID LID (angka lain),
    // angkanya terlihat di log debug. Isi ownerLid di config kalau perlu
    const ownerLid = String((config as any).ownerLid || '').replace(/[^0-9]/g, '');
    if (ownerLid && jid.split('@')[0] === ownerLid) return true;
    return false;
}

// Buang suffix perangkat (:12) dari JID
function cleanJid(jid: string): string {
    return String(jid || '').replace(/:\d+(?=@)/, '');
}

// WhatsApp baru sering memakai JID LID (xxxx@lid) sebagai pengirim di grup,
// jadi owner/admin tidak terdeteksi kalau dibandingkan dengan nomor HP.
// Peta LID -> nomor HP dibentuk dari data participants grup
function buildLidMap(participants: any[]): Record<string, string> {
    const map: Record<string, string> = {};
    for (const p of participants || []) {
        const pn = cleanJid(p.phoneNumber || p.jid || '');
        const lid = cleanJid(p.lid || (String(p.id || '').endsWith('@lid') ? p.id : ''));
        if (pn.endsWith('@s.whatsapp.net') && lid.endsWith('@lid')) {
            map[lid.split('@')[0]] = pn;
        }
    }
    return map;
}

// Cache metadata grup per chat (hindari spam API grup)
const groupMetaCache: Record<string, { meta: any; at: number }> = {};

// Antispam: jeda antar perintah per pengirim (owner & premium bebas)
const lastCommandAt = new Map<string, number>();

// Jalankan satu pesan
export async function processMessage(conn: any, m: any) {
    let body: string = (m.text || '').trim();

    // ===== Pelacak klien pengirim (dipakai .listbot) =====
    // ID pesan membocorkan klien yang mengirimnya:
    //   3A + 18  = iOS          3E + 20  = web/browser (WhatsApp Web
    //   ATAU library Node seperti Baileys — keduanya tak terbedakan)
    //   21/32 karakter = Android     diawali 3F = Desktop
    //   PENTING: ID acak 18 karakter (pola baileys modern, kebanyakan bot
    //   sekarang) BUKAN desktop — itu 'tidak dikenal' = diduga bot.
    //   getDevice bawaan fork salah mengelompokkannya sebagai desktop.
    // Data disimpan ke database/klien-pengirim.json (bukan modul) supaya
    // plugin yang di-hot-reload tetap bisa membacanya tanpa masalah cache ESM.
    try {
        const idPesan = String(m.key?.id || '');
        if (idPesan && m.sender) {
            const perangkat = /^3A.{18}$/.test(idPesan) ? 'ios'
                : /^3E.{20}$/.test(idPesan) ? 'web'
                : /^(.{21}|.{32})$/.test(idPesan) ? 'android'
                : /^3F/.test(idPesan) ? 'desktop'
                : 'tidak dikenal';
            klienPengirim.set(`${m.chat}|${m.sender}`, { perangkat, waktu: Date.now() });
            if (klienPengirim.size > 5000) {
                const tertua = klienPengirim.keys().next().value as string;
                klienPengirim.delete(tertua);
            }
            jadwalkanSimpanKlien();
        }
    } catch { /* abaikan */ }

    // Kunci ASLI setiap pesan (termasuk yang tanpa teks, misal stiker)
    // dicatat untuk reactstiker: kunci tebakan dari contextInfo bisa tidak
    // cocok dengan kunci asli di kabel, dan reaksi stiker tidak dirender.
    try {
        const kPesan = (m as any).key;
        if (kPesan?.id && m.chat) {
            const cacheKunci = (globalThis as any).kunciPesanReaksi || new Map<string, { key: any; waktu: number }>();
            (globalThis as any).kunciPesanReaksi = cacheKunci;
            cacheKunci.set(`${m.chat}|${kPesan.id}`, { key: { ...kPesan }, waktu: Date.now() });
            for (const [k, v] of cacheKunci) {
                if (Date.now() - v.waktu > 30 * 60_000) cacheKunci.delete(k);
            }
        }
    } catch { /* abaikan */ }

    // Debug tap tombol: selalu dicatat supaya ketahuan id apa yang datang
    const tapTypes = ['interactiveResponseMessage', 'listResponseMessage', 'buttonsResponseMessage', 'templateButtonReplyMessage'];
    if (tapTypes.includes(String(m.mtype))) {
        console.log('[tombol]', m.mtype, '=>', body ? JSON.stringify(body) : '(kosong)',
            JSON.stringify(m.msg || {}).slice(0, 200));
    }
    if (!body) return;

    // Respon tap tombol: WhatsApp sering hanya mengirim TEKS tombol
    // ("All Menu") tanpa id-nya. Kalau isi tap bukan perintah berprefix
    // dan bukan rowId menu-, petakan teksnya ke nama perintah yang dikenal
    // ("All Menu" -> allmenu, "OWNER" -> owner, dst) lalu jalankan.
    const isTap = tapTypes.includes(String(m.mtype));
    if (isTap) {
        const prefiksTap: string[] = [...((config as any).prefixes || [config.prefix])];
        if (!prefiksTap.some(p => body.startsWith(p)) && !/^menu-/.test(body.trim())) {
            const kandidat = [body];
            try {
                const params = JSON.parse((m.msg as any)?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson || '{}');
                if (params.display_text && params.display_text !== body) kandidat.push(params.display_text);
            } catch { /* abaikan */ }
            const hsTap = await getAllHandlers();
            for (const k of kandidat) {
                const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
                const cocok = hsTap.find(h => {
                    const cmds = h.command as any;
                    if (!Array.isArray(cmds)) return false;
                    return cmds.some((c: any) => String(c).toLowerCase().replace(/[^a-z0-9]/g, '') === norm);
                });
                if (cocok) {
                    body = (config.prefix || '.') + String(cocok.command[0]);
                    break;
                }
            }
        }
    }

    const isGroup = m.isGroup;

    // Cek sewa grup: kalau habis, bot memberi tahu lalu keluar
    if (isGroup) {
        try { await checkSewa(conn, m.chat); } catch { /* abaikan */ }
    }

    // Deteksi admin & bot admin (hanya di grup) + resolve LID pengirim.
    // Metadata grup di-cache 60 detik supaya tidak spam API grup
    // (spam API bisa kena rate-overlimit dan bot berhenti terima pesan)
    let isAdmin = false, isBotAdmin = false, participants: any[] = [];
    let senderJid = cleanJid(m.sender);
    if (isGroup) {
        try {
            let meta: any;
            const cached = groupMetaCache[m.chat];
            if (cached && Date.now() - cached.at < 60_000) {
                meta = cached.meta;
            } else {
                meta = await conn.groupMetadata(m.chat);
                groupMetaCache[m.chat] = { meta, at: Date.now() };
            }
            participants = meta.participants || [];
            const lidMap = buildLidMap(participants);
            if (senderJid.endsWith('@lid')) {
                senderJid = lidMap[senderJid.split('@')[0]] || senderJid;
            }
            // Auto LID -> JID: selalu pakai nomor HP kalau sudah ketemu,
            // supaya plugin tidak pernah melihat @lid
            if (senderJid.endsWith('@s.whatsapp.net') && m.sender !== senderJid) {
                m.sender = senderJid;
                if (m.key) m.key.participant = senderJid;
            }
            const botJid = cleanJid(conn.user?.id || '');
            const botLid = cleanJid(conn.user?.lid || '');
            const isAdminP = (p: any) => ['admin', 'superadmin'].includes(p.admin) &&
                (p.id === senderJid || p.id === m.sender || lidMap[String(p.id).split('@')[0]] === senderJid);
            isAdmin = participants.some(isAdminP);
            isBotAdmin = participants.some(p => ['admin', 'superadmin'].includes(p.admin) &&
                (p.id === botJid || (botLid && p.id === botLid)));
        } catch { /* abaikan */ }
    }

    const user = getUser(senderJid);
    if (user.sn === '') {
        user.sn = createSN(senderJid);
    }
    if (!user.name && m.pushName) user.name = m.pushName;

    const isOwner = isOwnerJid(senderJid);
    const isPremium = user.premium || isOwner;

    // Log konsol Termux (gaya kotak, chat panjang tetap terbaca):
    // kuning = pakai prefix ATAU plugin tanpa prefix yang jalan,
    // putih = pesan biasa, merah = error (logError)
    const matchedPrefix = (config.prefixes || [config.prefix]).find(p => body.startsWith(p));
    const hasPrefix = !!matchedPrefix;

    // Hook before: plugin seperti auto-download link berjalan untuk setiap
    // pesan, sebelum pencocokan perintah. Error di sini tidak boleh mematikan bot.
    // Plugin yang benar-benar bertindak mengembalikan true -> pesannya dicatat
    // kuning di log, sama seperti perintah berprefix.
    try {
        const hsBefore = await getAllHandlers();
        for (const h of hsBefore) {
            if (typeof (h as any).before === 'function') {
                const hasil = await (h as any).before(m, { conn, command: '', args: [], text: body, user, isOwner, isPremium, isAdmin, isBotAdmin });
                if (hasil === true) (m as any)._pluginJalan = true;
            }
        }
    } catch { /* abaikan */ }

    // '$' (exec owner) dan plugin tanpa prefix yang jalan dicatat kuning
    // juga, sama seperti perintah berprefix
    logChat(m, conn, user, hasPrefix || body.startsWith('$') || (m as any)._pluginJalan === true, groupMetaCache[m.chat]?.meta?.subject);

    // Respon tombol list (rowId "menu-xxx" tanpa prefix)
    if (!hasPrefix && /^menu-(main|all|grup|tools|download|owner|rpg|ai|stiker|game)$/.test(body.trim())) {
        const { handleMenuSelection } = await import('./menu.ts');
        if ((config as any).autoTyping) {
            try { await conn.sendPresenceUpdate('composing', m.chat); } catch { /* abaikan */ }
        }
        return handleMenuSelection(conn, m, body.trim());
    }

    // Perintah $ (tanpa prefix, khusus owner): jalankan perintah terminal
    if (!hasPrefix && body.startsWith('$')) {
        if (!isOwner) return; // bukan owner: diam saja
        return handleExec(conn, m, body.slice(1).trim());
    }

    if (!hasPrefix) return; // tanpa prefix: hanya dicatat putih

    const chatCfg = getChat(m.chat);

    // Mode hanya admin: peserta biasa tidak bisa memakai bot di grup ini
    if (isGroup && chatCfg.onlyadmin && !isAdmin && !isOwner) return;

    // Antispam: minimal jeda 5 detik antar perintah (bisa dimatikan per grup)
    if (chatCfg.antispam && !isOwner && !isPremium) {
        const last = lastCommandAt.get(senderJid) || 0;
        if (Date.now() - last < 5000) return;
        lastCommandAt.set(senderJid, Date.now());
    }

    const raw = body.slice(matchedPrefix!.length).trim();
    const [cmdRaw, ...args] = raw.split(/\s+/);
    const command = cmdRaw.toLowerCase();
    const text = raw.slice(cmdRaw.length).trim();

    const hs = await getAllHandlers();
    const h = findCommand(command, hs);
    if (!h) {
        // selalu terlihat di Termux biar tidak diam saat perintah tidak ketemu
        logInfo(`Perintah tidak dikenal: ${matchedPrefix}${command}`);
        return;
    }

    // Pengguna yang dibanned tidak bisa memakai perintah apa pun,
    // kecuali owner (owner tetap bisa, termasuk .unban)
    if (user.banned && !isOwner) {
        return conn.sendMessage(m.chat, {
            text: '❌ Kamu *dibanned* oleh owner dan tidak bisa memakai bot.\nHubungi owner untuk dibebaskan.'
        }, { quoted: m.msg });
    }

    const ctx: Omit<HandlerCtx, 'm'> = {
        conn, args, text, command, prefix: matchedPrefix!,
        isGroup, isOwner, isPremium,
        isAdmin, isBotAdmin, participants
    };

    const reply = (t: string) => conn.sendMessage(m.chat, { text: t }, { quoted: m.msg });

    try {
        // Cek ruang: grup / privat
        if (h.group && !isGroup) return reply('Perintah ini hanya bisa dipakai di grup.');
        if (h.private && isGroup) return reply('Perintah ini hanya bisa dipakai di chat pribadi.');

        // Wajib daftar (.reg) untuk menu stiker, grup, tools, ai, game, rpg, downloader
        const tags = h.tags || [];
        const needReg = h.register || tags.some(t => (config.needRegisterTags as any).includes(t));
        if (needReg && !user.registered && !isOwner) {
            return reply(`Kamu belum terdaftar!\nKetik *${config.prefix}reg <nama>* untuk mendaftar.\nContoh: *${config.prefix}reg Ardika.22*`);
        }

        // Hanya owner
        if (h.owner && !isOwner) return reply('Perintah ini khusus owner.');

        // Hanya premium (owner dianggap premium)
        if (h.premium && !isPremium) return reply('Perintah ini khusus user *premium*.');

        // Admin grup
        if (h.admin && isGroup && !isAdmin && !isOwner) return reply('Perintah ini khusus *admin grup*.');
        if (h.botAdmin && isGroup && !isBotAdmin) return reply('Jadikan bot sebagai *admin grup* dulu.');

        // Limit harian (reset jam 00:00, premium unlimited)
        if (h.limit && !isPremium && !isOwner) {
            if (user.limit <= 0) {
                return reply(`Limit harian kamu sudah habis!\nLimit di-reset setiap jam *00:00* WIB.\nMinta owner jadikan premium untuk limit unlimited.`);
            }
            user.limit -= 1;
            saveDB();
            logInfo(`${m.sender.split('@')[0]} memakai 1 limit (sisa ${user.limit})`);
            // pemberitahuan pengurangan limit (peringatan ekstra saat hampir habis)
            if (user.limit === 0) {
                await conn.sendMessage(m.chat, { text: '⚠️ Limit harianmu *habis*! Reset jam *00:00* WIB.' }, { quoted: m.msg });
            } else if (user.limit <= 3) {
                await conn.sendMessage(m.chat, { text: `🎯 -1 limit (sisa *${user.limit}*, hampir habis!)` }, { quoted: m.msg });
            } else {
                await conn.sendMessage(m.chat, { text: `🎯 -1 limit (sisa *${user.limit}*)` }, { quoted: m.msg });
            }
        }

        // Hitung total perintah (untuk .limit)
        user.totalCommands = (user.totalCommands || 0) + 1;
        saveDB();

        // Tampil "sedang mengetik..." selama fitur dijalankan
        if ((config as any).autoTyping) {
            try { await conn.sendPresenceUpdate('composing', m.chat); } catch { /* abaikan */ }
        }

        await h.run(m, ctx);

        // EXP & naik level (ala Nurutomo): setiap perintah memberi exp acak,
        // level naik otomatis dan role ikut rantai Newbie ㋡ s/d 𖤐 G O D 𖤐
        try {
            user.exp = (user.exp || 0) + Math.floor(Math.random() * 60) + 20;
            const { levelUp, roleFromLevel } = await import('./lib/levelling.ts');
            const up = levelUp(user.level || 0, user.exp);
            if (up.gained > 0) {
                user.level = up.level;
                user.role = roleFromLevel(user.level);
                saveDB();
                await reply(`*Selamat, ${m.pushName || 'Kawan'}!* 🎉\nKamu Telah Naik Level\n• *Level* : ${user.level - up.gained} ➠ ${user.level}\n• *Role* : *${user.role}*`);
            } else {
                saveDB();
            }
        } catch (e: any) {
            console.error('[level]', e?.message || e);
        }

        if ((config as any).autoTyping) {
            try { await conn.sendPresenceUpdate('paused', m.chat); } catch { /* abaikan */ }
        }
    } catch (e: any) {
        logError(`command ${command}`, e);
        const errMsg = `⚠️ *Terjadi kesalahan pada fitur ${config.prefix}${command}*\n\n\`\`\`${String(e?.message || e).slice(0, 800)}\`\`\`\n\nLaporan ini dikirim otomatis ke owner.`;
        reply(errMsg);
        // Kirim laporan error ke owner
        try {
            await conn.sendMessage(config.ownerNumber, {
                text: `🚨 *Laporan Error ${config.botName}*\n\nDari : ${user.name || m.sender}\nPerintah : ${config.prefix}${command}\n\n\`\`\`${String(e?.stack || e?.message || e).slice(0, 1200)}\`\`\``
            });
        } catch { /* abaikan */ }
    }
}

// Simpan SN ke user saat daftar
export function ensureSN(jid: string) {
    const u = getUser(jid);
    if (!u.sn) u.sn = createSN(jid);
    return u.sn;
}

// ===== Serialisasi pesan (dipindah dari main.ts) =====

// Bungkus pesan dibuka dulu: chat sementara (ephemeral), view once, dll.
export function unwrapMessage(message: any): any {
    let m = message;
    for (let i = 0; i < 5; i++) {
        const inner = m?.ephemeralMessage?.message
            || m?.viewOnceMessage?.message
            || m?.viewOnceMessageV2?.message
            || m?.viewOnceMessageV2Extension?.message
            || m?.documentWithCaptionMessage?.message;
        if (!inner) break;
        m = inner;
    }
    return m;
}

function firstText(m: any): string {
    if (!m) return '';
    const type = Object.keys(m)[0];
    const c = m[type];
    return c?.text || c?.caption || '';
}

// Bentuk objek m yang dipakai semua plugin
export function buildMessage(sock: any, msg: any) {
    const jid = msg.key.remoteJid;
    if (!jid || jid === 'status@broadcast') return null;
    const isGroup = jid.endsWith('@g.us');
    // Normalisasi sender: buang suffix perangkat (misal :12) supaya
    // deteksi owner/admin/premium tidak meleset
    // LID -> JID: WhatsApp mengirim PN asli di participantPn/senderPn,
    // pakai itu kalau ada supaya user tersimpan sebagai @s.whatsapp.net
    const rawSender = isGroup
        ? (msg.key.participantPn || msg.key.participantAlt || msg.participantPn || msg.key.participant || msg.participant || jid)
        : (msg.key.senderPn || msg.key.participantAlt || msg.senderPn || jid);
    const sender = String(rawSender).replace(/:\d+(?=@)/, '');
    // Chat pribadi yang masih @lid: pakai PN pengirim sebagai tujuan chat,
    // pesan ke @lid sering tidak terkirim / tampil "tidak mendukung"
    let chatJid: string = jid;
    if (!isGroup && /@lid/.test(jid) && !/@lid/.test(sender)) chatJid = sender;

    const full = unwrapMessage(msg.message);
    if (!full) return null;
    const type = Object.keys(full)[0];
    const content = full[type];
    let text = '';
    if (type === 'conversation' || type === 'extendedTextMessage') {
        text = content.text || '';
    } else if (type === 'interactiveResponseMessage') {
        // Respon tombol list/quick reply: ambil id dari paramsJson;
        // kalau id tidak ikut terkirim, pakai teks tombolnya
        const raw = content.nativeFlowResponseMessage?.paramsJson || '';
        try {
            const params = JSON.parse(raw || '{}');
            text = params.id || params.display_text || '';
        } catch {
            text = '';
        }
        if (!text && raw) {
            const match = String(raw).match(/"id"\s*:\s*"([^"]+)"/);
            if (match) text = match[1];
        }
        if (!text) text = content.nativeFlowResponseMessage?.id || '';
    } else if (type === 'listResponseMessage') {
        text = content.singleSelectReply?.selectedRowId || '';
    } else if (type === 'buttonsResponseMessage') {
        // Android mengirim selectedButtonId; iPhone kadang hanya
        // selectedDisplayText, jadi keduanya dipakai
        text = content.selectedButtonId || content.selectedDisplayText || '';
    } else if (type === 'templateButtonReplyMessage') {
        text = content.selectedId || content.selectedDisplayText || '';
    } else if (content?.caption) {
        text = content.caption;
    }

    // Pesan yang direply
    const ctx = content?.contextInfo;
    let quoted: any = null;
    if (ctx?.quotedMessage) {
        const qType = Object.keys(ctx.quotedMessage)[0];
        quoted = {
            raw: { key: { remoteJid: jid, fromMe: false, id: ctx.stanzaId, participant: ctx.participant }, message: ctx.quotedMessage },
            text: ctx.quotedMessage[qType]?.text || ctx.quotedMessage[qType]?.caption || '',
            imageMessage: qType === 'imageMessage' ? ctx.quotedMessage.imageMessage : null,
            videoMessage: qType === 'videoMessage' ? ctx.quotedMessage.videoMessage : null
        };
    }

    const mentionedJid: string[] = content?.contextInfo?.mentionedJid || [];
    const replyFn = (text: any, extra: any = {}) =>
        sock.sendMessage(chatJid, { text, ...extra }, { quoted: msg });

    return {
        key: msg.key,
        msg,
        chat: chatJid,
        sender,
        type,
        pushName: msg.pushName || '',
        text,
        isGroup,
        mentionedJid,
        quoted,
        messageStubType: msg.messageStubType,
        messageStubParameters: msg.messageStubParameters,
        reply: replyFn
    };
}

// ===== Handler gaya bot MD klasik (dibind di reloadHandler main.ts) =====

// messages.upsert: proses semua pesan masuk.
// Dipasang lewat conn.handler = handler.bind(global.conn), jadi conn
// diambil dari `this` (baileys mengirim payload upsert sebagai satu argumen)
export async function handler(this: any, chatUpdate: any) {
    const conn = (this && this.user) ? this : (globalThis as any).conn;
    if (!chatUpdate || !Array.isArray(chatUpdate.messages)) return;
    const { messages, type } = chatUpdate;
    if (type !== 'notify') return;
    // Penangkal respon dobel: WhatsApp kerap mengulang pesan yang sama
    // (replay setelah reconnect), jadi id yang sudah diproses dilewati.
    const storePesan: Map<string, any> = (globalThis as any).msgStore ||= new Map();
    const sudah: Set<string> = (globalThis as any).msgDiproses ||= new Set();
    // Penangkal respon pesan lama: saat bot baru nyala, WhatsApp mengirim
    // ulang pesan-pesan yang masuk selama bot mati. Pesan yang WAKTUNYA
    // lebih tua dari saat bot mulai dijalankan (dikurangi jeda 10 detik
    // untuk beda jam) dilewati, tidak dijawab.
    const waktuMulai = (globalThis as any).waktuMulaiBot ||= Date.now();
    for (const msg of messages || []) {
        try {
            if (!msg.message) continue;
            if (msg.key.remoteJid === 'status@broadcast') continue;
            const stempel = Number(msg.messageTimestamp) * 1000;
            if (stempel > 0 && stempel < waktuMulai - 10000) continue;
            // Termux dibuat senyap: tidak ada log per pesan sama sekali.
            // Satu-satunya baris yang tampil adalah kegagalan dekripsi dari
            // logger Baileys (lihat main.ts), karena itu petunjuk bot diam
            const kunciPesan = `${msg.key.remoteJid}|${msg.key.id}`;
            if (sudah.has(kunciPesan)) continue;
            sudah.add(kunciPesan);
            if (sudah.size > 1000) {
                const pertama = sudah.values().next().value;
                sudah.delete(pertama);
            }
            // Pesan dari nomor bot sendiri diproses hanya kalau diawali
            // prefix, '$', atau tap tombol menu
            if (msg.key.fromMe) {
                const t = (firstText(unwrapMessage(msg.message)) || '').trim();
                const prefixes: string[] = [...((config as any).prefixes || [config.prefix]), '$'];
                const isMenuTap = /^menu-(main|all|grup|tools|download|owner|rpg|ai|stiker|game)$/.test(t);
                if (!prefixes.some(p => t.startsWith(p)) && !isMenuTap) continue;
            }
            // Simpan pesan ke store kecil (untuk getMessage saat reply)
            try {
                storePesan.set(kunciPesan, msg.message);
                if (storePesan.size > 500) {
                    const first = storePesan.keys().next().value;
                    storePesan.delete(first);
                }
            } catch { /* abaikan */ }
            const m = buildMessage(conn, msg);
            if (!m) continue;
            // Pesan yang gagal didekripsi (stub CIPHERTEXT): sesi dengan
            // pengirim itu dihapus supaya dibangun ulang dari nol. Tanpa ini
            // sesi yang rusak (mis. "Received message with old counter")
            // tetap dipakai dan bot diam selamanya untuk pengirim itu
            const alasanStub = String(m.messageStubParameters?.[0] || '');
            if (m.messageStubType === 2 && /counter|session|matching|MAC/i.test(alasanStub) && !msg.key.fromMe) {
                (async () => {
                    try {
                        const repo = (conn as any).signalRepository;
                        if (m.isGroup && m.sender) {
                            const addr = repo?.jidToSignalProtocolAddress?.(m.sender);
                            if (addr) {
                                await (conn as any).authState.keys.set({ 'sender-key': { [`${m.chat}::${addr}`]: null } });
                            }
                            await repo?.deleteSession?.([m.sender]);
                        } else if (!m.isGroup && m.chat) {
                            await repo?.deleteSession?.([m.chat]);
                        }
                    } catch { /* abaikan */ }
                })();
            }
            // Auto read
            if (config.autoRead && !msg.key.fromMe) {
                try { await conn.readMessages([msg.key]); } catch { /* abaikan */ }
            }
            await processMessage(conn, m);
        } catch (e) {
            logError('messages.upsert', e);
        }
    }
}

// group-participants.update: welcome/goodbye/promote/demote
export async function participantsUpdate(this: any, update: any) {
    const conn = (this && this.user) ? this : (globalThis as any).conn;
    const { handleParticipantsUpdate } = await import('./group-events.ts');
    return handleParticipantsUpdate(conn, update);
}

// groups.update: perubahan judul/deskripsi/aturan grup
export async function groupsUpdate(this: any, updates: any[]) {
    const conn = (this && this.user) ? this : (globalThis as any).conn;
    const { handleGroupsUpdate } = await import('./group-events.ts');
    return handleGroupsUpdate(conn, updates);
}

// group.join-request: auto accept permintaan masuk grup
export async function joinRequest(this: any, update: any) {
    const conn = (this && this.user) ? this : (globalThis as any).conn;
    const { handleJoinRequest } = await import('./group-events.ts');
    return handleJoinRequest(conn, update);
}
