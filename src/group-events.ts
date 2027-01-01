// Event grup: welcome/goodbye (teks + gambar canvas), promote/demote,
// dan pemberitahuan perubahan deskripsi/judul grup.
// Teksnya mengikuti format bot MD klasik (@subject, @user, @desc)
import { getChat } from './db.ts';
import { logError } from './logger.ts';
import { Jimp, loadFont } from 'jimp';
import { SANS_16_WHITE, SANS_32_WHITE, SANS_64_WHITE } from '@jimp/plugin-print/fonts';

const FALLBACK_IMG = 'https://telegra.ph/file/24fa902ead26340f3df2c.png';

// ==== Kartu sambutan lokal (jimp, tanpa API) ====
// Gambar dibuat di perangkat sendiri supaya sambutan tidak lagi bergantung
// pada API canvas luar yang sering mati
let _font32: any, _font64: any, _font16: any;
async function fontsKartu() {
    if (!_font32) {
        _font32 = await loadFont(SANS_32_WHITE);
        _font64 = await loadFont(SANS_64_WHITE);
        _font16 = await loadFont(SANS_16_WHITE);
    }
    return { f32: _font32, f64: _font64, f16: _font16 };
}

// Font bitmap bawaan Jimp hanya punya glyph ASCII: emoji dan huruf unik
// (matematis, fullwidth, circled) dicetak sebagai "?". Rapikan dulu:
// bentuk kompatibel dilonggarkan ke ASCII lewat NFKD, sisanya dibuang.
function asciiAman(s: any): string {
    return String(s ?? '')
        .normalize('NFKD')
        .replace(/[^\x20-\x7E]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

async function kartuSambutan(judul: string, nama: string, gcname: string, jumlah: number, ppUrl: string, gcPpUrl: string | null): Promise<Buffer> {
    // gaya knights-canvas: kartu gelap, avatar bulat bercincin aksen,
    // judul, nama user besar, ikon grup + nama grup, jumlah anggota
    const W = 900, H = 400;
    const img = new Jimp({ width: W, height: H, color: 0x12102aff });
    // strip aksen di bawah + garis tipis di atas
    img.composite(new Jimp({ width: W, height: 10, color: 0x7c4dffff }), 0, H - 10);
    img.composite(new Jimp({ width: W, height: 4, color: 0x7c4dffff }), 0, 0);
    // avatar bulat dengan cincin aksen, gagal -> kotak aksen
    try {
        const ring = new Jimp({ width: 268, height: 268, color: 0x7c4dffff });
        ring.circle();
        img.composite(ring, 46, 66);
        const av = await Jimp.read(ppUrl);
        av.resize({ w: 240, h: 240 });
        av.circle();
        img.composite(av, 60, 80);
    } catch {
        img.composite(new Jimp({ width: 240, height: 240, color: 0x7c4dffff }), 60, 80);
    }
    const { f32, f64, f16 } = await fontsKartu();
    const judulSpasi = judul.split('').join(' ');
    const namaAman = asciiAman(nama) || 'user';
    const gcAman = asciiAman(gcname).slice(0, 20) || 'Grup';
    img.print({ font: f32, x: 360, y: 88, text: judulSpasi });
    img.print({ font: f64, x: 360, y: 138, text: `@${namaAman}`.slice(0, 16) });
    // ikon grup bulat kecil di samping nama grup, gagal -> kotak aksen
    try {
        if (gcPpUrl) {
            const ikon = await Jimp.read(gcPpUrl);
            ikon.resize({ w: 56, h: 56 });
            ikon.circle();
            img.composite(ikon, 360, 232);
        } else throw new Error('tanpa pp grup');
    } catch {
        img.composite(new Jimp({ width: 56, height: 56, color: 0x7c4dffff }), 360, 232);
    }
    img.print({ font: f32, x: 432, y: 240, text: gcAman, maxWidth: 440 });
    img.print({ font: f16, x: 360, y: 316, text: `Anggota: ${jumlah}` });
    return await img.getBuffer('image/png');
}

// Template teks, sama gayanya dengan bot MD klasik
const WELCOME = `❖━━━━━━[ Selamat Datang ]━━━━━━❖

┏––––––━━━━━━━━•
│☘︎ @subject
┣━━━━━━━━┅┅┅
│( 👋 Hallo @user)
├[ Intro ]—
│ NAMA:
│ USIA:
│ JENIS KELAMIN:
┗––––––━━┅┅┅

––––––┅┅ DESKRIPSI ┅┅––––––
@desc`;

const BYE = `❖━━━━━━[ Meninggalkan ]━━━━━━❖
𝚂𝚊𝚢𝚘𝚗𝚊𝚛𝚊𝚊 @user 👋😃`;

// Auto accept permintaan masuk grup (group.join-request):
// siapa pun yang minta izin join langsung disetujui bot.
export async function handleJoinRequest(conn: any, update: any) {
    const { id, participant, participantPn, action } = update || {};
    if (!id || !id.endsWith('@g.us')) return;
    // action 'add' = ada permintaan join baru; 'remove' = dibatalkan sendiri
    if (action !== 'add') return;
    const jid = participantPn || participant;
    if (!jid) return;
    try {
        if (typeof conn.groupRequestParticipantsUpdate !== 'function') return;
        await conn.groupRequestParticipantsUpdate(id, [jid], 'approve');
        console.log(`[auto-acc] permintaan join disetujui di ${id}: ${jid}`);
    } catch (e: any) {
        logError('autoAccJoinRequest', e);
    }
}

export async function handleParticipantsUpdate(conn: any, update: any) {    const { id, participants, action } = update;
    if (!id || !Array.isArray(participants) || !participants.length) return;
    const chat = getChat(id);
    try {
        const meta = await conn.groupMetadata(id).catch(() => null);
        const gcname = meta?.subject || 'Grup';
        const desc = meta?.desc?.toString() || '-';
        const memberCount = meta?.participants?.length || '0';

        for (const user of participants) {
            // WhatsApp baru kadang mengirim participant berupa OBJEK
            // { phoneNumber, id/lid }, bukan teks JID — ambil JID aslinya,
            // utamakan nomor HP (PN) supaya tidak terdeteksi sebagai LID
            const jidUser = typeof user === 'string'
                ? user
                : String(user?.phoneNumber || user?.jid || user?.id || user?.lid || '');
            const username = String(jidUser).split('@')[0];
            let pp = FALLBACK_IMG;
            try { pp = await conn.profilePictureUrl(jidUser, 'image').catch(() => FALLBACK_IMG) || FALLBACK_IMG; } catch { /* abaikan */ }
            // foto profil grup untuk kartu sambutan
            let gcPp: string | null = null;
            try { gcPp = await conn.profilePictureUrl(id, 'image').catch(() => null) || null; } catch { /* abaikan */ }

            if (action === 'add' && chat.welcome) {
                const text = WELCOME
                    .replace(/@subject/g, gcname)
                    .replace(/@user/g, `@${username}`)
                    .replace(/@desc/g, desc);
                // Kartu dibuat lokal (jimp); gagal -> teks template
                try {
                    const gambar = await kartuSambutan('WELCOME', username, gcname, memberCount, pp, gcPp);
                    await conn.sendMessage(id, { image: gambar, caption: text, mentions: [jidUser] });
                } catch (err) {
                    logError('welcome-img', err);
                    await conn.sendMessage(id, { text, mentions: [jidUser] });
                }
            } else if (action === 'remove' && chat.welcome) {
                const text = BYE.replace(/@user/g, `@${username}`);
                try {
                    const gambar = await kartuSambutan('GOODBYE', username, gcname, memberCount, pp, gcPp);
                    await conn.sendMessage(id, { image: gambar, caption: text, mentions: [jidUser] });
                } catch (err) {
                    logError('goodbye-img', err);
                    await conn.sendMessage(id, { text, mentions: [jidUser] });
                }
            } else if ((action === 'promote' || action === 'demote') && chat.detect) {
                const text = action === 'promote'
                    ? `@${username} Sekarang jadi admin!`
                    : `@${username} Sekarang bukan lagi admin!`;
                await conn.sendMessage(id, { text, mentions: participants.map((u: any) => typeof u === "string" ? u : String(u?.phoneNumber || u?.jid || u?.id || u?.lid || "")) });
            }
        }
    } catch (e) {
        logError('participantsUpdate', e);
    }
}

export async function handleGroupsUpdate(conn: any, updates: any[]) {
    for (const u of updates || []) {
        if (!u?.id) continue;
        const chat = getChat(u.id);
        if (!chat.detect) continue;
        let text = '';
        if (u.desc) text = `Deskripsi telah diubah menjadi \n${u.desc}`;
        else if (u.subject) text = `Judul grup telah diubah menjadi \n${u.subject}`;
        else if (u.announce === true) text = 'Group telah di tutup!\nsekarang hanya admin yang dapat mengirim pesan.';
        else if (u.announce === false) text = 'Group telah di buka!\nsekarang semua peserta dapat mengirim pesan.';
        else if (u.restrict === true) text = 'Edit Info Grup di ubah ke hanya admin!';
        else if (u.restrict === false) text = 'Edit Info Grup di ubah ke semua peserta!';
        else if (u.icon) text = 'Icon grup telah diubah!';
        if (text) {
            try { await conn.sendMessage(u.id, { text }); } catch (e) { logError('groupsUpdate', e); }
        }
    }
}
