import type { BotHandler } from '../send.ts';

// _p — kirim stiker dengan mengetik "p" saja (tanpa prefix).
// Diangkat dari plugin JS: ambil webp dari catbox, kirim sebagai stiker.

const URL_STIKER = 'https://files.catbox.moe/tp3d0c.webp';

const handler: BotHandler = {
    help: [],
    tags: [],
    run: async () => { /* tidak dipakai */ },
    before: async (m, { conn }) => {
        if (m.key?.fromMe || m.fromMe) return;
        const text = String(m.text || '').trim();
        if (!/^p$/i.test(text)) return;

        const res = await fetch(URL_STIKER, { signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(`gagal ambil stiker (status ${res.status})`);
        const buffer = Buffer.from(await res.arrayBuffer());
        return conn.sendMessage(m.chat, { sticker: buffer }, { quoted: m.msg });
    }
};

export default handler;
