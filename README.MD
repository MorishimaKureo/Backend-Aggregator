# Food Order Aggregator API

Backend REST API untuk menyajikan pesanan GrabFood yang telah dinormalisasi agar dapat digunakan dashboard frontend. Token OAuth untuk Dummy GrabFood API diminta oleh backend; `CLIENT_SECRET` tidak pernah dikirim ke browser.

## Menjalankan server

Salin `.env.example` menjadi `.env`, lalu isi kredensial client, URL API GrabFood, dan `DATABASE_URL` PostgreSQL. Pastikan database dan Dummy API tersedia, lalu jalankan:

```bash
npm install
npm start
```

Server berjalan pada port `3000` secara default. `PORT`, `GRAB_API`, `CLIENT_ID`, `CLIENT_SECRET`, `SCOPE`, dan `DATABASE_URL` dapat diatur melalui `.env`. Saat terhubung, backend membuat tabel `aggregator_orders` secara otomatis dan menyimpan snapshot pesanan untuk daftar serta riwayat. Jika `DATABASE_URL` tidak diatur, backend memakai penyimpanan memori lokal yang tidak bertahan setelah restart. Nilai `FRONTEND_ORIGIN` membatasi origin frontend yang diizinkan untuk permintaan lintas origin; frontend satu origin tidak memerlukan konfigurasi CORS.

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
| `GET` | `/api/menu` | Menu dari Dummy GrabFood API |
| `GET` | `/api/dashboard` | Ringkasan, pendapatan pesanan selesai, pesanan terbaru, status sumber |
| `GET` | `/api/orders` | Pesanan dengan filter dan pagination |
| `GET` | `/api/orders/history` | Pesanan berstatus `DELIVERED` atau `CANCELLED` |
| `GET` | `/api/notifications?since=<ISO-8601>` | Pesanan dengan waktu masuk setelah timestamp; default 5 menit terakhir |
| `GET` | `/api/orders/:id` | Detail pesanan berdasarkan ID atau nomor pendek |
| `POST` | `/api/orders/simulate` | Membuat pesanan GrabFood simulasi |
| `PATCH` | `/api/orders/:id/status` | Memperbarui status pesanan GrabFood |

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
