import fs from 'fs';
import path from 'path';
import { config } from './config.ts';

const DB_PATH = path.join(process.cwd(), 'database', 'database.json');
const PLUGIN_PATH = path.join(process.cwd(), 'database', 'plugins.json');

export interface User {
    jid: string;
    name: string;
    registered: boolean;
    sn: string;
    limit: number;
    premium: boolean;
    money?: number;
    balance: number;   // uang untuk allmenu
    exp: number;
    level: number;
    role: string;
    autolevelup?: boolean; // naik level otomatis (default true)
    totalCommands?: number; // total perintah yang pernah dijalankan
    lastDaily?: string;
    banned?: boolean;   // true = dilarang memakai bot
    age?: number;       // umur saat daftar (.daftar)
    regTime?: number;   // waktu daftar (ms)
    pc?: number;        // waktu sapaan chat pribadi terakhir (ms, _firstchat)
}

export interface GroupData {
    jid: string;
    autoClose: boolean; // ikut auto close/open 22:30 & 05:00
}

export interface ChatData {
    jid: string;
    welcome: boolean;   // kirim pesan welcome/goodbye
    detect: boolean;    // beri tahu kalau deskripsi/judul grup berubah
    onlyadmin: boolean; // hanya admin yang bisa pakai bot di grup ini
    antispam: boolean;  // jeda 5 detik antar perintah
}

export interface SewaEntry {
    id: string;      // JID grup
    name: string;    // nama grup saat disewa
    expired: number; // timestamp habis sewa
}

interface Database {
    users: Record<string, User>;
    groups: Record<string, GroupData>;
    chats: Record<string, ChatData>;
    sewa: SewaEntry[];
    settings: Record<string, any>;
}

let db: Database = { users: {}, groups: {}, chats: {}, sewa: [], settings: {} };
let plugins: Record<string, string> = {}; // nama plugin -> kode

function ensureDir(p: string) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
}

function readJson<T>(p: string, fallback: T): T {
    try {
        ensureDir(p);
        if (!fs.existsSync(p)) return fallback;
        return JSON.parse(fs.readFileSync(p, 'utf-8')) as T;
    } catch {
        return fallback;
    }
}

let saveTimer: any = null;
function scheduleSave(p: string, data: any) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try {
            ensureDir(p);
            fs.writeFileSync(p, JSON.stringify(data, null, 2));
        } catch (e) {
            console.error('Gagal menyimpan database:', e);
        }
    }, 500);
}

export function loadDB() {
    db = readJson<Database>(DB_PATH, { users: {}, groups: {}, chats: {}, sewa: [], settings: {} });
    db.chats = db.chats || {};
    db.sewa = db.sewa || [];
    plugins = readJson<Record<string, string>>(PLUGIN_PATH, {});
}

export function saveDB() {
    scheduleSave(DB_PATH, db);
}

export function savePlugins() {
    scheduleSave(PLUGIN_PATH, plugins);
}

export function getUser(jid: string): User {
    if (!db.users[jid]) {
        db.users[jid] = {
            jid,
            name: '',
            registered: false,
            sn: '',
            limit: config.limitDefault,
            premium: false,
            balance: 0,
            exp: 0,
            level: 0,
            role: 'Free user'
        };
        saveDB();
    }
    if (db.users[jid].balance === undefined) db.users[jid].balance = 0;
    if (db.users[jid].exp === undefined) db.users[jid].exp = 0;
    if (db.users[jid].level === undefined) db.users[jid].level = 0;
    if (!db.users[jid].role) db.users[jid].role = 'Free user';
    if (db.users[jid].autolevelup === undefined) db.users[jid].autolevelup = true;
    if (db.users[jid].totalCommands === undefined) db.users[jid].totalCommands = 0;
    return db.users[jid];
}

// Semua pengguna yang tersimpan (untuk .listban dan sejenisnya)
export function semuaUser(): Record<string, User> {
    return db.users;
}

// ===== Pengaturan per chat (grup) =====
export function getChat(jid: string): ChatData {
    if (!db.chats[jid]) {
        db.chats[jid] = { jid, welcome: true, detect: false, onlyadmin: false, antispam: true };
        saveDB();
    }
    return db.chats[jid];
}

// ===== Sewa grup =====
export function listSewa(): SewaEntry[] {
    return db.sewa;
}

export function addSewa(entry: SewaEntry) {
    const i = db.sewa.findIndex(s => s.id === entry.id);
    if (i >= 0) db.sewa[i] = entry; else db.sewa.push(entry);
    saveDB();
}

export function removeSewa(id: string) {
    db.sewa = db.sewa.filter(s => s.id !== id);
    saveDB();
}

export function allUsers(): User[] {
    return Object.values(db.users);
}

export function countUsers(): number {
    return Object.keys(db.users).length;
}

// Reset limit semua user jam 00:00 (premium tetap unlimited)
export function resetLimits() {
    for (const u of allUsers()) {
        if (!u.premium) u.limit = config.limitDefault;
    }
    saveDB();
}

export function getGroup(jid: string): GroupData {
    if (!db.groups[jid]) {
        db.groups[jid] = { jid, autoClose: true };
        saveDB();
    }
    return db.groups[jid];
}

export function allGroups(): GroupData[] {
    return Object.values(db.groups);
}

export function getSetting(key: string, fallback: any = undefined) {
    return db.settings[key] ?? fallback;
}

export function setSetting(key: string, value: any) {
    db.settings[key] = value;
    saveDB();
}

// ===== Plugin dinamis (addplugin/sp/saveplugin) =====
export function listPlugins(): Record<string, string> {
    return plugins;
}

export function savePlugin(name: string, code: string) {
    plugins[name] = code;
    savePlugins();
}

export function deletePlugin(name: string) {
    delete plugins[name];
    savePlugins();
}

export function getPlugin(name: string) {
    return plugins[name];
}
