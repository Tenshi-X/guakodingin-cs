# Guakodingin Inbox

Shared inbox internal untuk **satu nomor WhatsApp Business Platform dan satu akun Instagram profesional**, dipakai bersama oleh empat anggota tim. Dibangun dengan Next.js, Neon PostgreSQL, dan API resmi Meta. Siap di-host di Vercel.

Panduan setup berurutan beserta pemeriksaan hasil dan troubleshooting tersedia di [Panduan Setup Guakodingin CS](docs/SETUP_GUIDE.md).

## Yang sudah tersedia

- Login anggota dengan sesi HttpOnly, kata sandi `scrypt`, dan penguncian sementara setelah gagal masuk berulang kali.
- Sidebar inbox untuk semua percakapan, status Aktif/Pending/Selesai, dan penugasan saya. Inbox menyediakan pencarian, penanda pesan belum dibaca, catatan pelanggan, dan balasan cepat.
- **Dashboard** menampilkan tren harian, percakapan unik, rincian channel, kondisi inbox, serta anggota online dan pekerjaan per CS. Trafik bisa difilter ke WhatsApp atau Instagram selama 7, 14, atau 30 hari kalender terakhir dalam WIB.
- **Catatan Tim** berisi judul, teks yang bisa disalin, dan satu lampiran opsional hingga 10 MB. Semua anggota yang masuk dapat mencari, membuat, mengedit, menghapus, dan mengunduh catatan tim.
- Balasan teks WhatsApp dan Instagram melalui API resmi Meta. Klik **Ambil percakapan** sebelum membalas chat yang belum ditugaskan. Sepuluh detik setelah balasan berhasil, chat menjadi **Pending** dan kembali tersedia untuk tim. Pesan pelanggan yang baru membuat chat **Aktif** lagi. Balasan WhatsApp bebas ditolak setelah 24 jam dari pesan masuk terakhir.
- Chat otomatis menjadi **Selesai** setelah 7 hari berstatus **Pending**. Untuk chat yang sudah Pending sebelum migrasi, hitungan memakai waktu aktivitas terakhir yang tercatat. Pesan baru dari pelanggan membuka kembali percakapan.
- Satu webhook Meta dengan verifikasi token dan tanda tangan `X-Hub-Signature-256`. Event berulang tidak membuat pesan ganda.
- Username dan nama pengirim Instagram diambil dari profil Meta setelah DM diterima atau percakapan dibuka. Profil disimpan di kontak; jika tidak tersedia, label ID tetap digunakan.
- Polling dashboard 5 detik. Tampilan responsif untuk ponsel.
- `/demo` untuk meninjau UI tanpa database atau kredensial Meta. Data demo tidak tersimpan dan tidak dikirim ke pelanggan.

## Jalankan lokal

1. Jalankan `npm install`.
2. Salin `.env.example` menjadi `.env.local` dan isi `DATABASE_URL` dari Neon.
3. Jalankan `npm run db:migrate`.
4. Buat akun anggota, misalnya:

   ```powershell
   npm run user:create -- "Farel" "farel@contoh.com" owner
   npm run user:create -- "Anggota 2" "anggota2@contoh.com" agent
   ```

   Perintah akan meminta kata sandi secara tersembunyi di terminal.

5. Jalankan `npm run dev`, lalu buka `http://localhost:3000`.

Tanpa `DATABASE_URL`, halaman awal membuka `/demo`. Akun dan chat nyata baru tersedia setelah migrasi dan konfigurasi Meta selesai.

## Hubungkan Meta

Gunakan satu Meta Developer App dengan use case WhatsApp dan **Instagram API with Unified Login**. Akun Instagram perlu akun profesional dalam business portfolio serta izin `instagram_basic` dan `instagram_manage_messages`. Pengiriman memakai `graph.facebook.com` dengan token Business Integration System User dan ID akun Instagram profesional. Aktifkan field webhook `messages` serta subscription akun untuk kanal yang diuji. Akun/nomor, token, dan izin harus disiapkan di Meta; kode ini tidak bisa membuatnya otomatis.

Isi variabel berikut di `.env.local` dan Vercel Project Settings → Environment Variables:

| Variabel | Isi |
| --- | --- |
| `DATABASE_URL` | Connection string PostgreSQL dari Neon |
| `META_APP_SECRET` | App secret untuk verifikasi tanda tangan webhook |
| `META_VERIFY_TOKEN` | String acak yang sama dengan konfigurasi webhook di Meta |
| `META_API_VERSION` | Versi Graph API yang diuji di Meta, misalnya `v25.0` |
| `WHATSAPP_PHONE_NUMBER_ID` | ID nomor WhatsApp Business Platform |
| `WHATSAPP_ACCESS_TOKEN` | Token WhatsApp dengan izin pengiriman pesan |
| `INSTAGRAM_ACCOUNT_ID` | ID akun Instagram profesional |
| `INSTAGRAM_ACCESS_TOKEN` | Token Business Integration System User dari Unified Login dengan izin pesan |

Callback URL untuk keduanya:

```text
https://DOMAIN-VERCEL-ANDA/api/webhooks/meta
```

Meta memanggil URL itu dengan metode GET untuk verifikasi dan POST untuk event pesan. Gunakan domain produksi yang stabil, bukan URL preview. Setelah konfigurasi, uji pesan masuk dan balasan dari akun pelanggan lain pada **kedua channel** sebelum dipakai tim. Token Meta harus dijaga di sisi server dan diperbarui sesuai masa berlakunya.

## Deploy Vercel

Lampiran chat masuk dan keluar bisa diakses hingga 30 hari, dengan batas 4 MB per file. Jalankan migrasi sebelum deployment. Saat inbox aktif, aplikasi membersihkan file yang sudah kedaluwarsa dan menutup chat Pending yang mencapai 7 hari. Isi `CRON_SECRET` dengan nilai acak di environment Production Vercel agar keduanya juga diperiksa saat inbox tidak aktif, setiap hari pada pukul 03.00 WIB. Pesan, caption, dan Catatan Tim tetap tersimpan.

1. Hubungkan folder ini ke repo Git lalu push ke GitHub, kemudian impor repo tersebut ke Vercel sebagai proyek Next.js. Alternatifnya, deploy langsung dengan Vercel CLI.
2. Jalankan `npm run db:migrate` terhadap database Neon produksi sebelum deploy. Pastikan `DATABASE_URL` di `.env.local` mengarah ke database target. Jalankan kembali migrasi ini bila pembaruan aplikasi menambahkan perubahan skema, termasuk untuk lampiran Catatan Tim hingga 10 MB.
3. Isi seluruh variabel lingkungan di atas, lalu deploy.
4. Buat empat akun anggota dengan `npm run user:create` menggunakan database produksi.
5. Daftarkan callback webhook dan uji dari Meta Developer Dashboard.

Jangan taruh token Meta, app secret, atau connection string Neon di variabel `NEXT_PUBLIC_*` maupun di repo.

## Batas versi pertama

Pengiriman saat ini hanya pesan teks. Lampiran masuk ditandai sebagai lampiran tanpa mengunduh atau menampilkan kontennya. Setelah jendela layanan WhatsApp 24 jam berakhir, admin perlu memakai template yang disetujui melalui alat Meta; pengiriman template belum ada di dashboard. Pesan Instagram juga harus mengikuti kebijakan jendela pesan Meta. Inbox menampilkan 300 percakapan terakhir dan 500 pesan per percakapan. Riwayat lama yang sudah ada di aplikasi Meta tidak diimpor otomatis; inbox mulai mengumpulkan pesan setelah webhook aktif.

## Rujukan integrasi

- [Meta WhatsApp Cloud API — Messages](https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-ba8d099d-007e-4b52-b9f2-3cf3c60e4fbc)
- [Meta Instagram API with Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/)
- [WhatsApp Business Policy — customer service window](https://whatsappbusiness.com/policy/)
- [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver)
