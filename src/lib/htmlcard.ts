// htmlcard — kirim kartu HTML kaya (rich response) gaya Meta AI lewat
// botForwardedMessage/richResponseMessage. Diangkat dari lib htmlcard +
// dquote pada plugin JS game-catur rich. Kartu dirender WhatsApp versi
// terbaru; kalau klien penerima tidak mendukung, kirim gagal dan
// pemanggil harus punya jalur teks cadangan.

const DEFAULT_BOT_JID = '867051314767696@bot';
const KAPABILITAS = [34, 58, 29, 1, 67, 60, 55, 8];

const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
const randomResponseId = () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;

export function quoteOf(q: any) {
    try {
        return q && q.key && q.message ? q : null;
    } catch {
        return null;
    }
}

export function buildRichHtmlPayload(html: string, title = 'Card', opts: any = {}) {
    const q = quoteOf(opts.quoted);
    const qCtx = q && q.message ? {
        stanzaId: q.key.id,
        participant: q.key.participant || q.sender,
        remoteJid: q.chat,
        quotedMessage: q.message
    } : {};
    return {
        messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2,
            botMetadata: { capabilityMetadata: { capabilities: KAPABILITAS } }
        },
        botForwardedMessage: {
            message: {
                richResponseMessage: {
                    messageType: 1,
                    submessages: [{ messageType: 2, messageText: title }],
                    unifiedResponse: {
                        data: Buffer.from(JSON.stringify({
                            response_id: randomResponseId(),
                            sections: [{
                                view_model: {
                                    primitive: {
                                        __typename: 'GenAIaeacdsnwHtmlPrimitive',
                                        payload: html,
                                        trusted_sources: []
                                    },
                                    __typename: 'GenAISingleLayoutViewModel'
                                }
                            }]
                        })).toString('base64')
                    },
                    contextInfo: {
                        forwardingScore: 1,
                        isForwarded: true,
                        forwardedAiBotMessageInfo: { botJid: DEFAULT_BOT_JID },
                        forwardOrigin: 4,
                        ...qCtx
                    }
                }
            }
        }
    };
}

export async function sendHtmlCard(sock: any, m: any, html: string, title: string, emoji = '✨', opts: any = {}) {
    try {
        await sock.relayMessage(m.chat, buildRichHtmlPayload(html, title, opts), {});
        try { await sock.sendMessage(m.chat, { react: { text: emoji, key: m.key } }, {}); } catch { /* reaksi gagal tak masalah */ }
        return true;
    } catch (err: any) {
        console.error(`[HTMLCARD:${title}] gagal kirim:`, err?.message || err);
        await sock.sendMessage(m.chat, { text: '❌ Kartu gagal dikirim. Fitur ini butuh WhatsApp versi terbaru.' }, { quoted: m.msg });
        return false;
    }
}
