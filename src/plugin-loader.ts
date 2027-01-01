import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { listPlugins } from './db.ts';
import { logError } from './logger.ts';
import type { BotHandler } from './send.ts';

export function pluginDir(): string {
    return path.join(process.cwd(), 'src', 'plugins');
}

export function dynFile(name: string): string {
    return path.join(pluginDir(), `${name}.ts`);
}

// Plugin bawaan yang di-import langsung: jangan sampai ketimpa/dihapus
// lewat addplugin/delplugin, bot bisa mati
export const PROTECTED = new Set([
    'menu', 'system', 'plugin-manager', 'ssweb', 'sticker', 'downloader',
    'group', 'ai', 'game', 'rpg', 'owner', 'exec', 'sewa', 'group-setting'
]);

// Kode plugin dari addplugin disiapkan supaya gaya lama (require/module.exports)
// tetap jalan di file .ts, sementara gaya TypeScript (import/export) langsung jalan.
export function preparePluginCode(code: string): string {
    let c = String(code);
    // Gaya JS lama: module.exports = handler -> export default handler
    c = c.replace(/module\.exports\s*=\s*/g, 'export default ');
    // Shim require supaya plugin gaya lama (const axios = require('axios')) tetap jalan
    const shim = "import { createRequire as __cr } from 'module';\nconst require = __cr(import.meta.url);\n";
    return shim + c;
}

let extraHandlers: BotHandler[] | null = null;

// Panggil ini setelah menambah/menghapus plugin supaya dimuat ulang tanpa restart
export function reloadHandlers(): void {
    extraHandlers = null;
}

// Rapikan sisa plugin lama: file _dyn_<nama>.ts diganti <nama>.ts, dan plugin
// yang masih tersimpan di database dipindah ke file, sekali saja
let migrated = false;
function migrateOldPlugins(): void {
    if (migrated) return;
    migrated = true;
    try {
        const dir = pluginDir();
        // 1. Ganti nama file _dyn_*.ts jadi <nama>.ts
        for (const f of fs.readdirSync(dir)) {
            if (f.startsWith('_dyn_') && f.endsWith('.ts')) {
                const target = path.join(dir, f.slice('_dyn_'.length));
                if (!fs.existsSync(target)) fs.renameSync(path.join(dir, f), target);
                else fs.unlinkSync(path.join(dir, f));
            }
        }
        // 2. Plugin lama di database -> file
        for (const [name, code] of Object.entries(listPlugins())) {
            const clean = name.replace(/[^a-z0-9_-]/gi, '_');
            const f = dynFile(clean);
            if (!PROTECTED.has(clean) && !fs.existsSync(f)) fs.writeFileSync(f, preparePluginCode(code));
        }
    } catch { /* abaikan */ }
}

// Muat semua plugin file .ts di src/plugins/ (plugin tambahan dari addplugin
// dan file yang dibuat manual)
export async function loadExtraHandlers(): Promise<BotHandler[]> {
    if (extraHandlers) return extraHandlers;
    migrateOldPlugins();
    const dir = pluginDir();
    let files: string[] = [];
    try {
        files = fs.readdirSync(dir).filter(f => f.endsWith('.ts')).sort();
    } catch {
        return [];
    }
    const out: BotHandler[] = [];
    for (const f of files) {
        // Plugin bawaan sudah di-import statis di handler.ts,
        // jangan dimuat lagi di sini kalau tidak semua perintah tampil dobel
        const stem = f.replace(/\.ts$/, '');
        if (PROTECTED.has(stem)) continue;
        try {
            const full = path.join(dir, f);
            const mtime = fs.statSync(full).mtimeMs;
            const mod: any = await import(pathToFileURL(full).href + `?v=${mtime}`);
            const h = mod.default || mod;
            if (h && h.run) {
                (h as any).__file = f;
                out.push(h as BotHandler);
            }
        } catch (e) {
            logError(`loadPlugin ${f}`, e);
        }
    }
    extraHandlers = out;
    return out;
}

// ===== global.plugins (gaya bot MD klasik) =====
// Masukkan satu file plugin ke global.plugins, dipakai setelah addplugin
// atau saat file berubah (watch), tanpa perlu restart bot
export async function loadPluginGlobal(name: string): Promise<boolean> {
    const full = dynFile(name);
    try {
        const mod = await import(pathToFileURL(full).href + '?v=' + Date.now());
        const g: any = (globalThis as any).plugins = (globalThis as any).plugins || {};
        g[`${name}.ts`] = mod.default || mod;
        return true;
    } catch (e) {
        logError(`load plugin ${name}`, e);
        return false;
    }
}

export function removePluginGlobal(name: string) {
    const g: any = (globalThis as any).plugins;
    if (g) delete g[`${name}.ts`];
}
