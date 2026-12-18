# Tabuh Ngopi | Hasil uji data pesanan GrabFood
**A26-CS230 · Syahril Gufron · Data Science · 17 Desember 2026**

## Keputusan yang dibutuhkan

Usulan untuk tim backend adalah menambahkan `menuID` pada setiap item simulator dan memakai nilai itu saat mencari `menu_items.external_menu_id` untuk merchant yang sama. Pertahankan `id` sebagai `order_items.source_item_id`. Skema delapan tabel saat ini sudah cukup untuk perubahan ini.

## Hasil pengujian

| Pemeriksaan | Hasil lokal |
|---|---|
| Validasi, normalisasi, analisis | 29 dari 29 tes Node.js lulus, termasuk penerusan menuID pada revisi |
| Pesanan dan detail | 60 ID unik, 120 baris item, 11 menu katalog |
| Pencarian katalog dengan id saat ini | 0 dari 120 detail terhubung |
| Pencarian dengan menuID dari generator yang diubah | 120 dari 120 terhubung |
| Cek kuantitas × harga terhadap subtotal dan total setelah ongkir serta promo | 0 dari 60 pesanan berselisih |
| Simpan ulang satu kumpulan yang sama secara berurutan | Tetap 60 pesanan, 120 detail dan 60 riwayat awal |
| Ubah satu pesanan dari ACCEPTED ke PROCESSING | Riwayat menjadi 61 |

**Penyebab.** Generator memakai `item-1` untuk posisi pertama di tiap pesanan. Katalog memakai kode seperti `MN-01` untuk jenis minuman. Backend mencari kode katalog dengan ID posisi sehingga transaksi bisa tersimpan dengan menu_id kosong. Akibatnya, laporan yang hanya menghitung item terhubung bisa melewatkan seluruh detail.

**Untuk data lama.** Pada sampel ini, mengambil kode dari grabItemID dan memverifikasi nama terhadap katalog merchant berhasil untuk seluruh baris. Cara tersebut bergantung pada format simulator. Tahan item ambigu untuk ditinjau. Uji patch pada 17 Desember terpisah dari branch ini. Branch ini juga mendukung kode dalam grabItemID simulator lama. Data lama belum dimigrasikan.

## Apa yang dapat dihitung?

- Dari 60 pesanan, 20 selesai, 10 diterima, 10 diproses, 10 siap diambil dan 10 dibatalkan. Hanya status DELIVERED masuk perhitungan penjualan.
- Pada 20 pesanan selesai, 62 minuman memiliki subtotal Rp1.065.000. Setelah ditambah ongkir Rp200.000 dan dikurangi promo Rp50.000, pembayaran menjadi Rp1.215.000. Pisahkan subtotal menu dari pembayaran pelanggan. Angka ini tidak mengukur laba.
- Butterscotch Matcha Latte berada di urutan pertama dalam sampel dengan 13 unit. Metode pembayaran untuk pesanan selesai terdiri dari 8 CASH, 6 SHOPEEPAY, 3 OVO dan 3 GOPAY.
- Semua angka berasal dari simulasi. Jam dan status sengaja diatur untuk menguji variasi kondisi. Hindari keputusan stok atau jadwal pegawai berdasarkan sampel ini. Generator menetapkan submitTime dua menit setelah orderTime, sehingga selisih ini tidak mengukur lama barista menyiapkan pesanan.

## Batas verifikasi

Generator tim dijalankan lokal dengan seed 230 dan jadwal uji lima hari. Data receiver dikeluarkan. Pengujian menggunakan satu merchant, rupiah bulat dan pajak nol sesuai generator. PostgreSQL 18 menjalankan SQL dalam tabel sementara di tabuh_ngopi_lab dengan ROLLBACK. Uji terpisah menjalankan normalizeOrder dan saveMenu/save dari salinan kode GitHub menggunakan penghubung psycopg ke PostgreSQL sementara, menggantikan driver Node pg selama uji. Kedua versi generator menghasilkan data setara kecuali tambahan menuID. Server uji dihentikan.

Belum diuji melalui HTTP, autentikasi, driver pg asli, akses bersamaan, atau dashboard tim. Setelah peninjauan, uji alur menu → pesanan → dashboard di lingkungan tim. Periksa jumlah menu_id kosong dan pastikan satu perubahan status hanya menambah satu riwayat.
