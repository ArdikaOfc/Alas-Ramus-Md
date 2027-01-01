// Peta pesan masuk berdasarkan id pesan: pesan yang di-quote sering hanya
// berupa stub dari contextInfo (tanpa media utuh, fromMe dipatok false),
// sehingga unduhan media atas pesan quoted sering gagal. Dengan peta ini,
// pesan quoted bisa di-resolve ke pesan utuh yang benar-benar diterima bot.

interface EntriPesan { raw: any; waktu: number }

const peta = (globalThis as any).petaPesanMasuk || new Map<string, EntriPesan>();
(globalThis as any).petaPesanMasuk = peta;

const TTL = 30 * 60_000; // 30 menit

export function simpanPesanMap(msg: any): void {
    try {
        const id = msg?.key?.id;
        if (!id || !msg?.message) return;
        peta.set(id, { raw: msg, waktu: Date.now() });
        // buang entri lebih tua dari TTL biar peta tidak menumpuk
        if (peta.size > 4000) {
            for (const [k, v] of peta) {
                if (Date.now() - v.waktu > TTL) peta.delete(k);
            }
        }
    } catch { /* abaikan */ }
}

// Handler untuk conn.ev 'messages.upsert' — daftar sekali per socket
export const handlerPesanMap = ({ messages }: any): void => {
    for (const x of messages || []) simpanPesanMap(x);
};

// Ambil pesan utuh berdasarkan id (stub quoted -> pesan penuh)
export function ambilPesanMap(id: string): any | null {
    try {
        if (!id) return null;
        const entri = peta.get(id);
        if (!entri) return null;
        if (Date.now() - entri.waktu > TTL) {
            peta.delete(id);
            return null;
        }
        return entri.raw;
    } catch {
        return null;
    }
}

// Stub quoted (dari contextInfo) -> pesan utuh dari peta, kalau ada
export function pesanPenuh(stub: any): any {
    try {
        if (!stub?.key?.id) return stub || null;
        const penuh = ambilPesanMap(stub.key.id);
        if (penuh?.message) return { ...stub, key: penuh.key, message: penuh.message };
    } catch { /* pakai stub */ }
    return stub || null;
}

// m.quoted.raw diperbarui ke pesan utuh (kalau ada di peta)
export function rawQuotedPenuh(m: any): any {
    return m?.quoted ? pesanPenuh(m.quoted.raw) : null;
}
