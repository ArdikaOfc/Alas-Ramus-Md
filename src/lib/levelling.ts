// ============================================================
//  LEVELLING — sistem level & role ala Nurutomo
//  exp per perintah, naik level otomatis, rantai role berdasar level.
//  Newbie ㋡ (level 0-2) s/d 𖤐 G O D 𖤐 (level 1000 ke atas).
// ============================================================

export const MULTIPLIER = 100;

// Batas level minimum tiap role (naik berurutan)
export const ROLES: [string, number][] = [
    ['Newbie ㋡', 0],
    ['Beginner ⚊', 2],
    ['Adventurer ⚌', 4],
    ['Fighter ☰', 6],
    ['Brigand ≣', 8],
    ['Swordsman ﹀', 10],
    ['2nd Lt. Grade ♢', 12],
    ['1st Lt. Grade ♢♢', 14],
    ['Major ✷', 16],
    ['Colonel ✷✷', 18],
    ['Brigadier ✰✩', 20],
    ['Brigadier ⭐⭐⭐', 22],
    ['Brigadier ✰✩✯✬✪', 24],
    ['Hero 𒀭', 26],
    ['Paladin 𖤍', 30],
    ['Legend ⚡', 35],
    ['Demigod 𒐍', 50],
    ['𖤐 G O D 𖤐', 1000]
];

export function roleFromLevel(level: number): string {
    let role = ROLES[0][0];
    for (const [name, min] of ROLES) {
        if (level >= min) role = name;
        else break;
    }
    return role;
}

// Kebutuhan exp untuk naik dari `level` ke level+1
export function xpRange(level: number, multiplier = MULTIPLIER) {
    const min = level === 0 ? 0 : Math.round(Math.pow(level, 2) * multiplier);
    const xp = Math.round((Math.pow(level, 2) + 1) * multiplier);
    const max = Math.round((Math.pow(level + 1, 2) + 1) * multiplier);
    const progress = max > min ? Math.min(1, Math.max(0, (xp - min) / (max - min))) : 0;
    return { min, xp, max, progress };
}

export function canLevelUp(level: number, exp: number, multiplier = MULTIPLIER): boolean {
    return level < 1000 && exp >= xpRange(level, multiplier).max;
}

// Naikkan level sebanyak yang bisa, kembalikan jumlah kenaikan
export function levelUp(level: number, exp: number, multiplier = MULTIPLIER): { level: number; gained: number } {
    let l = level;
    let gained = 0;
    while (l < 1000 && canLevelUp(l, exp, multiplier)) {
        l += 1;
        gained += 1;
    }
    return { level: l, gained };
}

// Bar progres level (10 kotak)
export function progressBar(progress: number): string {
    const total = 10;
    const filled = Math.round(progress * total);
    return '■'.repeat(filled) + '□'.repeat(total - filled);
}
