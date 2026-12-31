// ===== Launcher Alas Ramus-MD =====
// Tugasnya satu: menjalankan main.ts di proses terpisah dan menghidupkan
// ulang otomatis kalau botnya mati atau file main.ts berubah.
// Jalankan dengan: node --import tsx index.ts
import cluster from 'cluster';
const { setupMaster, fork } = cluster;
import { watchFile, unwatchFile } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { createInterface } from 'readline';
import cfonts from 'cfonts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { name, author } = require(join(__dirname, './package.json'));

const { say } = cfonts as any;
say('ALAS RAMUS-MD', { font: 'chrome', align: 'center', gradient: ['red', 'magenta'] });
say(`'${name}' By ${typeof author === 'string' ? author : (author as any)?.name || ''}`, { font: 'console', align: 'center', gradient: ['red', 'magenta'] });
console.log('🐾 Starting...');

// Jangan biarkan bot mati cuma karena koneksi WhatsApp putus sesaat
// ("Connection Closed"): catat dan lanjut, launcher akan tetap menjaga proses.
process.on('uncaughtException', (err) => {
    console.error('[uncaughtException]', err?.message || err);
});
process.on('unhandledRejection', (err: any) => {
    console.error('[unhandledRejection]', err?.message || err?.stack || err);
});

const FILE = 'main.ts';
let isRunning = false;
let currentWorker: any = null;

// Baris yang diketik di terminal diteruskan ke bot:
// "reset" menghidupkan ulang bot, "uptime" menampilkan umur proses
const rl = createInterface(process.stdin, process.stdout);
rl.on('line', line => {
    const t = line.trim();
    if (t && currentWorker) currentWorker.send(t);
});

function start(file: string) {
    if (isRunning) return;
    isRunning = true;

    const args = [join(__dirname, file), ...process.argv.slice(2)];
    say([process.execPath, ...args].join(' '), { font: 'console', align: 'center', gradient: ['red', 'magenta'] });

    // Node 22+ sudah bisa menjalankan file .ts langsung (type stripping
    // bawaan), jadi tsx/esbuild tidak diperlukan dan tidak kena EACCES
    // di penyimpanan HP. Node 20/21 masih memakai tsx.
    const major = Number(process.versions.node.split('.')[0]);
    const execArgv = major >= 22 ? [] : ['--import', 'tsx'];
    setupMaster({ exec: args[0], args: args.slice(1), execArgv });
    const p = fork();
    currentWorker = p;

    p.on('message', (data: any) => {
        if (data === 'reset') {
            console.log('[🔄] Reset diminta, menghidupkan ulang bot...');
            p.kill();
            isRunning = false;
            start(file);
        } else if (data === 'uptime') {
            p.send(process.uptime());
        } else if (data != null) {
            console.log('[✅ DITERIMA]', data);
        }
    });

    p.on('exit', (code: number | null, signal: string | null) => {
        isRunning = false;
        currentWorker = null;
        console.error(`[❗] Bot berhenti (code: ${code}${signal ? ', signal: ' + signal : ''})`);
        if (code !== 0) {
            console.log('[🔄] Menghidupkan ulang bot dalam 3 detik...');
            setTimeout(() => start(file), 3000);
            return;
        }
        // Keluar normal: pantau file main.ts, hidupkan lagi kalau berubah
        watchFile(args[0], () => {
            console.log('[🔄] main.ts berubah, menghidupkan ulang bot...');
            unwatchFile(args[0]);
            start(file);
        });
    });
}

process.on('SIGINT', () => {
    console.log('\n👋 Bot dimatikan.');
    try { currentWorker?.kill(); } catch { /* abaikan */ }
    process.exit(0);
});

start(FILE);
