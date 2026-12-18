# Food Order Aggregator API

[Validasi dan analisis pesanan simulasi](data-science/README.md) - jalankan `npm run test:data` dan `npm run analyze`.

Backend REST API untuk menyajikan pesanan GrabFood yang telah dinormalisasi agar dapat digunakan dashboard frontend. Token OAuth untuk Dummy GrabFood API diminta oleh backend; `CLIENT_SECRET` tidak pernah dikirim ke browser.

## Menjalankan server

Salin `.env.example` menjadi `.env`, lalu isi kredensial client, URL API GrabFood, dan `DATABASE_URL` PostgreSQL. Pastikan database dan Dummy API tersedia, lalu jalankan:

```bash
npm install
npm start
```

Server berjalan pada port `3000` secara default. `PORT`, `GRAB_API`, `CLIENT_ID`, `CLIENT_SECRET`, `SCOPE`, dan `DATABASE_URL` dapat diatur melalui `.env`. Ketika terhubung ke PostgreSQL, backend membuat tabel `merchants`, `menu_items`, `customers`, `orders`, `order_items`, `chat_sessions`, `chat_messages`, dan `order_status_history` secara otomatis. Menu dan pesanan disimpan ke tabel relasional tersebut. Jika `DATABASE_URL` tidak diatur, backend memakai penyimpanan memori lokal yang tidak bertahan setelah restart. Nilai `FRONTEND_ORIGIN` membatasi origin frontend yang diizinkan untuk permintaan lintas origin; frontend satu origin tidak memerlukan konfigurasi CORS.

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
| `GET` | `/api/dashboard` | Ringkasan pesanan (Bearer owner) |
| `GET` | `/api/orders` | Pesanan dengan filter dan pagination (Bearer owner) |
| `GET` | `/api/orders/history` | Riwayat pesanan (Bearer owner) |
| `GET` | `/api/notifications?since=<ISO-8601>` | Pesanan terbaru (Bearer owner) |
| `GET` | `/api/orders/:id` | Detail pesanan (Bearer owner) |
| `POST` | `/api/orders/simulate` | Membuat pesanan GrabFood simulasi (Bearer owner) |
| `PATCH` | `/api/orders/:id/status` | Memperbarui status pesanan (Bearer owner) |
| `POST` | `/api/chat/sessions` | Membuat sesi chat pelanggan dengan nama dan nomor telepon |
| `POST` | `/api/chat/sessions/:sessionId/messages` | Menyimpan pesan pelanggan pada sesi chat |

Login owner:

```http
POST /api/auth/login
Content-Type: application/json

{"username":"owner","password":"<OWNER_PASSWORD>"}
```

Kirim token pada request ke endpoint owner menggunakan header `Authorization: Bearer <token>`. Endpoint chat publik menerima identitas sebelum sesi dibuat:

```http
POST /api/chat/sessions
Content-Type: application/json

{"name":"Nama pelanggan","phone":"+628123456789"}
```

Sesi dan pesan pelanggan disimpan di `chat_sessions` dan `chat_messages`. Endpoint tersebut belum memanggil layanan AI; integrasi AI dapat menggunakan pesan dan riwayat sesi pada tahap berikutnya.

Filter daftar pesanan: `platform=GrabFood`, `status=ACCEPTED` (alias `state`), `search=<teks>`, `page=1`, dan `pageSize=25` (maksimum 100). Contoh:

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

API aggregator memperbarui snapshot pesanan pada setiap request daftar/dashboard dan menyimpannya ke PostgreSQL bila `DATABASE_URL` tersedia. Jika suatu sumber sementara gagal, snapshot tersimpan tetap dapat dilihat dan respons mencantumkan status sumber yang gagal.

## Pengembangan

```bash
npm test
```
