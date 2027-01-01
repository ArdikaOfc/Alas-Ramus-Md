import fs from 'fs';
import axios from 'axios';
import { config } from './config.ts';

export async function fetchJson(url: string, opts: any = {}) {
    const res = await axios.get(url, { timeout: 60000, ...opts });
    return res.data;
}

export function runtime(seconds: number) {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${d ? d + ' hari ' : ''}${h} jam ${m} menit ${s} detik`;
}

// Waktu bot dalam zona Asia/Jakarta
export function jakartaNow(): { date: Date; hhmm: string; hour: number; minute: number } {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat('en-GB', {
        timeZone: config.timezone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });
    const [hh, mm] = fmt.format(now).split(':');
    return { date: now, hhmm: `${hh}:${mm}`, hour: +hh, minute: +mm };
}

export function isAutoCloseTime(): boolean {
    const { hhmm } = jakartaNow();
    // tutup dari 22:30 sampai sebelum 05:00
    return hhmm >= config.autoCloseTime || hhmm < config.autoOpenTime;
}

export function extractNewsletterJid(link: string): string | null {
    const m = link.match(/channel\/([\w-]+)/);
    return m ? `${m[1]}@newsletter` : null;
}

export function extractGroupInvite(link: string): string | null {
    const m = link.match(/chat\.whatsapp\.com\/([\w-]+)/);
    return m ? m[1] : null;
}

export function fileExists(p: string): boolean {
    try {
        // File 0 byte (placeholder) dianggap tidak ada, supaya bot tidak
        // mencoba mengirim video/audio kosong
        return fs.existsSync(p) && fs.statSync(p).size > 0;
    } catch {
        return false;
    }
}

export function mediaPath(...parts: string[]): string {
    return path_join(process.cwd(), 'media', ...parts);
}

import path from 'path';
function path_join(...a: string[]) {
    return path.join(...a);
}

export function sleep(ms: number) {
    return new Promise(r => setTimeout(r, ms));
}

export function getRandomId(): string {
    return Math.random().toString(36).slice(2, 10);
}

// Buat SN (serial number) dari nomor user
export function createSN(jid: string): string {
    const num = jid.split('@')[0];
    let hash = 0;
    for (let i = 0; i < num.length; i++) {
        hash = ((hash << 5) - hash + num.charCodeAt(i)) | 0;
        hash = (hash * 31 + i * 7) | 0;
    }
    const hex = (hash >>> 0).toString(16).padStart(12, '0');
    return `${hex}${num.slice(-6)}`.slice(0, 24);
}
