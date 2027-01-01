// Patch proto @itsliaaa/baileys agar stiker bisa membawa audio.
//
// Proto fork ini TIDAK punya field audioMessage di StickerMessage dan
// tidak punya audioStickerMessage di Message, jadi audio yang ditempelkan
// ke stickerMessage dibuang diam-diam saat encode, dan stiker sampai
// tanpa suara ("tidak bisa memutar suara stiker").
//
// Solusinya (sama seperti bot lain yang terbukti jalan): bungkus encoder
// protobufjs supaya menulis kedua field itu manual:
//   - StickerMessage.encode  -> audioMessage di field 26 (tag 210)
//   - Message.encode         -> audioStickerMessage di field 134 (tag 1074),
//                               dibungkus FutureProofMessage
// plus fromObject-nya supaya stiker bersuara yang diterima bisa dibaca ulang.
// Patch hanya aktif kalau field-nya memang belum ada di proto.

const FLAG = '__audioStickerPatched';

function patchProtoInstance(p: any): boolean {
    const M = p?.Message;
    if (!M || M[FLAG]) return false;

    if (M.StickerMessage) {
        const prevStickerEncode = M.StickerMessage.encode;
        M.StickerMessage.encode = function (message: any, writer: any) {
            const audio = message?.audioMessage;
            if (audio && Object.prototype.hasOwnProperty.call(message, 'audioMessage')) {
                delete message.audioMessage;
            }
            const w = prevStickerEncode.call(this, message, writer);
            if (audio && M.AudioMessage) {
                message.audioMessage = audio;
                M.AudioMessage.encode(audio, w.uint32(210).fork()).ldelim();
            }
            return w;
        };

        if (typeof M.StickerMessage.fromObject === 'function') {
            const prevStickerFromObj = M.StickerMessage.fromObject;
            M.StickerMessage.fromObject = function (object: any) {
                const msg = prevStickerFromObj.call(this, object);
                if (object?.audioMessage) {
                    msg.audioMessage = M.AudioMessage?.fromObject
                        ? M.AudioMessage.fromObject(object.audioMessage)
                        : object.audioMessage;
                }
                return msg;
            };
        }
    }

    const prevMsgEncode = M.encode;
    M.encode = function (message: any, writer: any) {
        const asm = message?.audioStickerMessage;
        if (asm) {
            // hindari ditulis dua kali (field 134 dan salinan langsungnya)
            if (Object.prototype.hasOwnProperty.call(message, 'stickerMessage')) {
                delete message.stickerMessage;
            }
            if (Object.prototype.hasOwnProperty.call(message, 'audioStickerMessage')) {
                delete message.audioStickerMessage;
            }
        }
        const w = prevMsgEncode.call(this, message, writer);
        if (asm && M.FutureProofMessage) {
            message.audioStickerMessage = asm;
            M.FutureProofMessage.encode(asm, w.uint32(1074).fork()).ldelim();
        }
        return w;
    };

    if (typeof M.fromObject === 'function') {
        const prevMsgFromObj = M.fromObject;
        M.fromObject = function (object: any) {
            const msg = prevMsgFromObj.call(this, object);
            if (object?.audioStickerMessage) {
                const inner = object.audioStickerMessage.message || object.audioStickerMessage;
                if (inner?.stickerMessage && object.audioStickerMessage.message?.stickerMessage?.audioMessage) {
                    inner.stickerMessage.audioMessage =
                        object.audioStickerMessage.message.stickerMessage.audioMessage;
                }
                msg.audioStickerMessage = { message: inner };
                delete msg.stickerMessage;
                if (inner) Object.setPrototypeOf(msg, inner);
            }
            return msg;
        };
    }

    M[FLAG] = true;
    return true;
}

/** Pastikan proto siap kirim & terima stiker bersuara. Idempoten.
 * Proto @whiskeysockets/baileys juga dipatch (field-nya juga tidak ada di sana,
 * bot lain menambalnya dengan cara yang sama). */
export async function ensureStickerAudioProto(): Promise<void> {
    const baileys: any = await import('@itsliaaa/baileys');
    patchProtoInstance(baileys.proto);
    if (baileys.default?.proto) patchProtoInstance(baileys.default.proto);
    try {
        const ws: any = await import('@whiskeysockets/baileys');
        patchProtoInstance(ws.proto);
        if (ws.default?.proto) patchProtoInstance(ws.default.proto);
    } catch { /* @whiskeysockets/baileys belum terpasang: jalankan npm install */ }
}

/** Waveform 64 byte untuk VN (pola pseudo dari isi audio). */
export function generateWaveform(seed: Buffer, length = 64): Buffer {
    const wf = Buffer.alloc(length);
    for (let i = 0; i < length; i++) {
        const b = seed && seed.length ? seed[(i * 19 + 7) % seed.length] : i * 11;
        wf[i] = 18 + (b % 76);
    }
    return wf;
}
