// lib/simple.ts â€” lapisan kompatibilitas gaya bot MD klasik.
// makeWASocket diambil langsung dari baileys; protoType dan serialize
// tidak perlu memodifikasi prototipe karena serialisasi pesan sudah
// ditangani buildMessage() di src/handler.ts
import { makeWASocket as _makeWASocket } from '@itsliaaa/baileys';

export const makeWASocket = _makeWASocket;

export function protoType() {
    // tidak ada yang perlu di-patch
}

export function serialize() {
    // serialisasi pesan ditangani buildMessage() di src/handler.ts
}
