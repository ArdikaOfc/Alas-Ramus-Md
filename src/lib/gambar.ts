// lib/gambar.ts — pembuat thumbnail JPEG untuk pesan gambar.
//
// Fork @itsliaaa/baileys membuat thumbnail gambar sendiri lewat
// sharp / @napi-rs/image / jimp. Di Termux pustaka native (sharp) bisa
// gagal dimuat sehingga SEMUA pengiriman gambar gagal, sementara video
// aman karena thumbnail videonya lewat ffmpeg dan errornya ditelan.
// Solusinya: kita siapkan jpegThumbnail sendiri sebelum mengirim, maka
// fork tidak memanggil pustaka gambar sama sekali
// (requiresThumbnailComputation = false di prepareWAMessageMedia).

export async function thumbJpeg(media: Buffer, lebar = 48): Promise<Buffer | undefined> {
    if (!media || media.length < 50) return undefined;
    try {
        const sharp: any = await import('sharp').catch(() => null);
        if (sharp?.default) {
            return await sharp.default(media).resize(lebar).jpeg({ quality: 60 }).toBuffer();
        }
    } catch { /* lanjut ke jimp */ }
    try {
        const jimp: any = await import('jimp').catch(() => null);
        const Jimp = jimp?.Jimp || jimp?.default?.Jimp;
        if (Jimp) {
            const img = await Jimp.read(media);
            return await img.resize({ w: lebar }).getBuffer('image/jpeg', { quality: 60 });
        }
    } catch { /* biarkan tanpa thumbnail */ }
    return undefined;
}

// Pasang pembungkus di socket: setiap pengiriman yang membawa gambar
// (Buffer atau URL) otomatis disertai jpegThumbnail buatan sendiri.
// Taxakan di socket utama dan socket jadibot.
export function bungkusKirimGambar(conn: any) {
    if (!conn || conn.__kirimGambarDibungkus) return conn;
    const kirimAsli = conn.sendMessage.bind(conn);
    conn.sendMessage = async (jid: any, content: any, opts: any) => {
        try {
            // Tempel adReply (tanda diteruskan + nama saluran dari
            // _allfake) ke pesan teks polos yang belum punya contextInfo
            if (content && content.text != null && content.contextInfo == null) {
                const adReply = (globalThis as any).adReply;
                if (adReply?.contextInfo) {
                    content = { ...content, contextInfo: { ...adReply.contextInfo } };
                }
            }
            if (content && content.image != null && content.jpegThumbnail == null) {
                let media: any = content.image;
                if (media && typeof media === 'object' && media.url) {
                    // Gambar dari URL (Pinterest, autodownload): unduh sendiri
                    // untuk dibuat thumbnailnya, batasi 20 MB.
                    const res = await fetch(media.url, { signal: AbortSignal.timeout(30000) }).catch(() => null);
                    if (res?.ok) {
                        const buf = Buffer.from(await res.arrayBuffer());
                        if (buf.length > 100 && buf.length < 20 * 1024 * 1024) media = buf;
                    }
                }
                if (Buffer.isBuffer(media)) {
                    const thumb = await thumbJpeg(media);
                    if (thumb) content = { ...content, jpegThumbnail: thumb };
                }
            }
        } catch { /* kirim apa adanya */ }
        return kirimAsli(jid, content, opts);
    };
    conn.__kirimGambarDibungkus = true;
    return conn;
}
