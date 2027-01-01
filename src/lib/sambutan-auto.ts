import { config } from '../config.ts';
import { jakartaNow } from '../utils.ts';
import { logInfo, logError } from '../logger.ts';

// Sambutan otomatis selamat pagi & selamat malam: bot mengirim gambar
// random (dari URL) + audio (satu audio tetap, dari URL) ke chat tujuan
// pada jam yang diatur di config.sambutan. Kalau gambar/audio gagal
// diunduh, sambutan tetap terkirim sebagai teks.

interface KondisiSambutan {
    aktif: boolean;
    keGrup: boolean;
    chat: string;
    jamPagi: string;
    jamMalam: string;
    gambarPagi: string[];
    gambarMalam: string[];
    audio: string;
}

// tanggal terakhir tiap sambutan terkirim (biar cuma sekali sehari)
const terkirim = (globalThis as any).sambutanOtomatisTerkirim || { pagi: '', malam: '' };
(globalThis as any).sambutanOtomatisTerkirim = terkirim;

async function unduh(url: string): Promise<Buffer | null> {
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return buf.length > 1000 ? buf : null;
    } catch {
        return null;
    }
}

// daftar tujuan: semua grup yang diikuti bot, atau satu chat pribadi
async function tujuan(conn: any, s: KondisiSambutan): Promise<string[]> {
    if (s.keGrup) {
        try {
            const grup = await conn.groupFetchAllParticipating();
            return Object.keys(grup || {});
        } catch (e: any) {
            logError('sambutan', e);
            return [];
        }
    }
    return [s.chat || config.ownerNumber];
}

async function kirimSambutan(conn: any, jenis: 'pagi' | 'malam'): Promise<void> {
    const s = (config as any).sambutan as KondisiSambutan;
    const teks = jenis === 'pagi'
        ? '🌅 *Selamat pagi!*\nSemoga harimu menyenangkan ☀️'
        : '🌙 *Selamat malam!*\nJangan lupa istirahat 💤';
    try {
        // gambar random dari daftar URL sesuai waktu (pagi/malam beda daftar)
        const daftar = ((jenis === 'pagi' ? s?.gambarPagi : s?.gambarMalam) || []).filter(Boolean);
        const urlGambar = daftar.length
            ? daftar[Math.floor(Math.random() * daftar.length)]
            : null;
        const gambar = urlGambar ? await unduh(urlGambar) : null;
        // audio tetap (bukan random), sekali unduh dipakai untuk semua tujuan
        const audio = s?.audio ? await unduh(s.audio) : null;
        const chats = await tujuan(conn, s);
        for (const chat of chats) {
            try {
                if (gambar) {
                    await conn.sendMessage(chat, { image: gambar, caption: teks }, {});
                } else {
                    await conn.sendMessage(chat, { text: teks }, {});
                }
                if (audio) {
                    await conn.sendMessage(chat, { audio, mimetype: 'audio/mpeg' }, {});
                }
            } catch (e: any) {
                logError('sambutan', e);
            }
        }
        if (!audio && s?.audio) {
            logError('sambutan', new Error('audio sambutan gagal diunduh (cek URL di config.sambutan.audio)'));
        }
        logInfo(`sambutan ${jenis} terkirim ke ${chats.length} chat`);
    } catch (e: any) {
        logError('sambutan', e);
    }
}

export function startSambutanAuto(conn: any): void {
    const s = (config as any).sambutan as KondisiSambutan | undefined;
    if (!s?.aktif) return;
    setInterval(() => {
        try {
            const { hhmm, date } = jakartaNow();
            const tanggal = date.toISOString().slice(0, 10);
            if (hhmm === s.jamPagi && terkirim.pagi !== tanggal) {
                terkirim.pagi = tanggal;
                void kirimSambutan(conn, 'pagi');
            }
            if (hhmm === s.jamMalam && terkirim.malam !== tanggal) {
                terkirim.malam = tanggal;
                void kirimSambutan(conn, 'malam');
            }
        } catch { /* jadwal berjalan terus */ }
    }, 30_000);
    logInfo(`sambutan otomatis aktif (pagi ${s.jamPagi}, malam ${s.jamMalam})`);
}
