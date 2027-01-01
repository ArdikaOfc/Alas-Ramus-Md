// Peta id pesan stiker audio -> berkas audionya.
// Potongan pesan yang di-reply (contextInfo) sering tidak membawa audio
// stiker secara utuh, sehingga .wm tidak bisa mengambil suaranya. Solusi:
// setiap kali bot mengirim stiker audio, audionya disimpan ke tmp, lalu
// .wm cukup mencari id pesan yang di-reply di peta ini.
import { mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync, existsSync } from 'fs';
import path from 'path';

const folder = () => path.join(process.cwd(), 'tmp', 'sound-sticker');
const MAKS = 100; // simpan maksimal 100 audio terakhir

// Simpan audio sebuah stiker audio yang baru dikirim bot
export function simpanAudioStiker(idPesan: string, audio: Buffer): void {
    try {
        if (!idPesan || !audio || audio.length < 100) return;
        mkdirSync(folder(), { recursive: true });
        // Jaga jumlah berkas: hapus yang paling lama kalau kelebihan
        const ada = readdirSync(folder()).filter(f => f.endsWith('.ogg'));
        if (ada.length >= MAKS) {
            const terlama = ada.sort()[0];
            try { unlinkSync(path.join(folder(), terlama)); } catch { /* abaikan */ }
        }
        writeFileSync(path.join(folder(), `${idPesan}.ogg`), audio);
    } catch { /* penyimpanan gagal: wm tetap bisa lewat jalur lain */ }
}

// Ambil audio stiker audio berdasarkan id pesan yang di-reply
export function ambilAudioStiker(idPesan: string): Buffer | null {
    try {
        if (!idPesan) return null;
        const berkas = path.join(folder(), `${idPesan}.ogg`);
        if (!existsSync(berkas)) return null;
        const audio = readFileSync(berkas);
        return audio.length > 100 ? audio : null;
    } catch {
        return null;
    }
}
