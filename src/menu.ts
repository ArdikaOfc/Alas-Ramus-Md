import { config } from './config.ts';
import { jakartaNow, runtime } from './utils.ts';
import type { BotHandler } from './send.ts';

export const MENU_CATEGORIES = [
    { id: 'menu-all', title: 'Menu All', tag: 'all' },
    { id: 'menu-main', title: 'Menu Main', tag: 'main' },
    { id: 'menu-grup', title: 'Menu Grup', tag: 'grup' },
    { id: 'menu-tools', title: 'Menu Tools', tag: 'tools' },
    { id: 'menu-download', title: 'Menu Download', tag: 'downloader' },
    { id: 'menu-owner', title: 'Menu Owner', tag: 'owner' },
    { id: 'menu-rpg', title: 'Menu RPG', tag: 'rpg' },
    { id: 'menu-ai', title: 'Menu AI', tag: 'ai' },
    { id: 'menu-stiker', title: 'Menu Stiker', tag: 'stiker' },
    { id: 'menu-game', title: 'Menu Game', tag: 'game' }
];

export function header(name: string, uptime: number, prefix: string = config.prefix, info?: { role?: string, limit?: number, level?: number, premium?: boolean, owner?: boolean }) {
    const { hhmm } = jakartaNow();
    const role = info?.owner ? 'Owner 👑' : info?.premium ? 'Premium 💎' : (info?.role || 'Free user') + (info?.level && info.level > 0 ? ` (level ${info.level})` : '');
    const limitLine = (info?.owner || info?.premium)
        ? `♾️ Limit     : Unlimited ∞`
        : `⏳ Limit     : ${info?.limit ?? 0}/${config.limitDefault} per hari`;
    return `*${config.botName}*
Halo *${name}* 👋
⏰ Jam server : ${hhmm} WIB
⏱️ Aktif     : ${runtime(uptime)}
👑 Owner     : ${config.ownerName}
🧩 Prefix    : ${prefix}
👤 Kamu      : ${role}
${limitLine}`;
}

export function buildMenuText(tag: string, handlers: BotHandler[], name: string, uptime: number, isOwnerOrPremium: boolean, prefix: string = config.prefix, info?: { role?: string, limit?: number, level?: number, premium?: boolean, owner?: boolean }): string {
    let body = '';
    const sudah = new Set<string>();
    for (const h of handlers) {
        const tags = h.tags || [];
        if (!tags.includes(tag)) continue;
        if ((h.owner || h.premium) && !isOwnerOrPremium) continue;
        const cmds = (h.command || []).map(c => prefix + c).filter(c => !sudah.has(c) && sudah.add(c));
        if (!cmds.length) continue;t
        for (const c of cmds) body += `│ • ${c}\n`;
    }
    if (!body) body = '│ • (belum ada perintah)\n';
    return `${header(name, uptime, prefix, info)}
╭─❖ *MENU ${tag.toUpperCase()}*
${body}╰─❖
_Ketik ${config.prefix}menu untuk membuka daftar menu._`;
}

export interface AllMenuInfo {
    premium: boolean;
    role: string;
    limit: number;
    exp: number;
    level: number;
    totalUsers: number;
    registeredUsers: number;
}

const more = String.fromCharCode(8206);
const READMORE = more.repeat(4001);

const SMALL: Record<string, string> = {
    a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
    j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
    s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};
export function smallCaps(s: string): string {
    return String(s).split('').map(ch => {
        const low = ch.toLowerCase();
        return /[a-z]/.test(low) ? (SMALL[low] || ch) : ch;
    }).join('');
}

export function greeting(): string {
    const hour = Number(new Intl.DateTimeFormat('id-ID', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jakarta' }).format(new Date()));
    if (hour >= 4 && hour < 11) return 'Selamat pagi';
    if (hour >= 11 && hour < 15) return 'Selamat siang';
    if (hour >= 15 && hour < 18) return 'Selamat sore';
    return 'Selamat malam';
}

function tanggalJakarta(): string {
    return new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date());
}

function hms(sec: number): string {
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec) % 60;
    return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
}

export function clockString(ms: number): string {
    const h = Math.floor(ms / 3600000);
    const m = Math.floor(ms / 60000) % 60;
    const s = Math.floor(ms / 1000) % 60;
    return `${h}j ${m}m ${s}s`;
}

export function buildAllMenuText(handlers: BotHandler[], name: string, uptime: number, isOwnerOrPremium: boolean, prefix: string = config.prefix, info?: AllMenuInfo): string {
    const order = ['main', 'grup', 'tools', 'downloader', 'ai', 'stiker', 'game', 'rpg', 'owner'];
    const inf = info || {
        premium: isOwnerOrPremium, role: isOwnerOrPremium ? 'Owner' : 'Free user',
        limit: 0, exp: 0, level: 0, totalUsers: 0, registeredUsers: 0
    };
    const limit = inf.limit ?? 0;
    const exp = inf.exp ?? 0;
    const level = inf.level ?? 0;
    const totalUsers = inf.totalUsers ?? 0;
    const registeredUsers = inf.registeredUsers ?? 0;
    const role = inf.role || 'Free user';

    const head = `┌ ◦ *[ ${smallCaps(config.botName)} ]*
├ *${smallCaps(greeting())}*
│
│ ◦ ${smallCaps('Kamu')} : *${smallCaps(role)}${role === 'Owner' ? ' 👑' : role === 'Premium' ? ' 💎' : ''}${level > 0 ? ` (level ${level})` : ''}*
│ ◦ ${isOwnerOrPremium ? `♾️ ${smallCaps('Limit')} : *Unlimited ∞*` : `⏳ ${smallCaps('Limit')} : *${limit}/${config.limitDefault}* ${smallCaps('per hari')}`}
│ ◦ ${smallCaps('Exp')} : *${exp} ${smallCaps('xp')}*
│
│ ◦ ${smallCaps('Tanggal')} : *${smallCaps(tanggalJakarta())}*
│ ◦ ${smallCaps('Uptime')} : *${hms(uptime)}*
│ ◦ ${smallCaps('Database')} : ${registeredUsers} ${smallCaps('dari')} ${totalUsers}
│
│ ◦ ${smallCaps('Note')} :
│ ◦ *🄿* = ${smallCaps('Premium')}
│ ◦ *🄻* = ${smallCaps('Limit')}
│ ◦ *🄾* = ${smallCaps('Owner')}
└────`;

    let body = '';
    const sudah = new Set<string>();
    for (const tag of order) {
        const lines: string[] = [];
        for (const h of handlers) {
            if (!(h.tags || []).includes(tag)) continue;
            if ((h.owner || h.premium) && !isOwnerOrPremium) continue;
            const marks = `${h.premium ? ' 🄿' : ''}${h.limit ? ' 🄻' : ''}${h.owner ? ' 🄾' : ''}`;
            for (const c of h.command || []) {
                if (sudah.has(c)) continue;
                sudah.add(c);
                lines.push(`│ ◦ ${prefix}${c}${marks}`);
            }
        }
        if (lines.length) body += `\n┌ ◦ *[ ${smallCaps(tag.toUpperCase())} ${smallCaps('menu')} ]*\n${lines.join('\n')}\n└—`;
    }
    const knownTags = new Set(order);
    const lain: string[] = [];
    for (const h of handlers) {
        const tags = h.tags || [];
        if (!tags.length || tags.some(t => knownTags.has(t))) continue;
        if ((h.owner || h.premium) && !isOwnerOrPremium) continue;
        const marks = `${h.premium ? ' 🄿' : ''}${h.limit ? ' 🄻' : ''}${h.owner ? ' 🄾' : ''}`;
        for (const c of h.command || []) lain.push(`│ ◦ ${prefix}${c}${marks}`);
    }
    if (lain.length) body += `\n┌ ◦ *[ ${smallCaps('Plugin')} ${smallCaps('lain')} ]*\n${lain.join('\n')}\n└—`;

    return `${head}\n${body}`;
}

import fs from 'fs';
import path from 'path';
import { sendMedia } from './send.ts';
import { getUser } from './db.ts';

const VN_URL = 'https://raw.githubusercontent.com/Bell575/dat1/main/uploads/4c34d9-1761702925460.opus';

export async function sendVN(conn: any, m: any) {
    try {
        const vnPath = path.join(process.cwd(), 'media', 'vn.mp3');
        let audio: Buffer | null = null;
        if (fs.existsSync(vnPath) && fs.statSync(vnPath).size > 0) {
            const { toVN, audioWaveform } = await import('./lib/ffmpeg.ts');
            const raw = fs.readFileSync(vnPath);
            audio = await toVN(raw);
            const waveform = await audioWaveform(audio);
            await conn.sendMessage(m.chat, {
                audio,
                mimetype: 'audio/ogg; codecs=opus',
                ptt: true,
                ...(waveform ? { waveform } : {})
            }, { quoted: m.msg });
            return;
        }
        await conn.sendMessage(m.chat, { audio: { url: VN_URL }, mimetype: 'audio/mpeg', ptt: true }, { quoted: m.msg });
    } catch (e: any) {
        console.error('[vn] gagal kirim VN:', e?.message || e);
        try {
            await sendMedia(conn, m.chat, path.join(process.cwd(), 'media', 'vn.mp3'), '', m.msg, true);
        } catch { /* VN opsional, jangan bikin menu gagal */ }
    }
}

function isOwnerSender(sender: string): boolean {
    const digits = String(sender).replace(/[^0-9]/g, '');
    const pn = config.ownerNumber.replace(/[^0-9]/g, '');
    const lid = (config as any).ownerLid ? String((config as any).ownerLid).replace(/[^0-9]/g, '') : '';
    return digits === pn || (!!lid && digits === lid);
}

function menuImagePath(tag: string): string {
    return path.join(process.cwd(), 'media', 'img', 'menu.jpg');
}

export async function sendCategoryMenu(conn: any, m: any, tag: string) {
    const { getAllHandlers } = await import('./handler.ts');
    const { countUsers, allUsers } = await import('./db.ts');
    const hs = await getAllHandlers();
    const owner = isOwnerSender(m.sender);
    const u = getUser(m.sender);
    const isOwnerOrPremium = owner || u.premium;
    const info = {
        premium: u.premium || owner,
        role: owner ? 'Owner' : (u.premium ? 'Premium' : (u.role || 'Free user')),
        limit: u.limit ?? 0,
        exp: u.exp ?? 0,
        level: u.level ?? 0,
        totalUsers: countUsers(),
        registeredUsers: allUsers().filter(x => x.registered).length
    };
    const text = tag === 'all'
        ? buildAllMenuText(hs, m.pushName || 'Kawan', process.uptime(), isOwnerOrPremium, config.prefix, info)
        : buildMenuText(tag, hs, m.pushName || 'Kawan', process.uptime(), isOwnerOrPremium, config.prefix, { ...info, owner });
    const mediaPath = tag === 'all'
        ? path.join(process.cwd(), 'media', 'allmenu.mp4')
        : menuImagePath(tag);
    await sendMedia(conn, m.chat, mediaPath, text, m.msg);
   
    await sendVN(conn, m);
}

export async function handleMenuSelection(conn: any, m: any, rowId: string) {
    const cat = MENU_CATEGORIES.find(c => c.id === rowId);
    if (!cat) return;
    await sendCategoryMenu(conn, m, cat.tag);
}
