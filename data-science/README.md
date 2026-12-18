# Tabuh Ngopi | Analisis pesanan GrabFood

Buka folder yang berisi `package.json` di VS Code. Gunakan Node.js 24.2 atau lebih baru.
Semua data merupakan simulasi. Analisis lokal hanya memakai modul bawaan Node.js.

## Mulai dari sini

1. Buka [analisis.mjs](analisis.mjs) untuk melihat alur dari pesanan sampai ringkasan penjualan.
2. Buka [proses.mjs](proses.mjs) untuk memeriksa pesanan yang ditahan atau terulang.
3. Bandingkan [data sumber](data/simulasi.json) dengan [hasil analisis](output/hasil.json).
4. Baca [laporan tim](docs/Laporan-Syahril.md) untuk hasil uji PostgreSQL serta batas interpretasi.

## Jalankan dari terminal

Dari root backend, jalankan `npm run test:data` lalu `npm run analyze`. Untuk perintah di tabel ini, masuk dahulu dengan `cd data-science`.

| Perintah | Hasil |
| --- | --- |
| `node analisis.mjs` | Memperbarui `output/hasil.json` dan `output/detail.json` |
| `node proses.mjs data/simulasi.json` | Membuat folder hasil validasi baru untuk 60 pesanan |
| `node proses.mjs` | Memeriksa tujuh contoh latihan di `data/contoh.json` |
| `node --test` | Menjalankan 29 tes lokal, termasuk penerusan menuID |

## Panduan kode

| File | Tanggung jawab |
| --- | --- |
| [orderNormalizer.js](src/services/orderNormalizer.js) | Validasi nilai, ubah status ke huruf kapital dan hitung jam WIB |
| [menuMapping.js](src/services/menuMapping.js) | Periksa merchant, harga, kode dan nama menu |
| [salesSummary.js](src/services/salesSummary.js) | Hitung unit per menu, subtotal, ongkir dan promo untuk pesanan selesai |
| [json.js](src/json.js) | Baca dan tulis JSON |
| [Pemetaan data](docs/pemetaan.md) | Hubungan kolom API dengan PostgreSQL dan versi sumber |

Nomor pada hasil validasi mengikuti posisi pesanan mulai dari 1. Lihat `tinjau` untuk
kesalahan data mentah, `berulang` untuk salinan identik, dan `cek` untuk masalah
yang ditemukan saat membandingkan harga dan katalog. Gunakan satu merchant per file.

## Pengujian database dan usulan perubahan

Buka [cek-postgres.sql](sql/cek-postgres.sql) lewat Query Tool baru di database latihan
PostgreSQL 18. Jalankan seluruh skrip. Skrip memakai tabel sementara dan mengakhiri
transaksi dengan ROLLBACK; jangan gunakan skrip ini untuk menyimpan data aplikasi.
Definisi tabel permanen aplikasi berada di [migrations/001_initial_schema.sql](sql/migrations/001_initial_schema.sql).
Jalankan `npm run db:migrate` dari root backend untuk menerapkannya. Migrasi dilacak
di tabel `schema_migrations`; backend tidak membuat atau mengubah tabel secara otomatis
saat menerima request. Skema permanen memakai kolom yang sama dengan kontrak analisis
merchant, menu, pesanan, item, sesi chat, pesan, dan riwayat status.

Muat katalog merchant sebelum menyimpan pesanan. Jika menuID tidak tersedia, simulator lama menyertakan kode menu dalam grabItemID. Backend memeriksa kecocokan nama dan kode pada katalog merchant tersebut. Periksa bahwa `menu_id` terisi dan `source_item_id` tetap menyimpan ID baris asli. Data lama tidak dimigrasikan otomatis.
