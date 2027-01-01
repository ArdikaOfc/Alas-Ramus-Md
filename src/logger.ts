// Logger berwarna untuk Termux (gaya lib/print.ts: chalk + awesome-phonenumber)
import chalk from 'chalk';
const c = (code: string, s: string) => `[${code}m${s}[0m`;

export const yellow = (s: string) => c('33', s);
export const red = (s: string) => c('31', s);
export const white = (s: string) => c('37', s);
export const green = (s: string) => c('32', s);
export const cyan = (s: string) => c('36', s);
export const magenta = (s: string) => c('35', s);

export function logCommand(name: string, text: string) {
    console.log(yellow(`[CMD] ${name}: ${text}`));
}
export function logNoPrefix(name: string, text: string) {
    console.log(white(`[MSG] ${name}: ${text}`));
}

// ---- Log pesan gaya lib/print.ts (Haruka): kotak, chat panjang tetap terbaca ----

/** 628xx -> +62 8xx-xxxx-xxxx (format internasional, sama seperti print.ts) */
function formatNumber(jid: string): string {
    let d = String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    if (d.startsWith('62')) d = d.slice(2);
    if (d.length < 8) return '+' + d;
    const a = d.slice(0, 3), b = d.slice(3, 7), r = d.slice(7);
    return `+62 ${a}-${b}${r ? '-' + r : ''}`;
}

function messageTypeLabel(m: any): string {
    let t = String(m.mtype || m.type || '');
    if (!t) return '';
    t = t.replace(/message$/i, '');
    if (/^audio$/i.test(t)) t = m.msg?.ptt ? 'PTT' : 'audio';
    return t.replace(/^./, (v: string) => v.toUpperCase());
}

function fileSizeLabel(m: any): { raw: number, size: number, unit: string } {
    const filesize: number = (m.msg
        ? m.msg.vcard
            ? m.msg.vcard.length
            : m.msg.fileLength
                ? m.msg.fileLength.low || m.msg.fileLength
                : m.msg.axolotlSenderKeyDistributionMessage
                    ? m.msg.axolotlSenderKeyDistributionMessage.length
                    : m.text ? m.text.length : 0
        : m.text ? m.text.length : 0) || 0;
    const unit = ['', ...'KMGTP'][Math.floor(Math.log(filesize) / Math.log(1000))] || '';
    const size = filesize === 0 ? 0 : Number((filesize / 1009 ** Math.floor(Math.log(filesize) / Math.log(1000))).toFixed(1));
    return { raw: filesize, size, unit };
}

/** Format markdown chat jadi warna terminal (bold/italic/strike/monospace) */
function mdFormatText(text: string): string {
    const mdRegex = /(?<=(?:^|[\s\n])\S?)(?:([*_~])(.+?)\1|```((?:.||[\n\r])+?)```)(?=\S?(?:[\s\n]|$))/g;
    const mdFormat = (depth = 4) => (_: any, type: string, t: string, monospace: string) => {
        t = t || monospace;
        const types: Record<string, keyof typeof chalk> = { _: 'italic', '*': 'bold', '~': 'strikethrough' };
        return !types[type] || depth < 1 ? t : (chalk[types[type]] as any)(String(t).replace(mdRegex, mdFormat(depth - 1)));
    };
    return text.replace(/\u200e+/g, '').replace(mdRegex, mdFormat(4));
}

/** Log satu pesan masuk, format kotak ala lib/print.ts Haruka:
 *  ▣ nomor ~nama bot / │⏰ │📑 │📊 │📤 │📃 │📥 / 💬 isi / ▣──────··· */
export function logChat(m: any, conn: any, user: any, isCommand: boolean, chatName?: string) {
    try {
        const me = formatNumber(conn?.user?.id || '') + ' ~' + (conn?.user?.name || 'Bot');
        const stamp = m.messageTimestamp
            ? new Date(1000 * (m.messageTimestamp.low || m.messageTimestamp))
            : new Date();
        const type = m.messageStubType ? String(m.messageStubType) : messageTypeLabel(m);
        const { raw, size, unit } = fileSizeLabel(m);
        const sender = formatNumber(m.sender || '') + (m.pushName ? ' ~' + m.pushName : '');
        const expLine = (m.exp ?? '?') + '|' + (user?.exp ?? 0) + '|' + (user?.limit ?? '∞');
        const chat = String(m.chat || '');
        const chatLabel = chat + (chatName ? ' ~' + chatName : '');

        console.log(`
\n▣ ${chalk.redBright(me)}\n│⏰ ${chalk.black(chalk.bgYellow(stamp.toTimeString()))}\n│📑 ${chalk.black(chalk.bgGreen(type))}\n│📊 ${chalk.magenta(`${raw} [${size} ${unit}B]`)}
│📤 ${chalk.green(sender)}\n│📃 ${chalk.yellow(expLine)}\n│📥 ${chalk.green(chatLabel)}
▣──────···
`.trim());

        // Isi pesan, markdown-nya diwarnai
        if (typeof m.text === 'string' && m.text) {
            const log = mdFormatText(m.text);
            console.log(m.error != null ? chalk.red(log) : isCommand ? chalk.yellow(log) : log);
        }
        // Info khusus jenis pesan
        if (/document/i.test(m.mtype)) console.log(`🗂️ ${m.msg.fileName || m.msg.displayName || 'Document'}`);
        else if (/contact/i.test(m.mtype)) console.log(`👨 ${m.msg.displayName || ''}`);
        else if (/audio/i.test(m.mtype)) {
            const duration = m.msg.seconds || 0;
            const mm = Math.floor(duration / 60).toString().padStart(2, '0');
            const ss = (duration % 60).toString().padStart(2, '0');
            console.log(`${m.msg.ptt ? '🎤 (PTT ' : '🎵 ('}AUDIO) ${mm}:${ss}`);
        }
        console.log();
    } catch {
        // log tidak boleh bikin bot gagal memproses pesan
    }
}
export function logError(where: string, err: any) {
    console.log(red(`[ERROR] ${where}: ${err?.message || err}`));
}
export function logInfo(s: string) {
    console.log(cyan(`[INFO] ${s}`));
}
export function logSuccess(s: string) {
    console.log(green(`[OK] ${s}`));
}
