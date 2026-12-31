<div align="center">

<img src="https://github.com/ArdikaOfc.png" width="120" height="120" style="border-radius: 50%;" alt="ArdikaOfc Profile">

# 🤖 Alas Ramus-MD v1.0.0

**Bot WhatsApp Multi-Device berbasis TypeScript yang tangguh, kaya fitur, dan mudah digunakan.**

Dibuat dengan ❤️ oleh **[ArdikaOfc](https://github.com/ArdikaOfc)**

[![Node.js](https://img.shields.io/badge/Node.js-v20.6%2B-green?logo=node.js)](https://nodejs.org/)
[![Baileys](https://img.shields.io/badge/Library-@itsliaaa/baileys-blue)](https://github.com/itsliaaa/baileys)
[![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

---

## 📌 Tentang Bot

**Alas Ramus-MD** adalah skrip bot WhatsApp berbasis *Multi-Device* (MD) yang ditulis penuh dalam **TypeScript (ESM)** di atas fork [`@itsliaaa/baileys`](https://github.com/itsliaaa/baileys). Dirancang untuk mengelola grup, mengunduh media, hiburan, game RPG, hingga kebutuhan owner seperti broadcast dan sewa bot.

**Identitas bawaan bot:**

| Pengaturan | Nilai |
|---|---|
| Kode Pairing | `BOTRAMUS` |
| Prefix | `.`, `#`, `!`, `?`, `/` |
| Nomor Owner | `6283115862272` |
| Packname Stiker | `ᴹᴿ᭄༺RamusBotོ - MDོ ×፝֟͜×༻` |
| Author Stiker | `© ᴿꜰ᭄༺ArdikaOfcོ ×፝֟͜×༻` |

---

## 🔗 Komunitas & Kontak Resmi

* **Website Official**: [ardikastore.ct.ws](https://ardikastore.ct.ws/)
* **WhatsApp Owner**: [Contact Owner (+62 831-1586-2272)](https://wa.me/6283115862272)
* **Grup WhatsApp**: [Gabung Grup WhatsApp](https://chat.whatsapp.com/G4ubHrvmb8b3FCSbnCYVlp)
* **Saluran WhatsApp**: [Ikuti Saluran Official](https://whatsapp.com/channel/0029VaF9C4zId7nOTFF8ZK0v)

---

## ✨ Fitur Utama

* 📥 **Downloader**: TikTok (video/audio), YouTube (MP3/MP4), Instagram, Facebook, Twitter/X, MediaFire, GitHub. Setiap fitur punya filenya sendiri (`downloader-tiktok.ts`, `downloader-ytmp3.ts`, dst.) plus **auto download**: kirim link langsung tanpa perintah, bot otomatis mengunduhnya.
* 🎨 **Stiker**: Stiker gambar, stiker animasi video, dan **stiker audio bersuara** (`.sa`, maksimal 25 detik, watermark custom `Pack|Author`).
* 👥 **Group Management**: Kick, add, promote, demote, welcome, detect, open/close grup, hidetag, auto-approve permintaan join.
* 🤖 **AI Support**: Chat AI dengan limit harian.
* 🎮 **Fun & Games**: Suit, dadu, tebak angka, RPG (balance, daily, profile, level & exp).
* 🛠️ **Tools & Utility**: SSWeb, infobot, cek limit, uptime, `.totalfitur` (hitung semua perintah), `.delete` (hapus pesan), plugin manager (pasang/hapus plugin dari file).
* 📋 **Menu Interaktif**: Menu dengan tombol & list bawaan fork, menu per kategori (`.menumain`, `.menugrup`, `.menutools`, `.menudownload`, `.menuai`, `.menustiker`, `.menugame`, `.menurpg`, `.menuowner`), allmenu dengan video, plus voice note di setiap menu.
* 🔐 **Owner**: Add/del premium, set/reset limit, broadcast, auto close grup, auto follow saluran & auto join grup, sewa bot.

---

## ⚡ Persyaratan Sistem

Sebelum menjalankan bot ini, pastikan Anda telah menginstal:

* [Node.js](https://nodejs.org/) (**versi 20.6 atau lebih baru**, wajib untuk menjalankan TypeScript)
* [Git](https://git-scm.com/)
* [FFmpeg](https://ffmpeg.org/) (wajib: konversi stiker, stiker audio bersuara, dan voice note menu)

---

## 🚀 Cara Instalasi

### 1. Clone Repositori
```bash
git clone https://github.com/ArdikaOfc/Alas-Ramus-MD.git
cd Alas-Ramus-MD
```

### 2. Instal Dependensi
```bash
npm install --no-bin-links
```

### 3. Konfigurasi
Buka file **`src/config.ts`** dan sesuaikan data berikut:
* **Nomor Owner**: `ownerNumber` (awali kode negara, tanpa `+`)
* **Nama Bot**: `botName`
* **Prefix**: `prefixes` (bisa lebih dari satu)
* **Kode Pairing**: `pairingCode` (8 karakter alfanumerik)
* **Packname & Author Stiker**: `packname` dan `author`

### 4. Isi Media Menu (opsional)
Ganti file contoh dengan milikmu sendiri:
* `media/allmenu.mp4` — video untuk `.allmenu`
* `media/img/menu.jpg` — gambar bersama semua menu kategori
* `media/vn.mp3` — voice note yang dikirim setelah menu (otomatis dikonversi jadi VN)

### 5. Jalankan Bot
```bash
npm start
```
> Masukkan **Pairing Code** `BOTRAMUS` yang muncul di terminal untuk menghubungkan WhatsApp (mode QR bisa diaktifkan lewat `pairingCodeEnabled: false`).

---

## 📱 Panduan Instalasi di Termux (Android)

Jika ingin menjalankan bot langsung dari HP Android menggunakan Termux:

```bash
pkg update && pkg upgrade -y
pkg install git nodejs-lts ffmpeg -y
git clone https://github.com/ArdikaOfc/Alas-Ramus-MD.git
cd Alas-Ramus-MD
npm install --no-bin-links
npm start
```

### Jalankan Bot Menggunakan Yarn
```bash
pkg install yarn
yarn config set bin-links false
yarn install
yarn start
```

> Pastikan `ffmpeg` terpasang, tanpa itu stiker audio bersuara dan voice note menu tidak bisa dibuat.

---

## 📂 Struktur Folder

```
Alas-Ramus-MD
├── index.ts              # Titik masuk bot
├── main.ts               # Koneksi, auto follow/join, watcher plugin
├── server.ts             # Server express kecil (opsional)
├── package.json
├── media/
│   ├── allmenu.mp4       # Video .allmenu
│   ├── menu.mp4         # Video .menu
│   ├── vn.mp3            # Voice note menu
│   └── img/
│       └── menu.jpg      # Gambar bersama menu kategori
├── src/
│   ├── config.ts         # Semua pengaturan bot
│   ├── handler.ts        # Pemroses pesan & dispatch perintah
│   ├── menu.ts           # Pembuat teks menu & pengirim menu
│   ├── send.ts           # Helper kirim media
│   ├── db.ts             # Database user (database.json)
│   ├── logger.ts         # Log terminal gaya print.ts
│   ├── plugin-loader.ts  # Pemuat plugin dinamis
│   ├── lib/              # ffmpeg, exif, proto stiker audio, levelling
│   └── plugins/          # Semua perintah bot (satu file satu fitur)
│       ├── menu.ts           # .menu (tombol + list)
│       ├── allmenu.ts        # .allmenu (video)
│       ├── menumain.ts ... menugame.ts   # 9 menu kategori
│       ├── downloader-tiktok.ts, downloader-ytmp3.ts, ...   # downloader per fitur
│       ├── _autodownload.ts  # auto download link tanpa perintah
│       ├── delete.ts         # .delete hapus pesan
│       ├── totalfitur.ts     # .totalfitur hitung semua perintah
│       ├── sticker-video.ts  # .sa stiker audio & animasi
│       ├── group.ts          # kick, add, promote, welcome, dll.
│       ├── upswgc.ts         # upload status grup
│       └── ...
├── database/
│   └── database.json     # Data user, premium, sewa
└── session/              # Sesi WhatsApp (jangan dibagikan!)
```

---

## 🤝 Kontribusi

Saran, perbaikan *bug*, dan ide fitur baru sangat dialu-alukan!
1. *Fork* repositori ini
2. Buat *branch* fitur baru (`git checkout -b fitur-baru`)
3. *Commit* perubahan Anda (`git commit -m 'Menambahkan fitur X'`)
4. *Push* ke *branch* (`git push origin fitur-baru`)
5. Buat **Pull Request**

---

## 👨‍💻 Pembuat & Hak Cipta

* **Developer**: [ArdikaOfc](https://github.com/ArdikaOfc)
* **Proyek**: Alas Ramus-MD

---

## 📜 Lisensi

Proyek ini dilindungi di bawah lisensi **MIT**. Lihat file `LICENSE` untuk informasi lebih lanjut.
