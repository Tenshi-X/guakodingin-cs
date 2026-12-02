# Implementation Plan — Guakodingin CS

Tanggal: 30 Oktober 2026 (WIB)  
Baseline: commit `047b9d3`  
Status: rencana implementasi; perubahan aplikasi dan deployment belum dilakukan.

## 1. Sasaran dan batas rilis

Menjadikan shared inbox yang sudah ada siap dipakai empat anggota Guakodingin untuk menerima dan membalas pesan pelanggan dari satu akun Instagram dan satu nomor WhatsApp.

Rilis pertama dinyatakan selesai setelah kedua kanal melewati pengujian dari akun pelanggan, empat anggota dapat bekerja bersamaan, dan kegagalan pengiriman tidak menyebabkan pengiriman ulang tanpa kepastian.

Arsitektur dasar tetap Next.js, Neon PostgreSQL, Vercel, dan API resmi Meta. Pertahankan tampilan yang sudah ada sambil memperbaiki perilaku chat. Pengiriman teks menjadi ruang lingkup rilis pertama. Lampiran, notifikasi di luar aplikasi, dan template WhatsApp masuk pengembangan berikutnya. Ini adalah inbox internal untuk akun milik sendiri; onboarding banyak bisnis belum masuk ruang lingkup.

## 2. Dasar analisis

| Bagian | Bukti saat pemeriksaan | Implikasi |
| --- | --- | --- |
| Aplikasi | Login, sesi, inbox, penugasan, catatan, balasan cepat, dan adapter Meta sudah tersedia | Pekerjaan berfokus pada stabilisasi dan integrasi |
| Neon | `DATABASE_URL` lokal terisi, tetapi percobaan koneksi belum berhasil diverifikasi | Belum dapat menyimpulkan tabel atau akun produksi sudah tersedia; kegagalan juga dapat berasal dari lingkungan pemeriksaan |
| Meta | App secret, verify token, ID WA/IG, serta token WA/IG lokal masih kosong | Integrasi nyata belum dapat diuji dari konfigurasi lokal; konfigurasi produksi belum diperiksa |
| Kualitas statis | `npm run lint` dan `npm run typecheck` lolos pada pemeriksaan sebelumnya di sesi ini | Belum membuktikan alur database, build produksi, atau pengiriman pesan berjalan |
| Pengujian | Belum ada script pengujian otomatis dalam `package.json` | Perlu regresi untuk jalur pesan dan penggunaan bersamaan |

Temuan berikut berasal dari pembacaan kode. Kasus database dan Meta masih perlu direproduksi dalam lingkungan uji sebelum hasil runtime dinyatakan terkonfirmasi.

| ID | Prioritas | Temuan dan dampak | Lokasi |
| --- | --- | --- | --- |
| F01 | P0 | CTE membuat atau memperbarui percakapan lalu statement utama kembali memperbarui baris yang sama. Pembaruan metadata pesan pertama berisiko tidak terjadi; `last_inbound_at` yang kosong juga dapat memblokir balasan WA | `src/lib/inbox.ts`, fungsi `ingestMessage` |
| F02 | P0 | Satu blok `try/catch` mencakup pengiriman Meta dan penyimpanan sesudahnya. Pesan yang sudah diterima Meta bisa ditandai gagal jika update database gagal. Tidak ada kunci idempotensi permintaan kirim | `src/app/api/conversations/[id]/send/route.ts` |
| F03 | P0 | Status webhook menimpa status tanpa memeriksa urutan; event awal hilang jika ID pesan belum tersimpan | `src/app/api/webhooks/meta/route.ts` |
| F04 | P0 | Respons fetch percakapan lama selalu memanggil `setMessages`. Saat pindah chat dengan jaringan lambat, isi chat lama dapat tampil di bawah nama kontak baru | `src/components/inbox-app.tsx`, `refreshThread` dan `selectThread` |
| F05 | P1 | Efek sinkronisasi catatan mengganti draft dan mengakhiri mode edit saat catatan server berubah | `src/components/inbox-app.tsx`, efek `notesDraft` |
| F06 | P1 | Mark-read hanya dipanggil saat memilih chat. Chat yang otomatis dipilih dan pesan baru pada chat terbuka dapat tetap dianggap belum dibaca | `src/components/inbox-app.tsx`, `selectThread` |
| F07 | P1 | Daftar 300 percakapan dan hingga 500 pesan dimuat ulang setiap lima detik; pencarian hanya memfilter daftar yang sudah dimuat | `src/lib/inbox.ts`, `src/app/api/inbox/route.ts`, `src/components/inbox-app.tsx` |
| F08 | P0 | Migrasi belum memiliki catatan versi dan memecah SQL memakai `split(';')`; cara ini tidak cocok untuk body fungsi PostgreSQL yang berisi beberapa statement | `scripts/migrate.mjs`, `db/schema.sql` |
| F09 | P0 | Pengiriman Meta belum memiliki timeout eksplisit, validasi ID pada respons sukses, atau pemisahan kegagalan definitif dan hasil yang belum pasti. Pengecekan jendela pesan lokal baru mencakup WA | `src/lib/meta.ts`, route pengiriman |

P0 wajib diselesaikan sebelum pilot dengan pelanggan. P1 wajib diselesaikan sebelum pemakaian rutin tim. F01 disimpulkan dari pola SQL dan aturan snapshot PostgreSQL; tambahkan reproduksi sebagai pengujian pertama [S1].

## 3. Urutan pengerjaan

| Tahap | Hasil | Ketergantungan | Estimasi usaha pengembangan |
| --- | --- | --- | --- |
| A | Database uji, migrasi, dan akun siap | Akses Neon dan daftar anggota | 0,5–1 hari |
| B | Jalur pesan masuk/keluar konsisten | A | 2–3 hari |
| C | UI aman dipakai bergantian dan bersamaan | Kontrak API B | 1–2 hari |
| D | Instagram dan WhatsApp tersambung | B, C, akses Meta dan Vercel | 1–2 hari aktif |
| E | Pilot empat anggota dan rilis | A–D | 1–2 hari termasuk observasi |

Perkiraan total: 5,5–10 hari kerja aktif untuk cakupan rilis ini. Waktu menunggu penyediaan akses, pemeriksaan akun, atau persetujuan Meta berada di luar estimasi. Persiapan akun Meta dapat berjalan sejak tahap A; pengiriman uji nyata menunggu B dan C selesai.

### Tahap A — Database dan konfigurasi dasar

**A1. Verifikasi lingkungan dan buat pemisahan data uji.**

- Periksa koneksi Neon, keberadaan lima tabel dasar, dan jumlah akun tanpa mencetak connection string atau token.
- Gunakan branch/database uji terpisah. Pastikan aplikasi lokal dan pengujian tidak menulis ke database pelanggan.
- Periksa konfigurasi deployment Vercel secara terpisah dari `.env.local`; jangan menganggap keduanya sama.
- Tambahkan `scripts/check-config.mjs` untuk melaporkan konfigurasi terisi/kosong dan hasil pemeriksaan database. Status koneksi Meta harus dibedakan dari sekadar keberadaan token.
- Buat satu owner dan tiga agent menggunakan nama/email sebenarnya. Pemeriksaan akun mendahului pembuatan karena script sekarang melakukan upsert dan dapat mengganti password akun yang sudah ada.

**A2. Siapkan migrasi berversi sebelum mengubah alur database.**

- Tambahkan `schema_migrations` dengan versi, checksum, dan waktu penerapan; simpan perubahan dalam `db/migrations/`.
- Rekam baseline hanya setelah kesesuaian skema lama diperiksa.
- Ubah runner agar mengeksekusi setiap file migrasi utuh. Gunakan satu statement SQL per file, termasuk body fungsi lengkap, sehingga tidak perlu memecah teks dengan titik koma.
- Terapkan migrasi dan pencatatan versinya secara atomik memakai transaksi yang didukung driver. Batasi satu pelaksana migrasi pada satu waktu.
- Perubahan awal bersifat tambahan. Latih penerapan ulang dan pemulihan pada database uji sebelum produksi.

**Kriteria selesai:** database uji dapat diakses, migrasi pertama dan pengulangan migrasi lolos, empat akun dapat login/logout, dan tanpa sesi seluruh API inbox menolak akses.

### Tahap B — Keandalan pesan

**B1. Perbaiki ingestion pesan masuk — F01.**

- Buat fungsi PostgreSQL `ingest_meta_message(...)` berisi statement berurutan dalam satu transaksi; panggil dari `src/lib/inbox.ts` melalui driver HTTP yang sudah dipakai.
- Urutan internal: upsert kontak, dapatkan/buat percakapan, insert pesan dengan deduplikasi ID eksternal, lalu update metadata hanya jika pesan benar-benar baru.
- Untuk percakapan baru, pastikan preview, `last_inbound_at`, `last_message_at`, status terbuka, dan unread langsung terisi.
- Hindari memodifikasi baris percakapan dua kali dalam satu statement CTE. Kunci baris percakapan selama pembaruan untuk menangani dua webhook bersamaan.
- Event lama tidak boleh memundurkan waktu/preview pesan terbaru. Definisikan urutan deterministik untuk timestamp yang sama.
- Webhook hanya mengembalikan sukses setelah penyimpanan berhasil. Kegagalan database menghasilkan respons gagal yang dapat dicoba kembali oleh pengirim; jangan mengandalkan pekerjaan latar yang tidak tahan restart.

**B2. Pisahkan pengiriman, penerimaan oleh Meta, dan status delivery — F02/F09.**

- Tambahkan `client_request_id` dan unique constraint yang mencakup percakapan, pengirim, dan request ID. UI mempertahankan ID yang sama untuk pengulangan permintaan logis yang sama.
- Reservasi pesan keluar dan pemeriksaan hak membalas dilakukan atomik. Permintaan duplikat mengembalikan pesan yang sudah ada, tanpa memanggil Meta lagi.
- Periksa keberadaan percakapan, kepemilikan, konfigurasi kanal, dan kelayakan jendela pesan sebelum membuat perubahan status/penugasan yang tidak diperlukan.
- Terapkan timeout panggilan Meta yang berada di bawah batas waktu route deployment. Angka akhirnya mengikuti konfigurasi Vercel yang diperiksa pada tahap D.
- Validasi bahwa respons sukses berisi ID pesan. Respons ambigu, timeout setelah dispatch, atau kegagalan penyimpanan setelah Meta menerima pesan menjadi status `unknown` dengan label UI "Status pengiriman belum pasti".
- Bedakan penolakan definitif dari Meta dengan kegagalan transport. Kirim ulang hanya ditawarkan untuk kegagalan yang sudah pasti; hasil `unknown` tidak dikirim ulang otomatis.
- Simpan ID pesan Meta segera setelah tersedia. Jika penyimpanan sesudahnya gagal, jangan mengubah klaim bahwa Meta sudah menerima pesan menjadi "gagal terkirim".
- Terapkan aturan jendela pesan pada server dan UI untuk kedua kanal berdasarkan dokumentasi/izin yang benar-benar berlaku. Untuk IG, mulai dengan batas konservatif 24 jam sebagai keputusan implementasi yang perlu dikonfirmasi saat onboarding; jangan mengaktifkan pengecualian Human Agent tanpa izin yang sesuai.
- Kembalikan error terstruktur agar UI dapat menjelaskan token tidak valid, jendela berakhir, konflik penugasan, dan masalah jaringan.

Kunci idempotensi mencegah pengulangan permintaan dalam aplikasi. Kunci ini tidak menjamin exactly-once delivery pada batas jaringan Meta; status `unknown` tetap diperlukan.

**B3. Kelola webhook status yang tidak berurutan — F03.**

- Pisahkan pemroses status dari parser webhook agar bisa diuji.
- Gunakan transisi normal `sent -> delivered -> read`. Event `sent` yang terlambat tidak boleh menimpa `read`; kegagalan juga tidak boleh menurunkan pesan yang sudah terbukti delivered/read.
- Simpan status yang datang sebelum pesan terhubung ke ID eksternal dalam tabel `provider_status_events`. Deduplicasikan event menggunakan identitas provider, status, dan timestamp yang tersedia.
- Saat ID eksternal tersimpan, cocokkan dan terapkan event tertunda. Siapkan pemeriksaan ulang terjadwal atau perintah operasional untuk event yang belum cocok; jangan hanya mengandalkan datangnya webhook berikutnya.
- Simpan kode kegagalan dan waktu status seperlunya, tanpa menyimpan token atau seluruh payload pelanggan ke log.
- Pertahankan verifikasi signature, penyaringan akun tujuan, dan pengabaian echo Instagram yang sudah ada.

**B4. Tambahkan regresi yang menguji perilaku.**

- Buat adapter Meta yang dapat diganti mock dan pengujian integrasi dengan PostgreSQL uji sebenarnya untuk ingestion dan deduplikasi.
- Tambahkan script `npm run test` dan `npm run test:integration`. Jalur integrasi wajib memverifikasi bahwa targetnya database uji.
- Jangan menggunakan mock SQL sebagai bukti bahwa F01 selesai; masalah tersebut bergantung pada perilaku PostgreSQL.

**Kriteria selesai:** seluruh kasus P0 pada matriks pengujian lolos. Tahap ini dapat diselesaikan dengan mock Meta meskipun kredensial akun belum tersedia.

### Tahap C — Pengalaman operator dan efisiensi

**C1. Jaga kecocokan kontak, pesan, dan draft — F04/F05.**

- Batalkan fetch sebelumnya dengan `AbortController` dan gunakan request ID/selected conversation guard agar hanya respons aktif diterapkan.
- Simpan hasil menurut ID percakapan; saat pindah chat tampilkan loading chat tujuan sampai datanya siap.
- Simpan draft pesan dan catatan per percakapan. Respons kirim chat A tidak boleh menghapus draft chat B.
- Tampilkan pesan keluar dengan status pending segera setelah pengguna mengirim. Setelah kegagalan pasti, isi pesan tetap dapat diedit/dikirim ulang.
- Sinkronisasi catatan hanya mengganti draft yang belum diedit. Konflik catatan menampilkan pilihan yang jelas; gunakan versi atau `updated_at` agar tidak menimpa perubahan anggota lain tanpa diketahui.
- Gulir otomatis hanya ketika pengguna berada dekat pesan terbaru atau baru mengirim pesan. Saat membaca riwayat, tampilkan indikator pesan baru.

**C2. Selesaikan perilaku tim — F06.**

- Pertahankan semantik unread bersama per percakapan sesuai model sekarang. Membaca oleh satu anggota menandai pesan tersebut sudah dibaca untuk tim.
- Mark-read mengacu pada batas pesan yang sudah benar-benar ditampilkan agar pesan yang datang setelahnya tidak ikut terhapus dari hitungan.
- Terapkan aturan penugasan yang sama pada tombol dan server. Dua agen yang mengambil chat bersamaan hanya menghasilkan satu pemilik.
- Catat pengiriman yang sudah berjalan sebagai tindakan agen awal; perpindahan penanggung jawab berlaku untuk pengiriman berikutnya. UI menunjukkan jika ada kiriman yang masih diproses.
- Ambil jumlah anggota dari data sebenarnya; tombol tim harus memiliki fungsi jelas sebelum rilis atau dihilangkan jika belum tersedia.

**C3. Kurangi permintaan yang tidak perlu — F07.**

- Gunakan satu pemuatan awal, lalu pembaruan bertahap untuk pesan baru dan perubahan status. Perubahan status pesan lama harus ikut terambil; cursor tidak cukup hanya berdasarkan waktu pembuatan pesan.
- Pindahkan pencarian, filter kanal/status, dan pagination percakapan ke server agar data di luar 300 percakapan awal dapat ditemukan.
- Gunakan cursor stabil `(created_at, id)` untuk riwayat pesan dan mekanisme versi/perubahan untuk sinkronisasi status.
- Pisahkan daftar anggota yang jarang berubah dari polling inbox.
- Hentikan polling tab tersembunyi, cegah request tumpang tindih, gunakan backoff ketika gagal, dan refresh saat tab kembali aktif.
- Ukur waktu API dan query pada deployment sebelum menentukan apakah perlu perubahan infrastruktur. Pilih region aplikasi dan database yang berdekatan bila tersedia.

Dengan implementasi sekarang, empat operator yang masing-masing membuka satu chat memicu sekitar 96 request polling API per menit: dua endpoint x 12 polling x empat operator. Ini perhitungan dari kode, bukan pengukuran trafik atau latensi produksi. Penghematan dinilai terhadap baseline ini pada pola pemakaian yang sama.

**Kriteria selesai:** pergantian chat cepat tidak mencampur pesan, draft/catatan bertahan saat polling, konflik tim dijelaskan, riwayat dapat dimuat bertahap, dan hasil uji desktop/ponsel diterima empat operator.

### Tahap D — Aktivasi kanal dan deployment

**D1. Instagram sebagai kanal pertama.**

- Pastikan akun Guakodingin adalah akun profesional dan pengelola memiliki akses yang diperlukan [S3].
- Konfigurasikan Instagram API with Instagram Login, ID akun, token, app secret, verify token, dan subscription webhook yang sesuai.
- Periksa jenis app/use case di dashboard Meta. Jangan menganggap satu app pasti menyediakan kedua produk; bila harus terpisah, gunakan callback/config secret per app.
- Bedakan pengujian akun berperan/tester dari akses produksi. Pastikan kebutuhan App Review/tingkat akses berdasarkan akun yang dilayani, dan uji pesan dari akun pelanggan di luar peran developer sebelum kanal dinyatakan siap.
- Lengkapi URL kebijakan privasi atau penghapusan data jika diwajibkan pada konfigurasi akun yang dipilih.
- Simpan token di sisi server. Dokumentasikan masa berlaku, cara memperbarui, dan penanggung jawabnya.

**D2. WhatsApp setelah alur Instagram lolos.**

- Siapkan business portfolio, WhatsApp Business Account, nomor, phone number ID, dan token yang sesuai [S4].
- Mulai dari nomor pengujian. Untuk nomor bisnis yang sekarang, periksa kelayakan jalur migrasi/coexistence terlebih dahulu dan dokumentasikan dampaknya pada penggunaan aplikasi WA serta sinkronisasi pesan.
- Gunakan hanya jalur yang sudah diuji pada akun tersebut; dukungan coexistence dan echo/history tambahan tidak diasumsikan tersedia dalam kode sekarang.
- Aktifkan webhook pesan/status, lalu uji pesan masuk dan balasan dari nomor pelanggan yang diizinkan pada mode pengujian.
- Sebelum dipakai pelanggan umum, konfirmasi kesiapan nomor/akses produksi dan biaya yang berlaku pada konfigurasi Meta yang dipilih. Balasan template di luar jendela layanan belum masuk rilis ini.

**D3. Deployment yang dapat diperiksa.**

- Isi environment variables di deployment yang tepat, tetapkan versi Graph API yang sudah diuji, lalu build dan deploy.
- Gunakan domain HTTPS stabil untuk `/api/webhooks/meta`. Pastikan endpoint webhook dapat diakses Meta tanpa intersepsi login/proteksi preview; akses inbox tetap memerlukan sesi.
- Jalankan migrasi produksi satu kali dari alur terkontrol setelah snapshot/pemulihan tersedia, kemudian verifikasi versi skema.
- Uji login, signature webhook, kedua kanal, status delivery WA, serta tampilan ponsel pada hasil deployment yang sama.
- Catat versi aplikasi/skema, hasil uji, dan cara kembali ke versi aplikasi sebelumnya. Rollback kode harus memperhatikan kompatibilitas skema tambahan.

**Kriteria selesai:** pesan pelanggan nyata pada kedua kanal tersimpan dan dapat dibalas dari dashboard; status yang didukung kanal tampil benar; tidak ada ketergantungan pada URL preview atau token pengujian sementara.

### Tahap E — Pilot tim dan operasional

- Uji empat sesi berbeda untuk mengambil, memindahkan, membalas, menunggu, menutup, dan membuka kembali chat.
- Jalankan pilot 1–2 hari pada trafik terbatas. Pantau pesan masuk/keluar gagal, status `unknown`, event belum cocok, dan latensi API.
- Tetapkan pemilik pemantauan token, pemeriksaan chat yang belum ditangani, dan penanganan kegagalan kanal.
- Buat `docs/OPERATIONS.md` untuk setup anggota, perpanjangan token, pemeriksaan webhook, pemulihan database, serta tindakan ketika pengiriman belum pasti.
- Tambahkan pemeriksaan akses owner/agent dan penanganan error database yang dapat dipahami operator. Log cukup berisi correlation ID, ID internal pesan, kanal, durasi, dan kode error.
- Otomatiskan lint, typecheck, pengujian inti, serta build di CI. Integrasi database memakai lingkungan uji terpisah.

**Kriteria selesai:** seluruh matriks wajib lolos, tidak ada masalah P0/P1 yang menghalangi kerja tim, dan satu anggota selain pengembang dapat mengikuti panduan operasional.

## 4. Perubahan skema yang direncanakan

| Objek | Perubahan | Tujuan |
| --- | --- | --- |
| `schema_migrations` | Tabel versi, checksum, waktu penerapan | Migrasi dapat ditelusuri dan tidak diterapkan dua kali |
| `ingest_meta_message(...)` | Fungsi transaksi pesan masuk | Memperbaiki F01 dan deduplikasi bersamaan |
| `messages` | `client_request_id`, unique constraint, dukungan status `unknown`, waktu pembaruan dan detail error seperlunya | Idempotensi aplikasi dan pemisahan hasil pengiriman |
| `provider_status_events` | ID provider, kanal, status, waktu provider/penerimaan, penanda penerapan, kunci deduplikasi | Menangani status awal dan tidak berurutan |
| `conversations` | Penanda pesan terbaca dan versi perubahan yang dipakai API | Mark-read tanpa menghapus pesan baru serta konflik catatan |
| Indeks | Sesuaikan dengan query pagination, perubahan status, dan event belum cocok | Mempercepat pola akses yang benar-benar digunakan |

Jenis kolom dan backfill difinalkan melalui migrasi setelah skema aktual diverifikasi. Data lama tetap valid; jangan menambahkan constraint wajib sebelum backfill selesai. Pembaruan status menggunakan aturan bisnis, bukan sekadar membandingkan angka urutan.

## 5. Matriks pengujian wajib

| Kasus | Hasil yang diharapkan | Lingkungan |
| --- | --- | --- |
| Pesan pertama kontak baru | Satu kontak/percakapan/pesan; preview dan `last_inbound_at` terisi; unread 1 | PostgreSQL uji |
| Pesan berikutnya pada kontak lama | Metadata terbarui dan unread naik tepat satu | PostgreSQL uji |
| Webhook identik dikirim ulang dan bersamaan | Satu pesan; unread tidak bertambah lagi | PostgreSQL uji |
| Pesan lama datang setelah pesan baru | Preview/waktu terbaru tidak mundur | PostgreSQL uji |
| Dua agen mengambil percakapan bersamaan | Satu menang; lainnya mendapat konflik yang jelas | Integrasi API |
| Request kirim dengan ID sama diulang | Tidak ada panggilan kirim Meta kedua | API + mock Meta |
| Meta menerima; update database gagal | Tidak dinyatakan gagal definitif; tidak otomatis dikirim ulang | Injeksi kegagalan |
| Timeout setelah dispatch | Status belum pasti; tidak ada retry otomatis | API + mock Meta |
| Respons HTTP sukses tanpa ID pesan | Tidak dianggap sukses terkonfirmasi | API + mock Meta |
| Status `read`, lalu `sent` terlambat | Tetap `read` | Integrasi webhook |
| Status tiba sebelum ID eksternal tersimpan | Disimpan, dicocokkan, dan diterapkan setelah ID tersedia | Integrasi webhook |
| Signature salah dan akun tujuan berbeda | Tidak ada perubahan data | Integrasi webhook |
| Jendela layanan berakhir | Server menolak sesuai aturan kanal; UI memberi penjelasan | API + uji batas waktu |
| Pindah chat A ke B; respons A terlambat | Header dan pesan tetap milik B | Browser dengan jaringan lambat |
| Mengirim A lalu menulis draft B | Hasil kirim A tidak menghapus draft B | Browser |
| Edit catatan saat polling dan edit anggota lain | Draft lokal tetap ada; konflik dijelaskan | Dua sesi browser |
| Pesan datang bersamaan dengan mark-read | Pesan yang belum ditampilkan tetap unread | API + browser |
| Lebih dari 300 percakapan/500 pesan | Pencarian dan muat riwayat tetap menjangkau data lama | Data sintetis uji |
| Empat akun bekerja bersamaan | Penugasan dan status konsisten antar sesi | Staging |
| DM IG dan pesan WA dari pelanggan | Masuk ke dashboard; balasan diterima kontak yang benar | Akun Meta nyata |
| Sesi habis/logout dan role agent | Akses sesuai sesi/peran; token tidak tampil di klien | Integrasi auth |
| Lint, typecheck, test, dan build | Semua pemeriksaan lolos pada versi rilis | Lokal/CI |

## 6. Akses dan pembagian tanggung jawab

| Kebutuhan | Dari pemilik project | Pekerjaan implementasi |
| --- | --- | --- |
| Neon | Akses project dan izin membuat lingkungan uji | Verifikasi skema, migrasi, pengujian, pemulihan |
| Anggota tim | Empat nama/email dan pilihan owner | Pembuatan akun dan uji peran |
| Instagram/Meta | Pengelola akun, persetujuan izin saat login, dan data verifikasi jika diminta Meta | Adapter, webhook, konfigurasi, uji kirim/terima |
| WhatsApp | Nomor pilihan, akses OTP, keputusan penggunaan nomor aktif setelah dampaknya jelas | Pengujian Cloud API dan jalur nomor yang didukung |
| Vercel | Akses project dan domain produksi yang digunakan | Environment, build, deployment, pemeriksaan log |

Password akun sosial tidak perlu dimasukkan ke dokumen ini. Tindakan login/OTP/persetujuan dilakukan pemilik melalui layanan terkait. Ketersediaan token lokal yang kosong tidak membuktikan akun Meta belum dibuat.

## 7. Paket implementasi dan batas selesai

| Paket | Isi | Selesai ketika |
| --- | --- | --- |
| 1 | A1, A2, B1 dan pengujian reproduksi | Pesan pertama, pesan berikutnya, dan deduplikasi terbukti benar di PostgreSQL |
| 2 | B2–B4 | Pengiriman berulang, timeout, kegagalan penyimpanan, dan urutan status ditangani |
| 3 | C1–C3 | Operator dapat berpindah chat, menyimpan draft/catatan, serta mencari riwayat tanpa inkonsistensi |
| 4 | D1–D3 | Kedua kanal terhubung dan deployment lulus uji nyata |
| 5 | E | Pilot empat anggota selesai dan panduan operasional tersedia |

Mulai dari paket 1. Sambil menunggu akses Neon, pengembang tetap dapat menyiapkan migrasi, fixture webhook, kontrak adapter, dan pengujian unit; verifikasi PostgreSQL tetap menjadi syarat paket 1 selesai. Paket 4 menunggu akses dan izin akun yang sesuai.

## 8. Pengembangan setelah rilis pertama

| Urutan | Fitur | Ketergantungan/kriteria manfaat |
| --- | --- | --- |
| 1 | Tampilkan dan kirim gambar/dokumen | Alur teks stabil; desain akses file, batas ukuran, dan masa simpan tersedia |
| 2 | Notifikasi browser dan indikator chat baru | Peristiwa pesan baru bisa dibedakan dari polling ulang; tidak mengirim notifikasi ganda |
| 3 | Pengelolaan balasan cepat dan profil kontak | Tim sudah memiliki jawaban standar dan kebutuhan pencarian kontak |
| 4 | Template WhatsApp dari dashboard | Template disetujui Meta, biaya/aturan dikonfirmasi, dan kebutuhan follow-up terbukti |
| 5 | Ringkasan operasional tim | Definisi waktu respons, antrean belum ditangani, dan audit tindakan disepakati |

Pertimbangkan antrean/worker terpisah atau pembaruan realtime setelah pengukuran menunjukkan proses sinkron atau polling tidak lagi memadai. Keputusan infrastruktur mengikuti kebutuhan yang terukur.

## 9. Referensi

- [S1 — PostgreSQL: Data-Modifying Statements in WITH](https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-MODIFYING): dasar analisis snapshot dan pembaruan baris yang sama pada F01.
- [S2 — Neon serverless driver](https://neon.com/docs/serverless/serverless-driver): pilihan HTTP, transaksi noninteraktif, dan perbedaan dengan transaksi interaktif. Pemakaian fungsi PostgreSQL menghindari asumsi callback transaksi interaktif pada `neon()`.
- [S3 — Meta: Instagram API collection](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-fdf7020f-3cd0-4a5d-859b-66fb856b80b6): akun profesional, izin messaging, dan awal percakapan oleh pengguna.
- [S4 — Meta: WhatsApp Cloud API collection](https://www.postman.com/meta/whatsapp-business-platform/documentation/wlk6lh4/whatsapp-cloud-api?entity=request-13382743-9dbec0ce-30d4-4df2-b188-674b7d8da2d9): kebutuhan aset bisnis, nomor, dan token.
- Bukti implementasi: `README.md`, `package.json`, `db/schema.sql`, `scripts/`, `src/lib/`, route API, dan `src/components/inbox-app.tsx` pada baseline di atas.

Dokumentasi PostgreSQL dan Neon diperiksa pada 30 Oktober 2026. Rincian akses produksi, jendela pesan, token, konfigurasi app Meta, biaya, dan jalur nomor WhatsApp wajib dikonfirmasi kembali di akun yang dipilih pada tahap D; dokumen ini tidak menyatakan pengaturan tersebut sudah aktif.
