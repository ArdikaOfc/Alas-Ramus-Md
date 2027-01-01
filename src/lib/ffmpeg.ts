// src/lib/ffmpeg.ts — konversi media pakai ffmpeg (ada di Termux: pkg install ffmpeg)
// Dipakai untuk menarik suara video/audio (stiker bersuara) dan cadangan konversi mp4.
import { execFile } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import path from 'path';
import { randomBytes } from 'crypto';

async function run(args: string[]): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 300000 }, (err, _out, stderr) => {
            if (err) return reject(new Error(`ffmpeg gagal: ${String(stderr || err.message).slice(0, 300)}`));
            resolve();
        });
    });
}

async function withTempDir<T>(fn: (dir: string, input: string, output: string) => Promise<T>): Promise<T> {
    // Berkas sementara ditaruh di folder bot (tmp/ffmpeg), bukan di tmp
    // milik Termux ($PREFIX/tmp) supaya bisa dilihat dan dibersihkan
    // lewat file manager
    const { mkdirSync, readdirSync, statSync } = await import('fs');
    const induk = path.join(process.cwd(), 'tmp', 'ffmpeg');
    mkdirSync(induk, { recursive: true });
    // Bersihkan sisa konversi lama (lebih dari 2 jam) saat pertama dipakai
    try {
        for (const d of readdirSync(induk)) {
            const p = path.join(induk, d);
            if (Date.now() - statSync(p).mtimeMs > 2 * 60 * 60 * 1000) {
                rm(p, { recursive: true, force: true }).catch(() => {});
            }
        }
    } catch { /* abaikan */ }
    const dir = await mkdtemp(path.join(induk, 'aramus-'));
    const input = path.join(dir, `in-${randomBytes(4).toString('hex')}`);
    const output = path.join(dir, 'out');
    try {
        return await fn(dir, input, output);
    } finally {
        rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

// Normalisasi ulang webp (animasi tetap animasi): dipakai sebagai
// penolong saat webp bawaan WhatsApp menolak disuntik EXIF.
// Memakai sharp, bukan ffmpeg (muxer webp ffmpeg sering menolak).
export async function reencodeWebp(media: Buffer): Promise<Buffer> {
    const sharp = (await import('sharp')).default;
    return sharp(media, { animated: true }).webp({ quality: 90 }).toBuffer();
}

// Durasi media (detik) lewat ffprobe
export async function getDuration(media: Buffer): Promise<number> {
    return withTempDir(async (_dir, input) => {
        await writeFile(input, media);
        // Coba ffprobe dulu; kalau tidak ada di perangkat, baca "Duration:"
        // dari keluaran `ffmpeg -i` (ffmpeg selalu ada, ffprobe kadang tidak)
        try {
            const dur = await new Promise<number>((resolve, reject) => {
                execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', input], { timeout: 30000 }, (err, out) => {
                    if (err) return reject(err);
                    resolve(parseFloat(String(out).trim()) || 0);
                });
            });
            if (dur > 0) return dur;
        } catch { /* lanjut ke ffmpeg */ }
        const dur2 = await new Promise<number>((resolve) => {
            execFile('ffmpeg', ['-hide_banner', '-i', input], { timeout: 30000 }, (_err, _out, stderr) => {
                const m = String(stderr).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
                resolve(m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : 0);
            });
        });
        return dur2;
    });
}

// Batas WhatsApp untuk stiker: animasi sekitar 500 KB / 10 detik,
// jadi hasil encode dicek ukurannya dan di-encode ulang lebih ringan
// kalau kebesaran (stiker kebesaran tidak bisa dibuka WhatsApp).
const MAX_STICKER_BYTES = 480_000;

// Gambar -> webp statis 512x512 (jalur utama, tanpa sharp)
export async function toWebpImage(media: Buffer): Promise<Buffer> {
    return withTempDir(async (_dir, input, output) => {
        await writeFile(input, media);
        const enc = (q: number) => run([
            '-i', input,
            // Ikut rasio asli, TANPA pad: tidak ada latar hitam
            '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,crop=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(q),
            `${output}.webp`
        ]).then(() => readFile(`${output}.webp`));
        let webp = await enc(80);
        if (webp.length > MAX_STICKER_BYTES) webp = await enc(55);
        if (webp.length > MAX_STICKER_BYTES) webp = await enc(35);
        return webp;
    });
}

// Video/GIF -> webp animasi 512x512 (jalur utama, tanpa sharp).
// Durasi visual dipotong 10 detik (batas stiker animasi WhatsApp);
// untuk stiker bersuara (.sa) audionya tetap mengikuti panjang media.
export async function toAnimatedWebp(media: Buffer, maxSeconds = 10): Promise<Buffer> {
    return withTempDir(async (_dir, input, output) => {
        await writeFile(input, media);
        const enc = (fps: number, q: number) => run([
            '-i', input,
            '-t', String(maxSeconds),
            '-vf', `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease,crop=trunc(iw/2)*2:trunc(ih/2)*2,split[a][b];[a]palettegen[p];[b][p]paletteuse`,
            '-an', '-loop', '0',
            '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(q),
            `${output}.webp`
        ]).then(() => readFile(`${output}.webp`));
        let webp = await enc(12, 70);
        if (webp.length > MAX_STICKER_BYTES) webp = await enc(10, 55);
        if (webp.length > MAX_STICKER_BYTES) webp = await enc(8, 40);
        if (webp.length > MAX_STICKER_BYTES) webp = await enc(6, 30);
        return webp;
    });
}

// Suara dari video/audio -> ogg/opus (format stiker bersuara WhatsApp).
// WAJIB MONO (1 kanal) 48 kHz: audio stereo/sampel lain memicu
// "tidak bisa memutar suara stiker" di WhatsApp Android.
// -map 0:a:0 selalu ambil stream audio pertama (hindari suara kosong).
// Tanpa batas durasi: mengikuti panjang video/audionya.
/** Ekstrak audio jadi OGG Opus mono 48 kHz.
 * maxSeconds: potong durasi audio (WhatsApp hanya memutar stiker bersuara
 * sampai 5 detik untuk stiker dari video, 10 detik untuk stiker dari gambar). */
export async function extractAudioOgg(media: Buffer, maxSeconds?: number): Promise<Buffer> {
    return withTempDir(async (_dir, input, output) => {
        await writeFile(input, media);
        const cap = maxSeconds && maxSeconds > 0 ? ['-t', String(Math.floor(maxSeconds))] : [];
        // Opsi persis referensi Kaguya: aresample async, -vbr on,
        // -application audio, -avoid_negative_ts make_zero
        const opsi = ['-af', 'aresample=48000:async=1:first_pts=0', '-c:a', 'libopus',
            '-b:a', '48k', '-vbr', 'on', '-compression_level', '10',
            '-ar', '48000', '-ac', '1', '-application', 'audio',
            '-avoid_negative_ts', 'make_zero'];
        try {
            await run(['-i', input, '-map', '0:a:0', '-vn', ...opsi, ...cap, `${output}.ogg`]);
        } catch (e: any) {
            if (/Unknown encoder.*libopus|Invalid encoder/i.test(String(e?.message))) {
                throw new Error('ffmpeg di perangkat ini tidak punya encoder libopus. Jalankan: pkg install ffmpeg -y lalu coba lagi.');
            }
            // Codec sumber tidak kompatibel langsung: lewat PCM dulu
            try {
                await run(['-i', input, '-map', '0:a:0', '-vn', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '1', ...cap, `${output}.pcm`]);
                await run(['-f', 's16le', '-ar', '48000', '-ac', '1', '-i', `${output}.pcm`, ...opsi, ...cap, `${output}.ogg`]);
            } catch {
                throw e;
            }
        }
        const ogg = await readFile(`${output}.ogg`);
        // OGG yang terlalu kecil berarti suaranya tidak valid
        if (ogg.length < 200) throw new Error('Video tidak memiliki suara yang valid.');
        return ogg;
    });
}

// Video/GIF -> mp4 512x512 DENGAN suara (dikirim sebagai video). Durasi mengikuti media.
export async function toMp4WithAudio(media: Buffer): Promise<Buffer> {
    return withTempDir(async (_dir, input, output) => {
        await writeFile(input, media);
        await run([
            '-i', input,
            '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,crop=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-b:a', '96k',
            '-movflags', '+faststart',
            `${output}.mp4`
        ]);
        return readFile(`${output}.mp4`);
    });
}

// VN siap kirim: OGG/Opus 48k mono + opsi klien resmi
// (-application voip, -compression_level 10, -page_duration 20000)
export async function toVN(media: Buffer): Promise<Buffer> {
    return withTempDir(async (dir, input, output) => {
        await writeFile(input, media);
        await run(['-i', input, '-map_metadata', '-1', '-vn', '-c:a', 'libopus',
            '-b:a', '48k', '-ac', '1', '-ar', '48000', '-application', 'voip',
            '-compression_level', '10', '-page_duration', '20000', '-f', 'ogg', output]);
        return readFile(output);
    });
}

// Waveform asli (64 bar) dari audio, base64 — untuk pesan PTT
export async function audioWaveform(media: Buffer, bars = 64): Promise<string> {
    return withTempDir(async (dir, input) => {
        await writeFile(input, media);
        const raw = await new Promise<Buffer>((resolve, reject) => {
            const p = execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
                '-i', input, '-map_metadata', '-1', '-vn', '-ac', '1', '-ar', '16000',
                '-f', 's16le', '-'], { timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
            const chunks: Buffer[] = [];
            p.stdout!.on('data', (c: Buffer | string) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
            p.on('error', reject);
            p.on('close', (code, signal) => {
                if (code === 0) resolve(Buffer.concat(chunks));
                else reject(new Error(`ffmpeg waveform gagal (code ${code} ${signal ?? ''})`));
            });
        });
        const samples = Math.floor(raw.length / 2);
        if (!samples) return '';
        const block = Math.max(1, Math.floor(samples / bars));
        const amps: number[] = [];
        for (let b = 0; b < bars; b++) {
            let sum = 0, n = 0;
            for (let i = b * block; i < Math.min((b + 1) * block, samples); i++) {
                sum += Math.abs(raw.readInt16LE(i * 2)); n++;
            }
            amps.push(n ? sum / n / 32768 : 0);
        }
        const max = Math.max(...amps, 0.0001);
        const norm = amps.map(v => Math.max(1, Math.min(100, Math.floor(v / max * 100))));
        return Buffer.from(norm).toString('base64');
    });
}
