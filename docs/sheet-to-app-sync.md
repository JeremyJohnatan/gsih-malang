# Sinkronisasi Sheet → Website (Google Apps Script)

Google Sheets **tidak** menyediakan webhook bawaan untuk perubahan pada sheet,
sehingga arah Sheet → Website memakai Google Apps Script yang dipasang **di dalam
spreadsheet** dengan trigger `onEdit`/`onChange`. Saat ada perubahan di tab
`Malang`, script mengirim ulang isi tab ke endpoint `POST /api/sheet-hook`
pada aplikasi, lalu server mencocokkan baris dengan data booking berdasarkan
`bookingCode` (update / tambah / hapus).

Arah sebaliknya (Website → Sheet) tetap memakai webhook `doPost` yang sudah ada
dan **tidak diubah** oleh script ini.

## Yang dibutuhkan

1. File script: `apps-script/sheet-sync.gs` (di repo ini).
2. Satu shared secret, mis. string acak 32 karakter. Isi sama persis di dua tempat:
   - Environment variable server: `SHEET_HOOK_SECRET` (Vercel → Settings → Environment Variables, atau `.env` lokal — lihat `.env.example`).
   - Konstanta `HOOK_SECRET` di dalam `sheet-sync.gs`.
3. URL deployment aplikasi, untuk konstanta `APP_HOOK_URL` di dalam `sheet-sync.gs`
   (contoh: `https://gsih-malang.vercel.app/api/sheet-hook`).

## Langkah pemasangan

1. Buka Google Spreadsheet GSIH Malang → menu **Extensions → Apps Script**.
2. Hapus kode default, lalu salin seluruh isi `apps-script/sheet-sync.gs` ke editor. Simpan (Ctrl/Cmd+S) dengan nama project apa pun, mis. `GSIH Sheet Sync`.
3. Edit dua konstanta di bagian atas file:
   - `APP_HOOK_URL` → URL `.../api/sheet-hook` sesuai deployment.
   - `HOOK_SECRET` → sama dengan `SHEET_HOOK_SECRET` di server.
4. Set `SHEET_HOOK_SECRET` yang sama di environment variable server (Vercel/`.env`), lalu redeploy / restart server agar terbaca.
5. Di editor Apps Script, pilih fungsi **`installTrigger`** pada dropdown di atas, lalu klik **Run**. Izinkan akses saat diminta (akan meminta izin `script.scriptapp` / `spreadsheets` / `urlfetch` sesuai kebutuhan).
6. Verifikasi: di menu **Triggers** (ikon jam) muncul trigger `syncIfDirty` yang berjalan setiap 1 menit.

## Cara kerja

- `onEdit` (hanya untuk tab `Malang`) dan `onChange` (mis. baris dihapus) memanggil `scheduleSync_()`.
- Agar terasa realtime namun tidak spam: jika sudah lebih dari 15 detik sejak sinkron terakhir, perubahan **langsung dikirim** ke aplikasi; jika masih dalam jendela 15 detik (sesi edit beruntun), perubahan cukup ditandai flag `SYNC_DIRTY` dan trigger time-driven `syncIfDirty` (tiap 1 menit — batas minimum trigger Apps Script) yang mengirim sisanya. Jadi satu edit terasa instan, edit bertubi-tubi paling lambat tersinkron 1 menit.
- Setiap pengiriman membaca seluruh tab `Malang`, lalu POST JSON `{ events: [...] }` ke `/api/sheet-hook` dengan header `x-sheet-hook-secret`.
- Server memvalidasi secret (bandingkan aman via timing-safe compare), lalu rekonsiliasi:
  - pencocokan mengutamakan `bookingCode`; jika tidak tersedia, fallback memakai nama event (trim/lowercase), tanggal mulai, dan jam mulai,
  - baris baru → **tambah** booking baru (`spreadsheetSynced: true`); baris tanpa kode yang tidak cocok mendapat kode booking baru,
  - booking tersinkron (`spreadsheetSynced: true`) yang tidak cocok dengan baris mana pun dapat **dihapus**. Baris sheet kosong/tidak valid membatalkan sinkronisasi; booking lokal yang belum pernah tersinkron dan data contoh (`seed-`) tidak dihapus,
  - jika fallback menemukan lebih dari satu booking, baris dilewati dan semua kandidat dilindungi dari penghapusan,
  - jika kandidat hapus melebihi 30% dari booking tersinkron, sinkronisasi hook dibatalkan dan dicatat di log server. Hook tidak menerima konfirmasi penghapusan.
- Balasan normal server: `{ ok, updated: [...], created: [...], deleted: [...], skipped, totalRows, bookings }`. Endpoint admin manual juga mendukung `{ dryRun: true }` untuk melihat daftar perubahan tanpa menyimpan, dan `{ confirmDelete: true }` untuk menyetujui penghapusan di atas ambang 30%. Jika hook mendapat HTTP 200, flag `SYNC_DIRTY` dihapus; jika gagal/terblokir, Apps Script akan mencoba lagi pada tick berikutnya.

## Catatan

- Baris dengan `place`/`space` mengandung "external" dilewati (sama seperti perilaku baca di aplikasi).
- Untuk Website → Sheet, tambahkan kolom `Booking Code` atau `Kode Booking` secara manual. Push tidak membuat kolom otomatis; bila kolom belum ada, data tetap dikirim dan UI menampilkan peringatan. Pembacaan Google Sheets API tidak membaca cell note, jadi kode harus berada di kolom nilai agar cocok lewat kode.
- Nilai `status` di sheet dipetakan ke status aplikasi (mis. `Disetujui` → `Approved`, `Ditolak` → `Rejected`); nilai kos/tidak dikenal menjadi `Need Approval` untuk booking baru.
- Tombol **"Tarik dari Sheet Malang"** di Panel Pengelola (tab Spreadsheet) tetap tersedia sebagai penarikan manual, dan panel juga melakukan polling otomatis tiap 60 detik saat sesi Google aktif — berguna bila trigger Apps Script belum terpasang.
- Jika ingin menonaktifkan hook: kosongkan `SHEET_HOOK_SECRET` di server (endpoint akan menjawab 404) atau hapus trigger `syncIfDirty`.
