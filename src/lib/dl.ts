import axios from 'axios';

// Helper bersama untuk semua plugin downloader-*.ts

export function pickUrl(data: any): string | null {
    if (!data) return null;
    if (typeof data === 'string') return data;
    return data.url || data.downloadUrl || data.link || (Array.isArray(data) ? data[0]?.url : null) || null;
}

export async function sendVideoOrImage(conn: any, m: any, urls: string[]) {
    let sent = false;
    for (const u of urls.slice(0, 5)) {
        if (!u) continue;
        try {
            const head = await axios.head(u, { timeout: 30000 });
            const type = String(head.headers['content-type'] || '');
            if (type.includes('video')) {
                await conn.sendMessage(m.chat, { video: { url: u }, caption: '✅ Selesai' }, { quoted: m.msg });
            } else {
                await conn.sendMessage(m.chat, { image: { url: u }, caption: '✅ Selesai' }, { quoted: m.msg });
            }
            sent = true;
        } catch { /* lanjut url berikutnya */ }
    }
    return sent;
}
