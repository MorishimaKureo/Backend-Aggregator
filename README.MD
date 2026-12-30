# Food Order Aggregator API

[Validasi dan analisis pesanan simulasi](data-science/README.md) - jalankan `npm run test:data` dan `npm run analyze`.

Backend REST API untuk menyajikan pesanan GrabFood dan Shopee yang telah dinormalisasi agar dapat digunakan dashboard frontend. Token OAuth untuk Dummy GrabFood API diminta oleh backend; kredensial Shopee hanya digunakan dari backend dan tidak pernah dikirim ke browser.

## Menjalankan server

Salin `.env.example` menjadi `.env`, lalu isi kredensial client, URL API GrabFood, kredensial API Shopee, dan `DATABASE_URL` PostgreSQL. Integrasi Shopee menggunakan `SHOPEE_API`, `PARTNER_ID`, `PARTNER_KEY`, `ACCESS_TOKEN`, dan `SHOP_ID`; seluruh nilai harus tersedia agar backend mengambil pesanan Shopee. Backend menandatangani request API v2 dan mengambil detail untuk setiap pesanan yang ditemukan pada jendela pembaruan 15 hari. Mock Shopee pada dokumentasi berjalan di port `3000` secara default, sama dengan backend ini; ubah `PORT` pada salah satu layanan atau set `SHOPEE_API` ke port yang dipakai mock agar keduanya dapat berjalan bersamaan. Jalankan layanan AI dari [Iqfaqy/ai-sevice](https://github.com/Iqfaqy/ai-sevice) pada `AI_SERVICE_URL` (default `http://localhost:8000`). Konfigurasikan layanan AI dengan database PostgreSQL yang sama melalui `DATABASE_URL` agar sesi, menu, dan status pesanan dapat dibagikan. Pastikan database, layanan AI, dan API sumber tersedia, lalu jalankan:

```bash
npm install
npm start
```

Server berjalan pada port `3000` secara default. `PORT`, `GRAB_API`, `CLIENT_ID`, `CLIENT_SECRET`, `SCOPE`, `SHOPEE_API`, `PARTNER_ID`, `PARTNER_KEY`, `ACCESS_TOKEN`, `SHOP_ID`, `AI_SERVICE_URL`, dan `DATABASE_URL` dapat diatur melalui `.env`. Sebelum menjalankan backend dengan PostgreSQL, terapkan migrasi:

```bash
npm run db:migrate
npm start
```

Migrasi permanen berada di `data-science/sql/migrations/` dan dilacak pada tabel `schema_migrations`. Skemanya mengikuti kontrak analisis data untuk `merchants`, `menu_items`, `customers`, `orders`, `order_items`, `chat_sessions`, `chat_messages`, dan `order_status_history`. Backend memeriksa tabel saat pertama kali mengakses database dan memberikan error jika migrasi belum diterapkan; ia tidak membuat atau mengubah skema ketika memproses request. Jika `DATABASE_URL` tidak diatur, backend memakai penyimpanan memori lokal yang tidak bertahan setelah restart. Nilai `FRONTEND_ORIGIN` membatasi origin frontend yang diizinkan untuk permintaan lintas origin; frontend satu origin tidak memerlukan konfigurasi CORS.

Atur `NODE_ENV=development` untuk membuka `POST /api/orders/simulate` tanpa Bearer token selama pengembangan. Endpoint owner lainnya tetap memerlukan autentikasi; pada mode selain development, endpoint simulasi juga tetap terlindungi.

Role PostgreSQL pada `DATABASE_URL` harus memiliki izin `USAGE` dan `CREATE` pada schema `public` untuk menjalankan migrasi. Jika muncul `permission denied for schema public`, jalankan sebagai pemilik database atau administrator PostgreSQL:

```sql
GRANT USAGE, CREATE ON SCHEMA public TO aggregator;
```

Ganti `aggregator` dengan role pada `DATABASE_URL` jika berbeda. Gunakan database dan role yang sama pada AI Service. Setelah grant, restart backend dan AI Service; pemeriksaan `GET /health` pada AI Service harus menunjukkan `database_connected: true`.

Atur `OWNER_USERNAME`, `OWNER_PASSWORD`, dan `JWT_SECRET` sebelum menjalankan API. Kredensial owner berasal dari konfigurasi server (tidak ada endpoint registrasi owner); gunakan password dan secret acak yang kuat. Endpoint operasional dashboard dan GrabFood memerlukan JWT owner. Token login berlaku selama 8 jam. Kode merchant opsional dapat diatur melalui `MERCHANT_CODE`, `PARTNER_MERCHANT_CODE`, `MERCHANT_NAME`, dan `MERCHANT_DESCRIPTION`.

Untuk memperoleh token secara manual dari backend:

```bash
npm run generate-token
```

Perintah menggunakan `API_BASE_URL`, atau `GRAB_API` jika `API_BASE_URL` tidak ditentukan.

## API untuk frontend

Semua endpoint mengembalikan JSON kecuali `GET /`.

| Method | Path | Keterangan |
| --- | --- | --- |
| `GET` | `/api/health` | Status service |
| `POST` | `/api/auth/login` | Login owner dan memperoleh JWT |
| `GET` | `/api/auth/me` | Identitas owner dari JWT (Bearer) |
| `GET` | `/api/menu` | Menu dari Dummy GrabFood API (Bearer owner) |
| `GET` | `/api/dashboard` | Ringkasan pesanan GrabFood, Shopee, dan Website (Bearer owner) |
| `GET` | `/api/orders` | Pesanan GrabFood dan Shopee dengan filter dan pagination (Bearer owner) |
| `POST` | `/api/orders` | Checkout publik dari Website; backend menghitung harga dan menyimpan pesanan |
| `GET` | `/api/orders/history` | Riwayat pesanan (Bearer owner) |
| `GET` | `/api/notifications?since=<ISO-8601>` | Pesanan terbaru (Bearer owner) |
| `GET` | `/api/orders/:id` | Detail pesanan (Bearer owner) |
| `PATCH` | `/api/orders/:id/payment` | Konfirmasi pembayaran manual pesanan Website (Bearer owner) |
| `POST` | `/api/orders/simulate` | Secara acak membuat pesanan simulasi di GrabFood, Shopee, atau keduanya (tanpa Bearer hanya di development) |
| `PATCH` | `/api/orders/:id/status` | Memperbarui status pesanan (Bearer owner) |
| `POST` | `/api/chat/sessions` | Membuat sesi chat pelanggan dengan nama dan nomor telepon |
| `POST` | `/api/chat/sessions/:sessionId/messages` | Mengirim pesan pelanggan ke AI Service dan menerima balasan chatbot |

Login owner:

```http
POST /api/auth/login
Content-Type: application/json

{"username":"owner","password":"<OWNER_PASSWORD>"}
```

Kirim token pada request ke endpoint owner menggunakan header `Authorization: Bearer <token>`. Endpoint chat publik menerima identitas pelanggan atau ID pengunjung anonim sebelum sesi dibuat:

```http
POST /api/chat/sessions
Content-Type: application/json

{"name":"Nama pelanggan","phone":"+628123456789"}
```

Pengunjung anonim dapat membuat sesi dengan `{"visitorId":"<id-pengunjung>"}`. Endpoint pesan meneruskan teks (maksimal 1000 karakter) ke `POST /chat` pada AI Service. Respons mencakup data pesan pelanggan serta `reply`, `intent`, `confidence`, `escalated`, dan `orderInfo`. AI Service menyimpan percakapan dan menggunakan sesi chat yang sama; saat backend memakai penyimpanan memori, backend juga menyimpan pesan dan balasan bot secara lokal. Jika `AI_SERVICE_URL` tidak diatur, endpoint tetap menyimpan pesan pelanggan seperti sebelumnya tanpa balasan AI.

Filter daftar pesanan: `platform=GrabFood` atau `platform=Shopee`, `status=ACCEPTED` (alias `state`), `search=<teks>`, `page=1`, dan `pageSize=25` (maksimum 100). Contoh:

```http
GET /api/orders?platform=GrabFood&status=ACCEPTED&search=latte&page=1&pageSize=20
```

Respons daftar memiliki bentuk:

```json
{
  "success": true,
  "data": [],
  "pagination": { "page": 1, "pageSize": 25, "total": 0, "totalPages": 0 },
  "sources": [
    { "platform": "GrabFood", "status": "connected", "count": 0 }
  ]
}
```

Objek pesanan ternormalisasi mencakup `id`, `platform`, `orderId`, `orderNumber`, `status`, `orderTime`, `customer`, `items`, `total`, `currency`, dan `notes`. Setiap request daftar/dashboard mengambil data terbaru dari sumber; frontend dapat melakukan polling secara berkala.

API aggregator memperbarui snapshot GrabFood dan Shopee pada setiap request daftar/dashboard dan menyimpannya ke PostgreSQL bila `DATABASE_URL` tersedia. Jika suatu sumber sementara gagal atau belum dikonfigurasi, snapshot dari sumber lain serta data yang sudah tersimpan tetap dapat dilihat; respons `sources` mencantumkan status masing-masing sumber. Status pesanan Shopee dipetakan ke status operasional aggregator (`READY_TO_SHIP` menjadi `ACCEPTED`, `PROCESSED` menjadi `PROCESSING`, `SHIPPED` menjadi `READY_FOR_COLLECTION`, dan `COMPLETED` menjadi `DELIVERED`). Perubahan status melalui endpoint PATCH mendukung GrabFood, Shopee, dan Website setelah pembayaran Website dikonfirmasi owner.

Checkout Website mengirim `customer: { name, phone }`, `items: [{ id, quantity }]`, dan `notes` ke `POST /api/orders` tanpa Bearer token. Backend menerima ID menu Website yang dikenal, mengabaikan harga dari browser, menghitung total dari katalog server, lalu menyimpan pesanan dengan `platform: "Website"`, status `PENDING_PAYMENT`, dan `paymentStatus: "pending"`. Setelah pembayaran tunai/transfer diterima dan diverifikasi, owner dapat memanggil `PATCH /api/orders/:id/payment`; endpoint terautentikasi ini mengubah pembayaran menjadi `paid` dan status pesanan menjadi `ACCEPTED`. Status operasional selanjutnya dapat diubah melalui endpoint status. Endpoint ini mencatat konfirmasi owner, bukan memverifikasi transfer otomatis. Terapkan migrasi database dengan `npm run db:migrate` sebelum menggunakan checkout pada PostgreSQL.

`POST /api/orders/simulate` memilih secara acak dan setara antara simulasi GrabFood, Shopee, atau keduanya. Respons menyertakan `platform` (`GrabFood`, `Shopee`, atau `both`) dan hasil simulasi pada `data`. Simulasi Shopee menggunakan ekstensi mock `POST /api/v2/order/create_order`.

## Pengembangan

```bash
npm test
```
