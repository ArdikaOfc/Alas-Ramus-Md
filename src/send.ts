import fs from 'fs';
import path from 'path';
import { fileExists, getRandomId } from './utils.ts';

export interface HandlerCtx {
    conn: any;       // socket baileys
    m: any;          // pesan (sudah diproses)
    args: string[];
    text: string;    // seluruh teks setelah command
    command: string;
    prefix: string;
    isGroup: boolean;
    isOwner: boolean;
    isPremium: boolean;
    isAdmin: boolean;    // user admin grup
    isBotAdmin: boolean; // bot admin grup
    participants: any[];
}

export interface BotHandler {
    help?: string[];
    command?: string[];
    tags?: string[];
    prefix?: boolean;      // butuh prefix (default true)
    owner?: boolean;
    premium?: boolean;
    admin?: boolean;
    botAdmin?: boolean;
    group?: boolean;
    private?: boolean;
    register?: boolean;    // wajib .reg dulu
    limit?: boolean;       // memakai limit harian
    run: (m: any, ctx: Omit<HandlerCtx, 'm'>) => Promise<any>;
    before?: (m: any, ctx: Omit<HandlerCtx, 'm'>) => Promise<any>; // jalan untuk SETIAP pesan (tanpa perintah)
}

// Kirim reaksi emoji ke pesan (⏳ proses, ✅ berhasil, ❌ gagal)
export async function sendReact(conn: any, m: any, emoji: string): Promise<void> {
    try {
        await conn.sendMessage(m.chat, { react: { text: emoji, key: m.msg?.key } });
    } catch {
        // Reaksi gagal: abaikan saja
    }
}

// Kirim file media dari folder media/, fallback ke teks kalau file tidak ada
export async function sendMedia(
    conn: any, chat: string, filePath: string, caption: string, quoted: any, asVN = false
) {
    if (!fileExists(filePath)) {
        // Tanpa media dan tanpa teks: jangan kirim apa pun (bukan pesan kosong)
        if (!caption) return;
        return conn.sendMessage(chat, { text: caption }, { quoted });
    }
    const ext = path.extname(filePath).toLowerCase();
    const buf = fs.readFileSync(filePath);
    if (['.mp4', '.mkv', '.webm'].includes(ext)) {
        return conn.sendMessage(chat, { video: buf, caption, mimetype: 'video/mp4', gifPlayback: false }, { quoted });
    }
    if (['.mp3', '.ogg', '.m4a', '.opus', '.wav'].includes(ext)) {
        return conn.sendMessage(chat, { audio: buf, mimetype: 'audio/mpeg', ptt: asVN }, { quoted });
    }
    if (['.webp'].includes(ext)) {
        return conn.sendMessage(chat, { sticker: buf }, { quoted });
    }
    return conn.sendMessage(chat, { image: buf, caption }, { quoted });
}

// Tombol modern (interactiveMessage + nativeFlowMessage): format inilah yang
// dirender WhatsApp Android sekarang. Dirakit manual dan dikirim lewat
// relayMessage, karena:
// - kunci `nativeFlow` fork merakit pesan TANPA header (Android menolak:
//   "tidak mendukung"), dan varian medianya malah error;
// - kunci `buttons` (buttonsMessage) sudah tidak dirender Android lagi
//   (yang tampil hanya medianya: "cuman audionya doang").
// Tanda ephemeral (24 jam) ditempel di contextInfo sesuai permintaan.
export async function sendInteractive(
    conn: any, chat: string,
    opts: {
        text: string;
        footer: string;
        buttons: { text: string; id?: string; sections?: any[] }[];
        mediaPath?: string;
        mediaKind?: 'image' | 'video';
    },
    quoted: any
) {
    const { prepareWAMessageMedia, generateWAMessageFromContent } = await import('@itsliaaa/baileys');

    const header: any = { hasMediaAttachment: false };
    if (opts.mediaPath && fileExists(opts.mediaPath)) {
        const kind = opts.mediaKind === 'video' ? 'video' : 'image';
        try {
            const prep: any = await prepareWAMessageMedia(
                { [kind]: fs.readFileSync(opts.mediaPath) },
                { upload: conn.waUploadToServer, jid: chat }
            );
            const mediaMsg = prep[`${kind}Message`];
            if (mediaMsg) {
                if (kind === 'video') mediaMsg.gifPlayback = true;
                header.hasMediaAttachment = true;
                header[`${kind}Message`] = mediaMsg;
            }
        } catch (e) {
            console.error('[interactive] header media gagal, kirim tanpa header:', e?.message || e);
        }
    }

    const interactive: any = {
        interactiveMessage: {
            header,
            body: { text: opts.text },
            footer: { text: opts.footer },
            nativeFlowMessage: {
                buttons: opts.buttons.map(b => b.sections
                    ? { name: 'single_select', buttonParamsJson: JSON.stringify({ title: b.text, sections: b.sections }) }
                    : { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: b.text, id: b.id }) })
            }
        }
    };

    // Bungkus ephemeral (24 jam) sesuai permintaan; proto InteractiveMessage
    // fork ini tidak punya contextInfo sendiri, jadi pembungkusnya di luar
    const content: any = { ephemeralMessage: { message: interactive } };

    const { getRandomId } = await import('./utils.ts');
    const msg = generateWAMessageFromContent(chat, content, { quoted, messageId: getRandomId() });
    return conn.relayMessage(chat, msg.message, { messageId: msg.key.id });
}

// Single button yang membuka daftar menu (single select).
// Pakai format interactiveMessage modern (lihat sendInteractive di atas).
export async function sendListButton(
    conn: any, chat: string, title: string, footer: string,
    buttonText: string, rows: { title: string; rowId: string; description?: string }[], quoted: any,
    mediaPath?: string
) {
    return sendInteractive(conn, chat, {
        text: title,
        footer,
        buttons: [{
            text: buttonText,
            sections: [{
                title: 'Daftar Menu',
                highlight_label: 'Alas Ramus-MD',
                rows: rows.map(r => ({ title: r.title, description: r.description || '', id: r.rowId }))
            }]
        }],
        mediaPath
    }, quoted);
}
