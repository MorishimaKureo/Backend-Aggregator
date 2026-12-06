# Dokumentasi API GrabFood Simulation

Dokumentasi lengkap endpoint API simulasi GrabFood Partner. Semua respons berformat JSON, kecuali `GET /` yang mengembalikan teks.

**Base URL lokal:**

```text
http://localhost:3001
```

Port dapat diubah melalui `PORT` pada file `.env`.

## Ringkasan endpoint

| Method | Endpoint | Autentikasi | Keterangan |
| --- | --- | --- | --- |
| `GET` | `/` | Tidak | Health check |
| `POST` | `/oauth/token` | Tidak | Membuat access token |
| `POST` | `/auth/token` | Tidak | Alias lama untuk `/oauth/token` |
| `GET` | `/grabfood/menu` | Bearer token | Melihat daftar menu |
| `GET` | `/grabfood/orders` | Bearer token | Melihat semua pesanan |
| `GET` | `/grabfood/orders?state=<STATE>` | Bearer token | Memfilter pesanan berdasarkan status |
| `GET` | `/grabfood/orders/:id` | Bearer token | Melihat detail pesanan |
| `GET` | `/grabfood/orders/simulate-new` | Bearer token | Membuat satu pesanan simulasi |
| `POST` | `/grabfood/orders/random` | Bearer token | Membuat satu atau lebih pesanan simulasi |
| `PATCH` | `/grabfood/orders/:id/status` | Bearer token | Mengubah status pesanan |

## Autentikasi

API menggunakan OAuth 2.0 dengan tipe grant `client_credentials`. Server menandatangani access token menggunakan JWT HS256.

### Membuat access token

**Endpoint**

```text
POST /oauth/token
POST /auth/token
```

`/auth/token` tersedia sebagai alias agar kompatibel dengan integrasi lama. Request body:

| Field | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `client_id` | string | Ya | Nilai `CLIENT_ID` pada `.env` |
| `client_secret` | string | Ya | Nilai `CLIENT_SECRET` pada `.env` |
| `grant_type` | string | Ya | Harus bernilai `client_credentials` |
| `scope` | string | Ya | Harus sama dengan `SCOPE` pada `.env`; default `food.partner_api` |

**Contoh request**

```bash
curl -X POST http://localhost:3001/oauth/token \
  -H "Content-Type: application/json" \
  -d '{
    "client_id": "<CLIENT_ID>",
    "client_secret": "<CLIENT_SECRET>",
    "grant_type": "client_credentials",
    "scope": "food.partner_api"
  }'
```

**Respons `200 OK`**

```json
{
  "access_token": "<JWT_ACCESS_TOKEN>",
  "token_type": "Bearer",
  "expires_in": 3600
}
```

Access token berlaku selama 3600 detik. Simpan `CLIENT_SECRET` hanya di server atau backend; jangan sertakan di frontend maupun repository.

### Menggunakan access token

Tambahkan token pada setiap endpoint `/grabfood`:

```http
Authorization: Bearer <ACCESS_TOKEN>
```

Contoh:

```bash
curl http://localhost:3001/grabfood/menu \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

## Health check

### `GET /`

Endpoint publik untuk memeriksa bahwa server dapat dijangkau.

**Contoh request**

```bash
curl http://localhost:3001/
```

**Respons `200 OK`**

```text
Simulator Resmi GrabFood Partner API - Warkop Tabuh Ngopi aktif!
```

## Daftar menu

### `GET /grabfood/menu`

Mengambil daftar menu Warkop Tabuh Ngopi.

**Contoh request**

```bash
curl http://localhost:3001/grabfood/menu \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

**Respons `200 OK`**

```json
{
  "success": true,
  "platform": "GrabFood",
  "merchantID": "TABUH-NGOPI-001",
  "totalMenu": 11,
  "data": [
    {
      "id": "MN-01",
      "name": "Caramel Matcha Latte",
      "price": 20000
    }
  ]
}
```

Menu di atas adalah contoh ringkas. Respons lengkap berisi seluruh menu yang tersedia.

## Pesanan

Pesanan disimpan hanya dalam memori dan akan kembali ke enam pesanan awal setiap server dinyalakan ulang.

### Membuat satu pesanan simulasi

#### `GET /grabfood/orders/simulate-new`

Menambahkan satu pesanan acak ke urutan teratas antrean. Rute ini khusus untuk simulasi melalui browser atau pengujian cepat.

**Contoh request**

```bash
curl http://localhost:3001/grabfood/orders/simulate-new \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

**Respons `201 Created`**

```json
{
  "success": true,
  "message": "Notifikasi Grab: Pesanan baru dari <NAMA_PELANGGAN> masuk!",
  "orderBaru": {
    "orderID": "GRAB-123456-123",
    "shortOrderNumber": "GF-123",
    "merchantID": "TABUH-NGOPI-001",
    "orderState": "ACCEPTED"
  },
  "totalAntreanSaatIni": 7
}
```

`orderBaru` berisi objek pesanan lengkap.

### Membuat pesanan acak secara terprogram

#### `POST /grabfood/orders/random`

**Request body**

| Field | Tipe | Wajib | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `count` | number | Tidak | `1` | Jumlah pesanan yang dibuat |

**Contoh request**

```bash
curl -X POST http://localhost:3001/grabfood/orders/random \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"count": 2}'
```

**Respons `201 Created`**

```json
{
  "more": false,
  "generatedCount": 2,
  "orders": [
    {
      "orderID": "GRAB-123456-123",
      "shortOrderNumber": "GF-123",
      "orderState": "ACCEPTED"
    }
  ]
}
```

Gunakan angka bulat positif pada `count`. Implementasi saat ini belum memiliki validasi khusus untuk tipe atau rentang `count`.

### Melihat semua pesanan

#### `GET /grabfood/orders`

Mengambil semua pesanan dari antrean simulasi.

**Contoh request**

```bash
curl http://localhost:3001/grabfood/orders \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

**Respons `200 OK`**

```json
{
  "more": false,
  "orders": [
    {
      "orderID": "GRAB-123456-123",
      "shortOrderNumber": "GF-123",
      "merchantID": "TABUH-NGOPI-001",
      "orderState": "ACCEPTED"
    }
  ]
}
```

`orders` berisi objek pesanan lengkap.

### Memfilter pesanan berdasarkan status

#### `GET /grabfood/orders?state=<STATE>`

Parameter `status` juga didukung sebagai alias dari `state`.

**Contoh request**

```bash
curl "http://localhost:3001/grabfood/orders?state=PROCESSING" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

Status pencocokan tidak membedakan huruf besar/kecil.

**Respons `200 OK`**

```json
{
  "more": false,
  "orders": []
}
```

### Melihat detail pesanan

#### `GET /grabfood/orders/:id`

Parameter `:id` dapat berupa `orderID` atau `shortOrderNumber`.

**Contoh request**

```bash
curl http://localhost:3001/grabfood/orders/GRAB-123456-123 \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

atau:

```bash
curl http://localhost:3001/grabfood/orders/GF-123 \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

**Respons `200 OK`**

Respons adalah satu objek pesanan lengkap. Contoh ringkas:

```json
{
  "orderID": "GRAB-123456-123",
  "shortOrderNumber": "GF-123",
  "merchantID": "TABUH-NGOPI-001",
  "partnerMerchantID": "PARTNER-TN-01",
  "paymentType": "GOPAY",
  "cutlery": false,
  "orderTime": "2026-12-04T10:30:00.000Z",
  "submitTime": "2026-12-04T10:32:00.000Z",
  "orderState": "ACCEPTED",
  "currency": {
    "code": "IDR",
    "symbol": "Rp",
    "exponent": 0
  },
  "items": [],
  "price": {
    "subtotal": 20000,
    "tax": 0,
    "deliveryFee": 10000,
    "merchantFundPromo": 0,
    "eaterPayment": 30000,
    "total": 30000
  },
  "receiver": {
    "name": "Ilham Nursamsi",
    "phones": "62812...",
    "address": {
      "deliveryInstruction": "Tolong titip di pos satpam atau meja depan ya",
      "address": "Jl. Sukajadi No. 45, Bandung"
    }
  }
}
```

`items` berisi satu atau beberapa item berikut:

| Field | Tipe | Keterangan |
| --- | --- | --- |
| `id` | string | ID item lokal |
| `grabItemID` | string | ID item format Grab |
| `name` | string | Nama menu |
| `quantity` | number | Jumlah porsi |
| `price` | number | Harga satuan dalam Rupiah |
| `tax` | number | Pajak item |
| `specifications` | string | Spesifikasi rasa atau suhu |
| `outOfStockInstruction` | object | Instruksi jika item habis |
| `modifiers` | array | Daftar modifier |

### Mengubah status pesanan

#### `PATCH /grabfood/orders/:id/status`

Parameter `:id` dapat berupa `orderID` atau `shortOrderNumber`.

**Request body**

Gunakan salah satu dari field berikut:

| Field | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `orderState` | string | Salah satu | Status baru |
| `status` | string | Salah satu | Alias dari `orderState` |

Status yang didukung:

- `ACCEPTED`
- `ALLOCATING`
- `PROCESSING`
- `READY_FOR_COLLECTION`
- `DELIVERED`
- `CANCELLED`

**Contoh request**

```bash
curl -X PATCH http://localhost:3001/grabfood/orders/GRAB-123456-123/status \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"orderState": "PROCESSING"}'
```

**Respons `200 OK`**

```json
{
  "success": true,
  "message": "Status pesanan GRAB-123456-123 berhasil diubah jadi PROCESSING",
  "order": {
    "orderID": "GRAB-123456-123",
    "orderState": "PROCESSING"
  }
}
```

`order` berisi objek pesanan lengkap setelah status diubah.

## Respons error

### Error OAuth

| Status | Error | Penyebab |
| --- | --- | --- |
| `401` | `invalid_client` | `client_id` atau `client_secret` salah |
| `400` | `unsupported_grant_type` | `grant_type` bukan `client_credentials` |
| `400` | `invalid_scope` | `scope` tidak sesuai konfigurasi `SCOPE` |
| `500` | `server_error` | Konfigurasi OAuth atau `JWT_SECRET` belum lengkap |

**Contoh**

```json
{
  "error": "invalid_client",
  "error_description": "Client credentials tidak valid."
}
```

### Error akses dan pesanan

| Status | Respons | Penyebab |
| --- | --- | --- |
| `401` | `invalid_token` | Header Bearer tidak ada, token tidak dikenal, atau token kedaluwarsa |
| `400` | Pesan teks JSON | Status pesanan tidak didukung |
| `404` | Pesan not-found | Pesanan tidak ditemukan |
| `500` | `server_error` | `JWT_SECRET` atau konfigurasi autentikasi belum lengkap |

**Token tidak valid**

```json
{
  "error": "invalid_token",
  "error_description": "Bearer access token tidak ada, tidak valid, atau kedaluwarsa."
}
```

**Pesanan tidak ditemukan**

```json
{
  "code": 404,
  "message": "Order dengan ID <ID> tidak ditemukan di sistem GrabFood!"
}
```
