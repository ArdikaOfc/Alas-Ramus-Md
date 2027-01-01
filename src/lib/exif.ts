// src/lib/exif.ts — sisipkan EXIF packname/author ke file webp stiker
// tanpa sharp: dibangun manual sesuai struktur RIFF WebP.
// Layout disamakan PERSIS dengan node-webpmux (pustaka yang dipakai
// wa-sticker-formatter): chunk EXIF ditaruh di AKHIR file setelah data
// gambar/frame, bukan setelah VP8X. WhatsApp hanya menerima urutan ini.

/** Bangun buffer EXIF berisi nama pack & author.
 * Format persis seperti wa-sticker-formatter: tag khusus WhatsApp
 * 0x5741 ("AW") di IFD0, nilainya JSON mentah UTF-8.
 * soundSha256 (opsional): base64 SHA-256 dari audio OGG stiker bersuara.
 * WAJIB untuk stiker bersuara: WhatsApp mencocokkan audio lewat field ini,
 * tanpa itu stiker tampil tapi suaranya tidak bisa diputar. */
export function buildStickerExif(pack: string, author: string, soundSha256?: string | null): Buffer {
    const meta: Record<string, unknown> = {
        'sticker-pack-id': 'AlasRamus-MD',
        'sticker-pack-name': pack,
        'sticker-pack-publisher': author,
        'sticker-pack-author': author,
        emojis: ['😀', '🎉']
    };
    if (soundSha256) meta['sound-sha256'] = soundSha256;
    const json = JSON.stringify(meta);
    const data = Buffer.from(json, 'utf8');
    // Header TIFF + IFD0 dengan satu entri tag 0x5741 tipe UNDEFINED,
    // nilai (JSON) langsung di offset 0x16
    const exif = Buffer.concat([
        Buffer.from([
            0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x16, 0x00, 0x00, 0x00
        ]),
        data
    ]);
    exif.writeUIntLE(data.length, 14, 4);
    return exif;
}

function chunkSizeAlign(n: number): number {
    return n + (n % 2); // chunk ganjil diberi 1 byte padding
}

/** Baca daftar chunk RIFF dari webp. */
function parseChunks(buf: Buffer): { fourcc: string, start: number, size: number, total: number }[] {
    const chunks: { fourcc: string, start: number, size: number, total: number }[] = [];
    let off = 12; // lewati RIFF + size + WEBP
    while (off + 8 <= buf.length) {
        const fourcc = buf.toString('ascii', off, off + 4);
        const size = buf.readUInt32LE(off + 4);
        const total = 8 + chunkSizeAlign(size);
        chunks.push({ fourcc, start: off, size, total });
        off += total;
    }
    return chunks;
}

/** Dimensi kanvas dari chunk VP8 (lossy) atau VP8L (lossless). */
function canvasSize(buf: Buffer, fourcc: string, payloadStart: number): { w: number, h: number } {
    if (fourcc === 'VP8 ') {
        const w = buf.readUInt16LE(payloadStart + 6) & 0x3fff;
        const h = buf.readUInt16LE(payloadStart + 8) & 0x3fff;
        return { w, h };
    }
    if (fourcc === 'VP8L') {
        const b = buf.readUInt32LE(payloadStart + 1);
        return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
    }
    return { w: 512, h: 512 };
}

function chunk(fourcc: string, payload: Buffer): Buffer {
    const c = Buffer.alloc(8 + chunkSizeAlign(payload.length));
    c.write(fourcc, 0, 'ascii');
    c.writeUInt32LE(payload.length, 4);
    payload.copy(c, 8);
    return c;
}

/**
 * Sisipkan EXIF ke webp dengan urutan chunk persis seperti node-webpmux:
 *   VP8X -> [ICCP] -> (ANIM+ANMF | ALPH+VP8/VP8L) -> EXIF -> [XMP]
 * File dibangun ulang dari chunk aslinya, EXIF selalu di akhir.
 */
export function injectExif(webp: Buffer, exif: Buffer): Buffer {
    const chunks = parseChunks(webp);
    if (!chunks.length) return webp;

    const has = (f: string) => chunks.some(c => c.fourcc === f);
    const hasAnim = has('ANIM') || has('ANMF');
    const vp8x = chunks.find(c => c.fourcc === 'VP8X');

    // Dimensi kanvas: dari VP8X kalau ada, kalau tidak dari chunk media pertama
    let w = 512, h = 512;
    if (vp8x) {
        // payload: flags(1) + reserved(3) + w(3) + h(3)
        w = webp.readUIntLE(vp8x.start + 8 + 4, 3) + 1;
        h = webp.readUIntLE(vp8x.start + 8 + 7, 3) + 1;
    } else {
        const media = chunks.find(c => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
        if (media) ({ w, h } = canvasSize(webp, media.fourcc, media.start + 8));
    }

    // Flag VP8X persis node-webpmux: ICC 0x20, alpha 0x10 (hanya file statis
    // dengan ALPH), EXIF 0x08, XMP 0x04, animasi 0x02
    let flags = 0x08; // EXIF selalu ada
    if (has('ICCP')) flags |= 0x20;
    if (!hasAnim && has('ALPH')) flags |= 0x10;
    if (has('XMP ')) flags |= 0x04;
    if (hasAnim) flags |= 0x02;

    const vp8xChunk = Buffer.alloc(8 + 10);
    vp8xChunk.write('VP8X', 0, 'ascii');
    vp8xChunk.writeUInt32LE(10, 4);
    vp8xChunk[8] = flags;
    vp8xChunk.writeUIntLE(w - 1, 12, 3);
    vp8xChunk.writeUIntLE(h - 1, 15, 3);

    // Susun ulang: VP8X, ICCP, data gambar/frame, EXIF, XMP
    const pick = (f: string) => chunks
        .filter(c => c.fourcc === f)
        .map(c => webp.slice(c.start, c.start + c.total));

    const parts: Buffer[] = [
        Buffer.from('RIFF', 'ascii'),
        Buffer.alloc(4),
        Buffer.from('WEBP', 'ascii'),
        vp8xChunk
    ];
    parts.push(...pick('ICCP'));
    if (hasAnim) {
        parts.push(...pick('ANIM'), ...pick('ANMF'));
    } else {
        parts.push(...pick('ALPH'), ...pick('VP8 '), ...pick('VP8L'));
    }
    parts.push(chunk('EXIF', exif));
    parts.push(...pick('XMP '));

    const out = Buffer.concat(parts);
    out.writeUInt32LE(out.length - 8, 4);
    return out;
}

/** Baca dimensi canvas webp (VP8X, atau header VP8/VP8L kalau tanpa VP8X).
 * Dipakai untuk field width/height stiker yang WhatsApp harapkan ada. */
export function getWebpSize(webp: Buffer): { width: number; height: number } {
    try {
        if (webp.length < 30 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') {
            return { width: 512, height: 512 };
        }
        const fourcc = webp.toString('ascii', 12, 16);
        if (fourcc === 'VP8X') {
            const w = 1 + webp.readUIntLE(24, 3);
            const h = 1 + webp.readUIntLE(27, 3);
            return { width: w, height: h };
        }
        if (fourcc === 'VP8 ') {
            // sync code 9d 01 2a di offset 23, lalu 2 byte lebar + 2 byte tinggi
            const w = webp.readUInt16LE(26) & 0x3fff;
            const h = webp.readUInt16LE(28) & 0x3fff;
            if (w > 0 && h > 0) return { width: w, height: h };
        }
        if (fourcc === 'VP8L') {
            const b = webp.readUInt32LE(21);
            const w = (b & 0x3fff) + 1;
            const h = ((b >> 14) & 0x3fff) + 1;
            if (w > 0 && h > 0) return { width: w, height: h };
        }
    } catch { /* biarkan default */ }
    return { width: 512, height: 512 };
}

/** Gabungan siap pakai: webp + pack + author. */
export function addStickerExif(webp: Buffer, pack: string, author: string, soundSha256?: string | null): Buffer {
    try {
        return injectExif(webp, buildStickerExif(pack, author, soundSha256));
    } catch {
        return webp; // gagal menyisip EXIF: kirim stiker tanpa pack
    }
}
