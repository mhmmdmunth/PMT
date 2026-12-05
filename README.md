# Shipyard Repair List & Cost Estimator

Aplikasi manajemen proyek reparasi kapal di galangan (Shipyard Docking & Repair Management) berbasis web React + TypeScript, SQLite lokal (`sql.js`), sinkronisasi Cloud Firestore, dan integrasi **Google Sheets Two-Way Live Edit** serta **Google Drive Cloud Backup**.

---

## Fitur Utama

- **Repair List & Kalkulator Tonase Baja (BKI / IACS)**: Hirarki Area, Sub-System, & Komponen dengan perhitungan otomatis tonase pelat, pipa, round bar, flat bar, dan siku, serta navigasi keyboard bergaya spreadsheet.
- **Google Sheets Live Sync (Edit Langsung di Spreadsheet)**:
  - Buat Google Spreadsheet baru langsung dari proyek aktif (lengkap dengan formula tonase, kalkulasi RAB, tab *Ringkasan & Info Kapal*, dan tab *Opname & Progres*).
  - Tautkan spreadsheet yang sudah ada dari Google Drive atau melalui URL/ID, pilih tab sheet secara dinamis, pratinjau isi online, dan sinkronkan dua arah (**Pull** hasil edit dari Google Sheets ke aplikasi atau **Push** perubahan dari aplikasi ke Google Sheets) dengan dialog konfirmasi.
- **Google Drive Cloud Storage & Backup**: Jelajah folder khusus kapal, cadangkan snapshot proyek (`.json`), unggah dokumen teknis/foto survei, dan pulihkan data proyek.
- **Modul RAB (3 Rincian Biaya)**: RAB Repair List, RAB Opname & Subcont, dan RAB Satisfaction Note (termasuk pengaturan Overhead & PPN).
- **Survey Kerusakan, S-Curve Plan vs Progress, Opname, & Work Done Report**: Dukungan ekspor dokumen PDF, Excel (`.xlsx`), CSV, dan Word (`.doc`).
- **Offline-First SQLite + Real-Time Cloud Firestore**: Penyimpanan lokal instan menggunakan WebAssembly `sql.js` yang disinkronkan secara otomatis ke Cloud Firestore.

---

## Teknologi

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts, `@tanstack/react-virtual`, `@dnd-kit`
- **Database Lokal & Ekspor**: `sql.js` (SQLite WASM), `exceljs`, `jspdf`, `jspdf-autotable`
- **Cloud & Workspace**: Firebase Authentication (Google Provider), Cloud Firestore, Google Sheets API v4, Google Drive API v3
- **Server & Deployment**: Express + `tsx` (`server.ts`), siap untuk Node.js maupun Vercel (`vercel.json`)

---

## Panduan Setup Open Source (Google Cloud, Google Sheets & Firebase)

Agar fork atau instalasi mandiri terhubung dengan Google Cloud Project Anda sendiri, ikuti langkah berikut:

### 1. Siapkan Project di Google Cloud Console & Firebase
1. Buat project baru di [Google Cloud Console](https://console.cloud.google.com/) dan aktifkan di [Firebase Console](https://console.firebase.google.com/).
2. Aktifkan API berikut pada Google Cloud Console (**APIs & Services -> Library**):
   - **Google Sheets API** (`sheets.googleapis.com`)
   - **Google Drive API** (`drive.googleapis.com`)
   - **Cloud Firestore API** (`firestore.googleapis.com`)
3. Konfigurasikan **OAuth Consent Screen** (External/Internal) dan tambahkan scope yang dibutuhkan:
   - `https://www.googleapis.com/auth/spreadsheets`
   - `https://www.googleapis.com/auth/drive`
4. Pada **Firebase Console -> Authentication -> Sign-in method**, aktifkan provider **Google**.
5. Pada **Authentication -> Settings -> Authorized domains**, tambahkan domain aplikasi Anda (misalnya `localhost` dan domain Vercel Anda).
6. Pada **Firestore Database**, buat database dan sesuaikan aturan keamanan di `firestore.rules`.

### 2. Konfigurasi Variabel Lingkungan (`.env`)
Salin `.env.example` menjadi `.env` dan isi dengan konfigurasi Web App Firebase Anda (dapat dilihat di **Firebase Console -> Project Settings -> Your apps**):

```bash
cp .env.example .env
```

```env
VITE_FIREBASE_API_KEY="AIza..."
VITE_FIREBASE_AUTH_DOMAIN="your-project.firebaseapp.com"
VITE_FIREBASE_PROJECT_ID="your-project-id"
VITE_FIREBASE_STORAGE_BUCKET="your-project.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="1234567890"
VITE_FIREBASE_APP_ID="1:1234567890:web:abcdef"
VITE_FIREBASE_FIRESTORE_DATABASE_ID="(default)"
```

> **Catatan Keamanan**: Jangan pernah menyimpan OAuth `client_secret`, Service Account JSON, atau `GEMINI_API_KEY` pada variabel berawalan `VITE_` karena variabel `VITE_*` dibundel ke browser.

### 3. Jalankan Secara Lokal

```bash
npm install
npm run dev
```

Aplikasi berjalan di `http://localhost:3000`.

### 4. Deploy ke Vercel

1. Push repository ini ke GitHub Anda.
2. Impor repository di [Vercel](https://vercel.com/).
3. Masukkan seluruh variabel `VITE_FIREBASE_*` pada **Project Settings -> Environment Variables** di Vercel.
4. Build command: `npm run build` | Output directory: `dist` (file `vercel.json` sudah menyiapkan rewrite SPA dan header `application/wasm` untuk SQLite).
5. Tambahkan domain Vercel Anda (misal `https://nama-app.vercel.app`) ke **Firebase Authentication -> Authorized domains** dan daftar Authorized JavaScript Origins di Google Cloud OAuth Client.

### 5. Mode Alternatif: Google Apps Script Web App (Tanpa Login Pop-up)
Jika jaringan perusahaan memblokir pop-up login Google/Firebase, Anda tetap dapat menyinkronkan Google Sheets secara dua arah:
1. Buka Google Spreadsheet Anda lalu masuk ke **Extensions -> Apps Script**.
2. Salin kode dari `src/services/appsScriptTemplate.gs` (atau langsung klik **Lihat & Salin Code.gs** di menu **Google Sheets** pada aplikasi) ke `Code.gs`.
3. Klik **Deploy -> New deployment -> Web app** dengan **Execute as: Me** dan **Who has access: Anyone**, lalu salin URL `/exec`.
4. Tempel URL Web App tersebut di panel **Hubungkan via Google Apps Script Web App** pada menu **Google Sheets** aplikasi.
5. Endpoint webhook opsional `/api/apps-script/sync` dan `/api/apps-script/health` tersedia di `api/apps-script/` untuk Vercel (dapat diamankan via env `APPS_SCRIPT_SECRET`).

---

## Lisensi

Proyek ini berlisensi terbuka di bawah [MIT License](./LICENSE).
