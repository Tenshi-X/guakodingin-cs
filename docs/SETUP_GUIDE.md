# Panduan Setup Guakodingin CS

Diperbarui: 30 Oktober 2026. Panduan ini mengikuti kode yang ada di repository saat dokumen dibuat.

Target: satu akun Instagram profesional dan satu nomor WhatsApp dapat menerima serta membalas pesan dari inbox yang dipakai empat anggota tim.

Urutan pengerjaan: **database → login lokal → konfigurasi Meta → deployment → Instagram → WhatsApp uji → persiapan produksi → tes tim**. Selesaikan pemeriksaan hasil di setiap tahap sebelum melanjutkan.

Panduan ini melengkapi [implementation plan](../IMPLEMENTATION_PLAN.md): langkah akun dan infrastruktur dapat disiapkan sekarang, sedangkan penggunaan oleh pelanggan menunggu perbaikan aplikasi serta pengujian pada plan tersebut. Deployment dengan environment bernama `Production` di Vercel pada tahap awal tetap digunakan untuk pengujian terbatas.

## 0. Kondisi awal yang sudah diperiksa

| Bagian | Kondisi |
| --- | --- |
| Aplikasi | Next.js; kode inbox, autentikasi, dan integrasi Meta tersedia |
| Komputer ini | Node.js `v24.18.0` dan npm `11.16.0` tersedia |
| `.env.local` | Sudah ada; `DATABASE_URL` terisi |
| Koneksi dan tabel Neon | Belum diverifikasi dalam penyusunan panduan ini |
| Kredensial Meta | App secret, verify token, ID akun/nomor, dan access token masih kosong |
| Versi API pada konfigurasi | `v25.0`; cocokkan dengan versi yang didukung dan dipilih di Meta |
| Deployment dan akun tim | Belum diverifikasi dalam penyusunan panduan ini |

Dokumen ini adalah petunjuk setup. Penyusunannya tidak menjalankan migrasi, membuat pengguna, mengaktifkan webhook, atau mengganti konfigurasi produksi.

Temuan pembacaan kode yang perlu ditangani sebelum operasional mencakup pembaruan metadata pesan masuk pertama, hasil kirim yang ambigu saat database gagal setelah Meta menerima pesan, dan respons chat lama yang dapat masuk setelah pengguna berpindah percakapan. Detail serta kriteria perbaikannya ada di implementation plan, terutama tahap B dan C. Temuan tersebut belum direproduksi dalam penyusunan panduan setup ini.

## 1. Siapkan akses dan catatan konfigurasi

Siapkan hal berikut:

- Akses ke repository GitHub project ini dan akun Vercel yang akan meng-host-nya.
- Akses ke project Neon yang connection string-nya dipakai aplikasi.
- Akun Meta Developer dan akses admin atas aset bisnis yang akan dihubungkan.
- Akses login Instagram Guakodingin; akun harus profesional, yaitu Business atau Creator.
- Nomor WhatsApp pribadi untuk menjadi penerima uji. Tahap pertama memakai nomor pengujian dari Meta.
- Nama dan email empat anggota: satu `owner`, tiga `agent`.

Catat domain aplikasi, nama project/branch/database Neon, Meta App ID, Instagram account ID, WhatsApp Business Account ID (WABA ID), dan WhatsApp Phone Number ID. WABA ID diperlukan saat setup tetapi tidak memiliki variabel lingkungan tersendiri di kode ini.

Simpan password, app secret, dan token di password manager atau konfigurasi server. Jangan memasukkannya ke dokumen ini atau commit Git.

**Hasil tahap ini:** semua akses tersedia dan identitas empat anggota sudah diputuskan. Empat anggota cukup memiliki akun di aplikasi inbox; mereka tidak semuanya perlu menjadi admin Meta untuk membalas melalui dashboard.

## 2. Sambungkan dan siapkan database Neon

### 2.1 Buka terminal project

Jalankan di PowerShell:

```powershell
Set-Location -LiteralPath 'C:\Users\Seva G.F\Documents\GitHub\guakodingin-cs'
npm ci
```

`npm ci` memasang dependensi sesuai `package-lock.json`. Jika dependensi sudah siap, kamu dapat langsung melanjutkan.

### 2.2 Periksa connection string

1. Buka [Neon Console](https://console.neon.tech/) dan pilih project yang sesuai.
2. Klik **Connect** dan periksa branch, database, serta role yang dipilih.
3. Salin connection string PostgreSQL lengkap, termasuk parameter SSL yang diberikan Neon.
4. Buka `.env.local` dan cocokkan `DATABASE_URL` dengan database target.

```powershell
if (-not (Test-Path -LiteralPath '.env.local')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env.local'
}
notepad .env.local
```

Bentuk nilainya seperti ini; ganti seluruh contoh dengan connection string milikmu:

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require
```

File lokal sudah ada di komputer ini. Pemeriksaan di atas tidak menimpanya dengan template kosong.

**Tentukan database target sebelum menjalankan script.** `db:migrate` dan `user:create` memuat `.env.local` dengan `override: true`; nilai di file itu mengalahkan `DATABASE_URL` yang mungkin sudah ada di terminal. Akun lokal dan Vercel memakai data yang sama hanya jika connection string-nya menunjuk database/branch yang sama.

Untuk tahap pengujian, gunakan branch/database uji sesuai implementation plan. Bila nanti beralih ke database produksi yang berbeda, terapkan schema yang sudah disetujui dan buat akun pada target tersebut; akun di branch uji tidak otomatis muncul di produksi.

### 2.3 Jalankan migrasi

```powershell
npm run db:migrate
```

Hasil yang diharapkan: terminal menampilkan `Database siap (... perintah).` Script menjalankan `db/schema.sql`. Pada schema saat ini, pembuatan tabel dan indeks memakai `IF NOT EXISTS`, sehingga pengulangan tidak menghapus data. Ini belum merupakan sistem migrasi untuk perubahan struktur tabel di masa depan.

### 2.4 Verifikasi tabel

Di Neon, buka **SQL Editor**, pilih branch/database yang sama, lalu jalankan:

```sql
SELECT tablename
FROM pg_catalog.pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('app_users', 'sessions', 'contacts', 'conversations', 'messages')
ORDER BY tablename;
```

**Hasil tahap ini:** migrasi berhasil dan lima tabel di atas tampil. Jika koneksi gagal, selesaikan masalah connection string, akses internet, atau status compute Neon sebelum lanjut.

## 3. Buat empat akun dan uji login lokal

### 3.1 Buat akun

Ganti nama dan email contoh berikut dengan data anggota sebenarnya. Jalankan satu per satu di terminal PowerShell interaktif:

```powershell
npm run user:create -- "Farel" "farel@contoh.com" owner
npm run user:create -- "Anggota 2" "anggota2@contoh.com" agent
npm run user:create -- "Anggota 3" "anggota3@contoh.com" agent
npm run user:create -- "Anggota 4" "anggota4@contoh.com" agent
```

Setiap perintah meminta password minimal **12 karakter**. Jangan menambahkan password sebagai argumen perintah. Hasilnya: `Akun EMAIL siap.`

Login ini merupakan akun internal aplikasi. Kode saat ini tidak mengirim undangan atau verifikasi email dan tidak memakai login Google. Jika perintah dijalankan lagi dengan email yang sama, nama, password, dan role akun tersebut diperbarui.

### 3.2 Jalankan dan periksa aplikasi

```powershell
npm run dev
```

1. Buka [http://localhost:3000/login](http://localhost:3000/login).
2. Login sebagai owner, lalu pastikan halaman inbox terbuka.
3. Logout dan periksa login tiga anggota lainnya. Gunakan profil browser terpisah jika ingin login bersamaan.
4. Inbox kosong adalah hasil normal sebelum ada pesan nyata yang diterima webhook.

Alamat `/demo` hanya untuk melihat contoh UI. Percakapan demo tidak membuktikan bahwa database atau Meta tersambung.

**Hasil tahap ini:** empat akun bisa login tanpa error database. Lima kegagalan login berturut-turut dapat mengunci akun selama 15 menit; jangan terus mengulang tebakan password.

## 4. Siapkan Meta App dan periksa secret webhook

1. Buka [Meta for Developers](https://developers.facebook.com/apps/).
2. Gunakan app yang memang disiapkan untuk project ini, atau buat app baru bernama misalnya `Guakodingin Inbox`.
3. Pilih use case/jenis aplikasi yang mendukung integrasi bisnis yang diperlukan. Nama dan urutan menu Meta dapat berbeda menurut app.
4. Pilih use case **Manage messaging & content on Instagram**, lalu **API setup with Unified login**. Hubungkan app ke business portfolio. Kode ini mengirim lewat `graph.facebook.com` memakai ID akun Instagram profesional.
5. Tambahkan WhatsApp jika jenis app tersebut menyediakan kedua produk. Jika Meta meminta app terpisah, catat identitas dan secret masing-masing; jangan menganggap secret-nya sama.
6. Catat versi Graph API yang akan dipakai. Nilai awal project adalah `v25.0`; jangan menggantinya hanya karena ada versi lebih baru tanpa menguji kedua kanal.
7. Buat verify token acak untuk `META_VERIFY_TOKEN` dan simpan secara privat. Token ini kamu tentukan sendiri dan nanti disalin persis ke konfigurasi webhook Meta. Ini berbeda dari access token.

### Pemeriksaan yang perlu dilakukan sebelum memakai kedua kanal

**Kode saat ini hanya membaca satu `META_APP_SECRET` untuk memverifikasi semua webhook.** Periksa `src/lib/meta.ts` dan `src/app/api/webhooks/meta/route.ts`.

Cocokkan secret dengan app/produk yang benar-benar menandatangani event. Bila konfigurasi Instagram dan WhatsApp membutuhkan secret berbeda, backend perlu mendukung secret per kanal sebelum kedua kanal diaktifkan bersama. Menambahkan variabel `INSTAGRAM_APP_SECRET` saja belum berpengaruh karena kode sekarang belum membacanya.

Untuk pengujian satu kanal, isi `META_APP_SECRET` dengan secret yang benar untuk kanal tersebut. Keberhasilan **Verify and save** hanya menguji GET dan verify token; pengujian itu belum memeriksa tanda tangan POST. Pastikan pesan nyata diterima sebelum menyimpulkan konfigurasi secret sudah benar. Jangan menonaktifkan pemeriksaan signature untuk mengatasi `Invalid signature`.

Project ini juga belum memiliki tombol OAuth untuk menghubungkan akun atau memperbarui token. Jalur setup awal adalah mengambil token lewat dashboard Meta dan memasukkannya ke konfigurasi server.

**Hasil tahap ini:** jalur Unified Login dipilih, verify token siap, versi API ditentukan, dan kebutuhan secret masing-masing kanal sudah dicatat. Jika memerlukan dua secret, jadikan penyesuaian backend sebagai pekerjaan sebelum aktivasi gabungan.

## 5. Deploy ke Vercel

### 5.1 Buat atau gunakan project deployment

1. Pastikan versi kode yang ingin dipakai sudah ada di GitHub.
2. Di [Vercel](https://vercel.com/), pilih **Add New → Project**, lalu impor repository ini. Jika sudah ada project, periksa repository dan production branch-nya.
3. Framework: **Next.js**. Root directory adalah folder yang berisi `package.json`.
4. Gunakan konfigurasi build Next.js yang terdeteksi; script build project adalah `npm run build`.
5. Buka **Settings → Environment Variables** dan isi `DATABASE_URL` untuk environment **Production**.
6. Tambahkan `META_VERIFY_TOKEN`, `META_API_VERSION`, dan `META_APP_SECRET` untuk kanal yang sedang diuji. Token dan ID kanal ditambahkan pada tahap berikutnya.
7. Deploy dan catat domain produksi yang stabil, misalnya `https://NAMA-PROJECT.vercel.app`. Ganti semua placeholder domain dalam panduan ini dengan domain tersebut.

Deployment awal dapat dipakai untuk menguji login meskipun kredensial kanal belum lengkap. Pengiriman pesan baru diuji setelah konfigurasi kanal selesai.

### 5.2 Periksa hasil deployment

1. Buka domain produksi dari jendela incognito.
2. Login dengan owner dan setidaknya satu agent yang sudah dibuat.
3. Jika memakai database Neon yang sama dengan tahap 2, akun tidak perlu dibuat ulang.
4. Pastikan endpoint webhook dapat diakses Meta tanpa login Vercel. Atur Deployment Protection agar domain callback dapat dijangkau; autentikasi anggota di aplikasi tetap digunakan untuk inbox.

**Setiap menambahkan atau mengubah environment variable Vercel, buat deployment baru atau Redeploy.** Perubahan tidak diterapkan ke deployment lama.

**Hasil tahap ini:** login produksi berfungsi dan domain callback tersedia lewat HTTPS. Laptop cukup dipakai untuk administrasi; setelah deploy, penerimaan webhook berjalan di Vercel.

## 6. Verifikasi alamat webhook

Callback yang dipakai project:

```text
https://DOMAIN-APLIKASI/api/webhooks/meta
```

1. Pada konfigurasi webhook produk yang sedang dihubungkan, masukkan alamat di atas.
2. Isi **Verify token** dengan nilai `META_VERIFY_TOKEN` yang sama persis dengan deployment produksi.
3. Klik **Verify and save**.
4. Aktifkan subscription field **`messages`** untuk produk tersebut.

Membuka callback tanpa query di browser akan menghasilkan **403 Forbidden** pada kode ini. Itu normal: GET hanya berhasil bila `hub.mode`, `hub.verify_token`, dan `hub.challenge` sesuai. Browser tidak seharusnya diarahkan ke halaman login Vercel.

Dashboard Meta dapat menyediakan payload uji dengan ID contoh. Kode memfilter ID akun/nomor, jadi HTTP 200 pada payload uji belum tentu menghasilkan percakapan. Gunakan pesan nyata dari akun uji untuk membuktikan penyimpanan pesan.

**Hasil tahap ini:** verifikasi URL berhasil dan field pesan sudah diaktifkan. Penerimaan pesan nyata dibuktikan pada tahap 7/8.

## 7. Hubungkan dan uji Instagram terlebih dahulu

### 7.1 Hubungkan akun dan ambil kredensial

1. Di Instagram, pastikan akun Guakodingin bertipe **Business atau Creator**, lalu tambahkan akun itu ke business portfolio Guakodingin melalui Meta Business Suite.
2. Di Meta App, buka use case Instagram → **API setup with Unified login** → **Configure your app**. Buat atau pilih konfigurasi yang berlabel **Instagram Login Compatible**.
3. Pada **Facebook Login for Business → Configurations**, pilih aset Instagram dan izin `instagram_basic` serta `instagram_manage_messages`. Hapus aset Ad account dan izin iklan bila tidak digunakan untuk inbox. Izin komentar dan publikasi juga tidak diperlukan untuk DM.
4. Di **Generate access tokens**, tambahkan Guakodingin sebagai **Instagram Tester** dan terima undangannya di Instagram web → **Settings → Website permissions → Apps and websites → Tester Invites**. Beri akses pesan pada pengaturan Instagram/connected tools bila diminta.
5. Klik **Generate token**, selesaikan login, pilih portfolio dan akun Guakodingin, setujui izin, lalu **Finish**. Salin token yang ditampilkan ke `INSTAGRAM_ACCESS_TOKEN`; token hanya ditampilkan sekali. Jalur uji ini tidak membutuhkan implementasi tombol OAuth di aplikasi.
6. Catat ID numerik akun Instagram profesional di bawah username sebagai `INSTAGRAM_ACCOUNT_ID`. ID itu berbeda dari username, Meta App ID, Configuration ID, dan Facebook Page ID. Redirect URL untuk OAuth harus menuju callback OAuth yang benar-benar diimplementasikan; endpoint `/api/webhooks/meta` hanya menerima webhook.

Jika perlu memeriksa identitas lewat API, gunakan Postman dengan metode GET dan Bearer Token Business Integration System User tersebut:

```text
https://graph.facebook.com/v25.0/me/assigned_instagram_accounts?fields=id,username
```

Sesuaikan versi dengan `META_API_VERSION`. Pilih `id` dari objek yang username-nya benar. Pada Unified Login, `/me` sendiri adalah system user, bukan akun Instagram. ID akun profesional yang dipakai harus sesuai dengan `entry.id` pada webhook nyata; handler project mengabaikan event yang ID-nya berbeda.

### 7.2 Simpan konfigurasi dan subscription

Isi variabel berikut di Vercel, lalu Redeploy:

```dotenv
INSTAGRAM_ACCOUNT_ID=ID_AKUN_PROFESIONAL
INSTAGRAM_ACCESS_TOKEN=TOKEN_BUSINESS_INTEGRATION_SYSTEM_USER
```

Pastikan secret penandatangan Instagram sudah sesuai pemeriksaan tahap 4. Masukkan konfigurasi webhook tahap 6 pada produk Instagram dan subscribe field `messages`.

Periksa juga subscription di tingkat akun Instagram. Di **Generate access tokens**, aktifkan **Webhook Subscription** untuk Guakodingin. Untuk pemeriksaan manual, gunakan endpoint berikut dengan Bearer Token Unified Login dan ganti `INSTAGRAM_ACCOUNT_ID` dengan ID akun profesional:

```text
GET https://graph.facebook.com/v25.0/INSTAGRAM_ACCOUNT_ID/subscribed_apps
POST https://graph.facebook.com/v25.0/INSTAGRAM_ACCOUNT_ID/subscribed_apps
```

Untuk POST, isi Body **x-www-form-urlencoded**: `subscribed_fields` = `messages`. Periksa GET sesudahnya untuk memastikan app tercantum. Project ini tidak membuat subscription akun secara otomatis.

### 7.3 Uji percakapan nyata

1. Gunakan akun Instagram uji lain yang memenuhi ketentuan role/mode akses Meta.
2. Kirim DM teks ke Guakodingin: `Tes IG masuk 01`.
3. Buka inbox produksi, pilih filter Instagram, dan tunggu setidaknya satu siklus polling lima detik. Delivery Meta dan cold start dapat menambah waktu.
4. Ambil percakapan, lalu balas `Tes IG keluar 01` dari dashboard.
5. Periksa balasan benar-benar diterima di akun pengirim.

Percakapan dimulai oleh pengguna yang mengirim pesan ke akun bisnis. Uji balasan segera dalam jendela pesan yang berlaku. Kode sekarang tidak mengirim tag `HUMAN_AGENT`.

**Hasil tahap ini:** pesan nyata masuk ke database/inbox dan balasan diterima di akun uji. Tanda Verified atau HTTP 200 saja belum cukup. Aplikasi mengambil nama dan username pengirim lewat User Profile API di latar belakang setelah pesan diterima atau percakapan yang belum memiliki username dibuka. Setelah profil tersimpan, polling berikutnya menampilkan `@username` di daftar dan header serta nama/username di detail kontak. Jika Meta tidak menyediakan profil atau permintaan gagal, pesan tetap diproses dan label `Instagram ID` menjadi fallback; pengambilan profil yang gagal dibatasi selama 15 menit pada instance server yang sama.

## 8. Hubungkan WhatsApp memakai nomor pengujian Meta

### 8.1 Siapkan nomor dan penerima uji

1. Di Meta App, buka **WhatsApp → API Setup / Getting Started**.
2. Gunakan test WABA dan nomor pengujian yang disediakan Meta untuk proses awal.
3. Tambahkan nomor WhatsApp pribadimu sebagai penerima uji dan selesaikan verifikasinya.
4. Catat **Phone Number ID**, **WABA ID**, dan access token. Phone Number ID berbeda dari nomor telepon dan WABA ID.
5. Gunakan fitur kirim pesan contoh Meta, biasanya template `hello_world`, untuk memastikan nomor uji bisa menghubungi penerima.

### 8.2 Simpan konfigurasi dan subscription

Isi di Vercel, lalu Redeploy:

```dotenv
WHATSAPP_PHONE_NUMBER_ID=ID_NOMOR_PENGUJIAN
WHATSAPP_ACCESS_TOKEN=TOKEN_WHATSAPP
```

Periksa kembali secret sesuai tahap 4 sebelum mengaktifkan Instagram dan WhatsApp bersamaan. Daftarkan callback tahap 6 di konfigurasi WhatsApp dan subscribe field `messages`.

Pastikan app juga tersubscribe ke WABA. Di Postman, gunakan Bearer Token WhatsApp dengan izin yang sesuai dan ganti `WABA_ID`:

```text
GET https://graph.facebook.com/v25.0/WABA_ID/subscribed_apps
POST https://graph.facebook.com/v25.0/WABA_ID/subscribed_apps
```

Jika GET sudah menampilkan app yang benar, tidak perlu mengulang subscription. Jika belum, lakukan POST, lalu periksa kembali. Jangan memakai Phone Number ID pada URL subscription WABA.

### 8.3 Uji percakapan dua arah

1. Dari nomor penerima uji, balas pesan Meta atau kirim `Tes WA masuk 01` ke nomor pengujian.
2. Periksa inbox produksi dan pilih filter WhatsApp.
3. Ambil percakapan dan balas `Tes WA keluar 01` dari dashboard.
4. Periksa balasan diterima di WhatsApp pribadi.
5. Jika kedua kanal diaktifkan, kirim ulang DM Instagram agar pengaturan WhatsApp tidak memutus kanal sebelumnya.

Dashboard sekarang mengirim teks biasa, bukan template. Kode menolak balasan WhatsApp bila sudah lewat 24 jam sejak pesan masuk terakhir. Karena itu, mulai pengujian dashboard dengan pesan masuk baru dari nomor uji.

**Hasil tahap ini:** WhatsApp uji berhasil dua arah dan Instagram masih berfungsi. Token sementara cukup untuk uji singkat; catat masa berlakunya sebelum tes berikutnya.

## 9. Persiapkan penggunaan oleh pelanggan nyata

Prasyarat tahap ini: perbaikan keandalan dan UX pada implementation plan sudah diterapkan serta lolos pengujian. Selesainya setup platform saja belum memenuhi prasyarat itu. Saat beralih dari database uji ke produksi, periksa kembali target migrasi, akun tim, dan `DATABASE_URL` Vercel sebelum mengaktifkan trafik pelanggan.

### 9.1 Instagram: periksa mode dan akses publik

1. Lihat kebutuhan **Publish/Live**, **App Review**, dan access level permission di dashboard app-mu.
2. Bedakan akun bisnis milik sendiri yang dihubungkan dengan aplikasi untuk menghubungkan akun bisnis pihak lain. Kebutuhan aksesnya bisa berbeda.
3. Jika Meta mensyaratkan verifikasi bisnis atau Advanced Access untuk penggunaanmu, selesaikan proses yang ditampilkan sebelum peluncuran.
4. Siapkan URL kebijakan privasi dan petunjuk penghapusan data yang benar-benar dapat dibuka jika diminta. Repository saat ini belum menyediakan halaman `/privacy` atau `/data-deletion`.
5. Uji DM dari akun biasa yang tidak mempunyai role di app. Keberhasilan akun tester belum membuktikan kesiapan melayani pelanggan umum.

### 9.2 WhatsApp: tentukan nomor operasional

Pilih nomor khusus Cloud API jika ingin jalur setup awal yang sederhana. Untuk memakai nomor bisnis lama yang masih aktif di WhatsApp Business App, tentukan lebih dahulu apakah akunmu memenuhi jalur **coexistence** atau membutuhkan migrasi. Jangan menghapus akun WhatsApp aktif sebagai langkah mencoba-coba setup.

Kode sekarang belum menyediakan Embedded Signup, impor riwayat, atau pemrosesan event khusus sinkronisasi coexistence. Mengisi ID/token nomor lama tidak dengan sendirinya menyediakan fitur-fitur tersebut. Penggunaan nomor lama perlu pemeriksaan onboarding dan kelengkapan backend sebelum perpindahan operasional.

Untuk nomor produksi yang sudah siap:

1. Daftarkan dan verifikasi nomor lewat WhatsApp Manager/alur resmi Meta yang sesuai.
2. Periksa permintaan display name, billing, business verification, dan pembatasan akun yang muncul di dashboard.
3. Ganti `WHATSAPP_PHONE_NUMBER_ID` dari ID nomor uji ke ID nomor produksi.
4. Gunakan token operasional dengan akses ke WABA yang benar. Untuk system user, assign aset yang diperlukan dan beri izin `whatsapp_business_messaging` serta `whatsapp_business_management` sesuai operasinya.
5. Jika WABA berubah, periksa kembali subscription app ke WABA tersebut.
6. Redeploy, kirim pesan dari nomor luar, lalu uji balasan dashboard lagi.

### 9.3 Token operasional

Catat pemilik, izin, tanggal pembuatan, dan masa berlaku setiap token di tempat privat. Kode belum memperbarui token otomatis atau memberikan peringatan kedaluwarsa. Gunakan jenis token yang sesuai untuk operasional; periksa masa berlaku yang sebenarnya, lalu perbarui sebelum habis. Setiap token yang diganti di Vercel memerlukan deployment baru.

**Hasil tahap ini:** akun pelanggan tanpa role tester bisa memulai percakapan dan menerima balasan; nomor WhatsApp operasional serta tokennya siap digunakan. Waktu review Meta bergantung pada pemeriksaan akunmu.

## 10. Uji bersama empat anggota sebelum dipakai rutin

Gunakan akun/browser terpisah agar sesinya tidak saling menggantikan.

| Skenario | Langkah | Hasil yang harus terlihat |
| --- | --- | --- |
| Login anggota | Login satu owner dan tiga agent | Semua masuk dengan nama akun masing-masing |
| Pesan masuk | Kirim teks dari akun pelanggan uji di masing-masing kanal | Chat menjadi Aktif. Kanal, isi, dan waktu pesan tetap tampil setelah reload |
| Ambil chat | Agent A mencoba membalas sebelum dan setelah klik **Ambil percakapan** | Balasan baru tersedia setelah chat masuk ke **Ditugaskan ke saya** milik A |
| Cegah balas ganda | Agent B mencoba membalas chat milik A | Pengiriman ditolak dan tidak ada balasan B yang sampai ke pelanggan |
| Lepas penugasan otomatis | A kirim balasan dan tunggu 10 detik | Chat menjadi Pending, keluar dari bucket A, dan dapat diambil B |
| Pesan baru saat jeda | Pelanggan mengirim pesan lagi sebelum jeda berakhir | Chat tetap Aktif dan masih ditangani A |
| Pindah penanggung jawab | A menyerahkan ke B, atau owner melakukan penugasan | B dapat membalas; A tidak dapat membalas selama chat milik B |
| Owner membalas | Owner ingin membalas percakapan milik agent | Owner dapat melepas penugasan, lalu menekan **Ambil percakapan** |
| Catatan | Penanggung jawab/owner menyimpan catatan lalu reload | Catatan tetap tersimpan |
| Status | Ubah menjadi Pending, lalu Selesai | Status berubah dan chat tersedia pada filter sidebar yang sesuai |
| Balasan cepat | Pilih Salam/Portofolio/Penawaran, periksa isi, lalu kirim | Teks yang dipilih diterima pelanggan |
| Catatan Tim | A membuat template dan mengunggah dokumen. B membuka Catatan Tim | B dapat menyalin isi template dan mengunduh lampiran yang sama |
| Dashboard | Buka workspace dengan dua akun CS, lalu logout dari salah satunya. Periksa trafik setelah pesan masuk dan balasan terkirim | Jumlah dan nama CS diperbarui, serta pesan terhitung dalam hari dan channel yang tepat |
| Event berulang | Jika Meta menyediakan redelivery, kirim ulang event pesan yang sama | Tidak ada pesan ganda untuk ID eksternal yang sama |
| Lintas kanal | Uji IG dan WA bergantian setelah konfigurasi terakhir | Kedua kanal menerima dan membalas pesan |
| Logout | Logout lalu coba buka inbox lagi | Pengguna diminta login |

Dalam satu percakapan, gunakan satu penanggung jawab. Empat anggota tidak memerlukan empat deployment atau empat integrasi kanal.

**Selesai setup** bila seluruh pengujian yang relevan lulus, termasuk pesan nyata dari akun luar saat akan melayani pelanggan umum. Kesiapan rilis juga mensyaratkan penyelesaian pekerjaan aplikasi dan matriks pengujian pada implementation plan.

## Ringkasan environment variables

Nama variabel harus sama persis dengan kode. Jangan memberi prefix `NEXT_PUBLIC_` pada nilai rahasia.

| Variabel | Diambil dari | Diperlukan saat |
| --- | --- | --- |
| `DATABASE_URL` | Neon → Connect → branch/database target | Migrasi, akun, login, dan penyimpanan pesan |
| `META_APP_SECRET` | Secret penandatangan webhook kanal/app yang diuji | Memverifikasi POST; perhatikan batas satu secret pada tahap 4 |
| `META_VERIFY_TOKEN` | String acak yang kamu tentukan | Verifikasi GET webhook |
| `META_API_VERSION` | Versi Graph API yang digunakan dan diuji di Meta | Permintaan kirim pesan; konfigurasi awal `v25.0` |
| `INSTAGRAM_ACCOUNT_ID` | ID numerik akun profesional yang dihubungkan | Memfilter webhook dan mengirim balasan Instagram |
| `INSTAGRAM_ACCESS_TOKEN` | Token Business Integration System User dari Unified Login dengan izin pesan | Mengirim balasan Instagram |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp → API Setup/WhatsApp Manager | Memfilter webhook dan mengirim balasan WhatsApp |
| `WHATSAPP_ACCESS_TOKEN` | Token WhatsApp untuk aset yang sesuai | Mengirim balasan WhatsApp |

Untuk pengembangan lokal yang juga mengirim pesan, isi nilai kanal terkait di `.env.local` dan restart `npm run dev`. Webhook Meta tetap diarahkan ke domain publik yang terdaftar; localhost tidak menerima event internet secara langsung.

## Jika ada masalah

Jika tombol **Test** Meta menghasilkan HTTP 200 tetapi DM nyata tidak membuat request baru, periksa konfigurasi akun dan akses pesan. Dari folder project, jalankan:

```powershell
npm run meta:check -- META_APP_ID
```

Ganti `META_APP_ID` dengan App ID dari dashboard Meta. Perintah membaca `.env.local` dan melakukan GET ke Meta untuk memeriksa validitas token, izin `instagram_manage_messages`, akses ke ID akun yang dikonfigurasi, serta subscription app dan field `messages`. Nilai token, secret, dan respons error mentah tidak dicetak. Hasil `pass` pada pemeriksaan API tetap perlu dilengkapi pemeriksaan **Allow access to messages** di akun penerima serta mode/role app. Bila tidak ada koneksi internet, status akan menjadi `error`; itu belum membuktikan konfigurasi Meta salah.

Jika token, app, izin, dan ID akun semuanya `pass`, tetapi `app_subscribed_to_account` atau `messages_subscribed` bernilai `fail`, aktifkan subscription akun:

```powershell
npm run meta:subscribe -- META_APP_ID
```

Perintah ini memeriksa identitas dan akses terlebih dahulu, lalu melakukan POST untuk mengaktifkan field `messages`. Field subscription app yang sudah ada tetap disertakan. Sesudah Meta menerima perubahan, perintah memeriksa ulang hasilnya lewat GET; target hasilnya `enabled_and_verified` dan kedua pemeriksaan subscription bernilai `pass`. Perintah dijalankan di laptop dan langsung mengubah subscription di Meta. Setelah berhasil, kirim DM baru dari akun tester dan periksa Request Logs serta inbox.

Jika hasilnya `accepted_not_verified`, POST sudah diterima Meta tetapi hasil GET belum mengonfirmasi app dan field. Jalankan `meta:check` kembali dan periksa `account_subscription_details`: ringkasan ini hanya menampilkan ID/nama app, field subscription, serta apakah masih ada halaman hasil berikutnya. Daftar kosong menghasilkan `fail`; daftar berisi identitas yang belum cocok atau belum lengkap menghasilkan `unknown`, agar tidak keliru dianggap sebagai subscription yang pasti tidak ada. Jangan mengulang perubahan subscription sebelum membaca hasil pemeriksaan ini.

Di Vercel, pilih **Request Logs** untuk melihat request HTTP. **Runtime Logs** terutama memperlihatkan output aplikasi dan error. Kirim DM nyata setelah membuka tampilan Live untuk membedakannya dari notifikasi contoh tombol Test.

| Gejala | Yang diperiksa |
| --- | --- |
| Halaman awal membuka demo | `DATABASE_URL` belum terbaca; periksa file lokal atau env Production dan deployment terbaru |
| Login lokal berhasil, produksi gagal | Database/branch berbeda, migrasi belum ada di target, atau env Vercel belum diterapkan |
| `relation ... does not exist` | Jalankan migrasi pada database yang benar; script memakai `.env.local` |
| `Kata sandi minimal 12 karakter` | Ulangi pembuatan akun di terminal interaktif dengan password yang memenuhi panjang minimum |
| `Email atau kata sandi salah` | Pastikan email akun internal benar; bila terkunci, tunggu 15 menit; script `user:create` dapat memperbarui password akun yang sama |
| Verify callback gagal | URL/path, HTTPS, verify token persis, env sudah Redeploy, dan Deployment Protection tidak menghalangi Meta |
| POST webhook `403 Invalid signature` | Secret penandatangan salah/tidak terbaca; cek kebutuhan secret per produk. Verify GET tidak membuktikan signature benar |
| POST webhook 200 tetapi inbox kosong | Payload tidak berisi event pesan yang diproses, payload memakai ID contoh, ID akun/nomor tidak cocok, atau filter inbox menyembunyikan chat |
| DM/WA nyata tidak memicu POST | Field `messages`, subscription akun/WABA, izin token, mode akses app, role tester, serta pengaturan akses pesan |
| Pesan masuk ada, balasan gagal | Access token, izin, account/phone ID, versi API, jendela pesan, dan pesan error Meta di dashboard |
| WA menolak karena 24 jam padahal pesan pertama baru diterima | Periksa `last_inbound_at` percakapan pada database uji; temuan F01 pada implementation plan dapat memengaruhi metadata pesan pertama |
| `Percakapan sedang ditangani anggota lain` | Penanggung jawab atau owner perlu memindahkan penugasan sebelum anggota lain membalas |
| Pesan masuk baru tampak beberapa saat kemudian | UI polling tiap lima detik; cek juga delivery Meta, cold start, dan error di Vercel Logs |
| Foto hanya tampil sebagai penanda | Sesuai versi saat ini: lampiran belum diunduh atau ditampilkan |

Gunakan Vercel **Logs** untuk melihat status request `/api/webhooks/meta`. HTTP 403 berarti verifikasi signature ditolak; HTTP 5xx membutuhkan pemeriksaan server/database. Jangan menyalin token atau connection string ke laporan error.

## Batas versi yang masih berlaku setelah setup

- Pengiriman melalui dashboard baru berupa teks, maksimal 1.000 karakter per pesan.
- Lampiran masuk ditandai, belum dapat dilihat atau diunduh dari inbox.
- Balasan teks WhatsApp dibatasi kode pada 24 jam sejak pesan masuk terakhir; dashboard belum mengirim template.
- Inbox diperbarui dengan polling lima detik.
- Riwayat sebelum webhook aktif tidak diimpor otomatis.
- UI menampilkan maksimal 300 percakapan terakhir dan 500 pesan per percakapan.
- Pengelolaan anggota melalui script; OAuth sambung akun, pembaruan token otomatis, dan dukungan beberapa secret belum tersedia.

## Rujukan

Langkah aplikasi dan perintah bersumber dari `package.json`, `.env.example`, script migrasi/pembuatan pengguna, schema SQL, serta handler autentikasi, pengiriman, dan webhook di repository ini. Untuk platform eksternal, cocokkan pilihan yang muncul pada akunmu dengan dokumentasi berikut:

- [Meta: Instagram API with Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/)
- [Meta: Get started with Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started)
- [Meta: Set up Instagram Webhooks](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup)
- [Meta: Instagram Webhooks](https://developers.facebook.com/docs/instagram-platform/webhooks/)
- [Meta: koleksi resmi WhatsApp Cloud API, token dan subscription WABA](https://www.postman.com/meta/whatsapp-business-platform/documentation/wlk6lh4/whatsapp-cloud-api?entity=request-13382743-d0e227d1-e520-4b12-a8f6-32657a52d26e)
- [Meta: contoh pesan pengujian WhatsApp](https://www.postman.com/meta/whatsapp-business-platform/documentation/wlk6lh4/whatsapp-cloud-api?entity=folder-13382743-148258e1-3240-4eed-8a78-049bb1d1fe25)
- [Neon: mendapatkan connection string](https://neon.com/docs/connect/connect-from-any-app)
- [Vercel: environment variables dan penerapan pada deployment baru](https://vercel.com/docs/environment-variables)
- [Vercel: Deployment Protection](https://vercel.com/docs/deployment-protection)
