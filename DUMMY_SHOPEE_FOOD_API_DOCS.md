# Shopee-style Food & Beverage Order API

Simulasi lokal API pesanan untuk **Warkop Tabuh Ngopi**. Proyek ini menggunakan Node.js dan Express, menyediakan menu minuman, data merchant, daftar/detail pesanan, pembatalan, dan informasi invoice pembeli.

> **Penting:** ini bukan layanan Shopee resmi dan bukan implementasi lengkap Shopee Open Platform. Data disimpan di memori (hilang saat server restart). API memakai bentuk URL, query, signature, dan response bergaya Shopee Open Platform v2 untuk memudahkan adaptasi, tetapi beberapa endpoint dan field merupakan ekstensi simulasi. Gunakan hanya endpoint Shopee resmi di production.

## Menjalankan

Persyaratan: Node.js 18+ dan npm.

```bash
npm install
# Jika file .env belum ada, salin template:
cp .env.example .env
npm start
# API berjalan di http://localhost:3000
```

Mode development dengan restart otomatis:

```bash
npm run dev
```

Jalankan pengujian:

```bash
npm test
```

## Konfigurasi lokal

Konfigurasi dibaca dari file `.env` oleh `dotenv`. Ubah nilai lokal di `.env`; [.env.example](./.env.example) berisi template yang aman dibagikan:

| Variable | Fungsi |
| --- | --- |
| `PORT` | Port server |
| `PARTNER_ID`, `PARTNER_KEY`, `ACCESS_TOKEN` | Kredensial API simulasi untuk signature |
| `SHOP_ID`, `MERCHANT_ID` | Identitas shop dan merchant |
| `MERCHANT_NAME`, `MERCHANT_CURRENCY`, `MERCHANT_REGION` | Metadata merchant response |

`PARTNER_ID`, `PARTNER_KEY`, `ACCESS_TOKEN`, `SHOP_ID`, dan `MERCHANT_ID` berisi kredensial dummy untuk development lokal. Jangan gunakan atau commit partner key/token production. File `.env` diabaikan Git.

## Autentikasi dan signature

Semua endpoint di bawah `/api/v2` membutuhkan parameter berikut. Untuk endpoint merchant gunakan `merchant_id`; endpoint selain merchant menggunakan `shop_id`.

| Parameter | Keterangan |
| --- | --- |
| `partner_id` | ID partner |
| `timestamp` | Unix timestamp dalam detik; maksimal berbeda 300 detik dari waktu server |
| `access_token` | Token akses simulasi |
| `shop_id` atau `merchant_id` | Identitas shop/merchant sesuai endpoint |
| `sign` | HMAC-SHA256 hex digest |

Signature dihitung atas string:

```text
partner_id + api_path + timestamp + access_token + shop_id
```

`api_path` adalah path penuh, misalnya `/api/v2/order/get_order_list`, tanpa query string. Di endpoint merchant, nilai `merchant_id` mengisi posisi `shop_id` pada string signature. Kunci HMAC adalah `PARTNER_KEY`. Parameter autentikasi dikirim sebagai query string, sama seperti panggilan API Shopee v2 pada umumnya; parameter bisnis dikirim pada query untuk GET dan JSON body untuk POST.

Contoh helper Node.js:

```js
import { createHmac } from "node:crypto";

const partnerId = "1000001";
const partnerKey = "local-dev-key";
const accessToken = "local-access-token";
const shopId = "200001";
const timestamp = Math.floor(Date.now() / 1000);
const apiPath = "/api/v2/order/get_order_list";
const sign = createHmac("sha256", partnerKey)
  .update(`${partnerId}${apiPath}${timestamp}${accessToken}${shopId}`)
  .digest("hex");

const params = new URLSearchParams({
  partner_id: partnerId,
  timestamp: String(timestamp),
  access_token: accessToken,
  shop_id: shopId,
  sign,
});
```

## Format response

Endpoint Shopee mengembalikan response JSON dengan HTTP 200, termasuk untuk error API. Bentuknya mengikuti dokumentasi per endpoint:

```json
{
  "request_id": "32-hex-character-id",
  "error": "",
  "message": "",
  "response": {},
  "warning": ""
}
```

`warning` hanya ada pada API yang mendokumentasikannya. Merchant dan invoice menaruh data response di top level (bukan dalam `response`). API error memakai kode dan pesan Shopee seperti `common.error_auth`, `error_param`, atau `order.order_list_invalid_time`:

```json
{
  "request_id": "32-hex-character-id",
  "error": "order.order_list_invalid_time",
  "message": "Start time must be earlier than end time and diff in 15days."
}
```

## Endpoint

### Pemeriksaan server

`GET /health` — tanpa signature.

### Informasi merchant

`GET /api/v2/merchant/get_merchant_info`

Autentikasi memakai `merchant_id`; endpoint ini tidak membutuhkan `shop_id`. Field response mengikuti schema merchant Open Platform dan berada di top level:

```json
{
  "request_id": "32-hex-character-id",
  "error": "",
  "message": "",
  "merchant_name": "Warkop Tabuh Ngopi",
  "is_cnsc": false,
  "auth_time": 1800000000,
  "expire_time": 1831536000,
  "merchant_currency": "IDR",
  "merchant_region": "ID",
  "is_upgraded_cbsc": false
}
```

`auth_time` dan `expire_time` adalah waktu Unix (detik) untuk simulasi otorisasi merchant.

### Menu (ekstensi simulasi)

`GET /api/v2/product/get_menu`

Tidak ada endpoint menu khusus dengan struktur ini pada referensi yang diberikan; endpoint ini ditambahkan untuk menyediakan katalog restoran. Tiap menu memetakan katalog sumber `{ id, name, price }` menjadi bentuk item yang mirip data item Shopee:

```json
{
  "item_id": "MN-01",
  "item_name": "Caramel Matcha Latte",
  "item_sku": "MN-01",
  "item_price": 20000,
  "currency": "IDR",
  "stock": 999,
  "is_enabled": true
}
```

### Membuat pesanan (ekstensi simulasi)

`POST /api/v2/order/create_order`

Endpoint ini **bukan** operasi Shopee resmi; Shopee tidak menyediakan pembuatan order seller dengan kontrak ini. Setiap pemanggilan menghasilkan data dummy acak: pembeli, alamat, invoice, metode pembayaran, satu sampai tiga menu dari `src/data/menu.js`, serta kuantitas dan total harga. Data pembeli/invoice dan menu tidak dikirim oleh client.

Kirim POST tanpa JSON body (parameter autentikasi tetap berada di query string). Jika body dikirim, API menolak request. Response HTTP 201 berisi `response.order_sn` dan `response.order_status`; gunakan order number untuk mencoba list/detail/cancel/invoice.

### Daftar pesanan

`GET /api/v2/order/get_order_list`

Parameter bisnis:

| Parameter | Wajib | Keterangan |
| --- | --- | --- |
| `time_from` | ya | Batas waktu Unix dalam detik |
| `time_to` | ya | Batas waktu Unix dalam detik; harus >= `time_from`; rentang maksimum 15 hari |
| `time_range_field` | ya | `create_time` atau `update_time` |
| `page_size` | ya | 1–100 |
| `cursor` | tidak | Cursor dari response sebelumnya; default string kosong |
| `order_status` | tidak | Satu status: `UNPAID`, `READY_TO_SHIP`, `PROCESSED`, `SHIPPED`, `COMPLETED`, `IN_CANCEL`, `CANCELLED`, `INVOICE_PENDING` |
| `response_optional_fields` | tidak | Saat ini mendukung `order_status` |

Contoh body response (status berada di list hanya jika diminta lewat `response_optional_fields=order_status`):

```json
{
  "request_id": "32-hex-character-id",
  "error": "",
  "message": "",
  "response": {
    "more": false,
    "next_cursor": "",
    "order_list": [
      { "order_sn": "TABUH18000000000001", "order_status": "READY_TO_SHIP" }
    ]
  },
  "warning": ""
}
```

### Detail pesanan

`GET /api/v2/order/get_order_detail`

`order_sn_list` wajib: satu atau beberapa nomor order dipisahkan koma (maksimal 50). Parameter `response_optional_fields` opsional dan menerima daftar field opsional dipisahkan koma, misalnya `total_amount,item_list,buyer_username`. Nomor yang tidak ditemukan tidak dimasukkan ke `response.order_list`.

Field default mengikuti Shopee: `order_sn`, `region`, `currency`, `cod`, `order_status`, `create_time`, `update_time`, `days_to_ship`, dan `ship_by_date`. Field seperti `total_amount`, `payment_method`, `buyer_username`, `recipient_address`, `item_list`, dan `note` hanya dikembalikan bila diminta di `response_optional_fields`. Item memakai field order detail seperti `item_id`, `item_name`, `item_sku`, `model_id`, `model_name`, `model_sku`, `model_quantity_purchased`, `model_original_price`, `model_discounted_price`, dan `wholesale`.

### Membatalkan pesanan

`POST /api/v2/order/cancel_order`

JSON body:

```json
{
  "order_sn": "TABUH18000000000001",
  "cancel_reason": "CUSTOMER_REQUEST"
}
```

`cancel_reason` yang didukung sesuai dokumentasi: `OUT_OF_STOCK`, `CUSTOMER_REQUEST`, `UNDELIVERABLE_AREA`, `COD_NOT_SUPPORTED`. Untuk `OUT_OF_STOCK`, dokumentasi mensyaratkan `item_list`; API juga menerima field `partial_cancel_item_list` sesuai schema Shopee. Pembatalan hanya dilakukan sebelum pesanan dikirim. Pembatalan penuh mengubah status menjadi `CANCELLED`; pembatalan sebagian mempertahankan status selama masih ada item tersisa. Response sukses berisi `response.update_time`.

Contoh permintaan stok habis dengan pembatalan sebagian (ID item contoh dari simulasi):

```json
{
  "order_sn": "TABUH18000000000001",
  "cancel_reason": "OUT_OF_STOCK",
  "item_list": [{ "item_id": 10001, "model_id": 0 }],
  "partial_cancel_item_list": [
    { "item_id": 10001, "model_id": 0, "model_quantity": 1 }
  ]
}
```

`partial_cancel_item_list` mengurangi kuantitas dan total harga di simulasi. Pesanan tetap aktif bila masih ada item tersisa.

### Memperbarui status pesanan (ekstensi simulasi)

`POST /api/v2/order/update_order_status`

Endpoint simulasi untuk mengubah status pesanan secara langsung; ini bukan endpoint resmi Shopee. JSON body:

```json
{
  "order_sn": "TABUH18000000000001",
  "order_status": "PROCESSED"
}
```

`order_status` menerima status yang sama dengan filter pada daftar pesanan: `UNPAID`, `READY_TO_SHIP`, `PROCESSED`, `SHIPPED`, `COMPLETED`, `IN_CANCEL`, `CANCELLED`, atau `INVOICE_PENDING`. Jika nomor pesanan tidak ditemukan atau status tidak didukung, response mengikuti format error API Shopee (`error_param`). Response sukses mengikuti pola `cancel_order` dan berisi `response.update_time`:

```json
{
  "request_id": "32-hex-character-id",
  "error": "",
  "message": "",
  "response": {
    "update_time": 1800000000
  }
}
```

### Invoice pembeli

`POST /api/v2/order/get_buyer_invoice_info`

Request body menggunakan kontrak resmi `queries`, bukan `order_sn_list`:

```json
{
  "queries": [
    { "order_sn": "TABUH18000000000001" }
  ]
}
```

Response invoice berada di top level dalam `invoice_info_list`:

```json
{
  "request_id": "32-hex-character-id",
  "error": "",
  "message": "",
  "invoice_info_list": [
    {
      "order_sn": "TABUH18000000000001",
      "invoice_type": "personal",
      "invoice_detail": {
        "name": "Rani",
        "tax_id": "optional"
      },
      "is_requested": false,
      "error": ""
    }
  ]
}
```

Detail invoice berasal dari `buyer.invoice_info` saat order simulasi dibuat. Dokumentasi Shopee menyebut endpoint ini hanya untuk seller lokal VN, TH, dan PH; simulasi tetap menyediakan bentuk response untuk pengujian integrasi.

## Contoh panggilan lengkap

```js
const url = `http://localhost:3000/api/v2/order/get_order_list?${params}&time_range_field=create_time&time_from=${timestamp - 3600}&time_to=${timestamp}&page_size=20`;
const result = await fetch(url).then((response) => response.json());
console.log(result.response.order_list);
```

Untuk endpoint Shopee POST, sertakan signature/auth di query string dan data operasi sebagai JSON. Ekstensi `create_order` adalah pengecualian karena data order dibuat random:

```js
await fetch(`http://localhost:3000/api/v2/order/cancel_order?${authParams}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    order_sn: "TABUH...",
    cancel_reason: "CUSTOMER_REQUEST"
  })
});
```

Signature harus dihitung untuk path endpoint, bukan URL yang mencakup query string. Jangan menyalin signature dari contoh ke request berikutnya karena timestamp berubah.

## Perbedaan dan batasan dibanding Shopee asli

- Ini server mock untuk pengembangan/integrasi, bukan proxy ke Shopee dan tidak memerlukan otorisasi akun Shopee.
- Endpoint merchant info, order list/detail, cancel order, dan buyer invoice info mengikuti method, path, parameter, dan struktur utama response yang ditampilkan dokumentasi Shopee. API error menggunakan format Shopee API-level (HTTP 200 dengan `error`/`message`).
- Beberapa nilai domain dan field menu/pesanan dibentuk untuk simulasi merchant minuman Indonesia; ini tidak menjadikan merchant ID/region Indonesia sebagai kredensial atau merchant resmi Shopee.
- `get_menu` dan `create_order` adalah ekstensi lokal dengan menu yang disesuaikan dari katalog Warkop Tabuh Ngopi; `update_order_status` juga merupakan ekstensi simulasi.
- Signature memakai HMAC-SHA256 dan format umum API v2: `partner_id + api_path + timestamp + access_token + shop_id` (merchant memakai `merchant_id` sebagai identitas pada posisi tersebut). Validasi waktu dibatasi 5 menit.
- Penyimpanan in-memory, tidak ada database, pembayaran, stok nyata, pengiriman, webhook, token refresh, otorisasi seller, atau idempotensi.
- Simulasi ini tidak menggantikan kredensial maupun aturan bisnis Shopee production. Cocokkan schema aktual dan kebijakan terbaru dari portal Shopee sebelum menghubungkan integrasi real.

## Referensi

- [Developer Guide: Getting Started](https://open.shopee.com/developer-guide/16)
- [Developer Guide](https://open.shopee.com/developer-guide/31)
- [FAQ 153](https://open.shopee.com/faq/153)
- [Merchant: get_merchant_info](https://open.shopee.com/documents/v2/v2.merchant.get_merchant_info?module=93&type=1)
- [Order: get_order_list](https://open.shopee.com/documents/v2/v2.order.get_order_list?module=94&type=1)
- [Order: get_order_detail](https://open.shopee.com/documents/v2/v2.order.get_order_detail?module=94&type=1)
- [Order: cancel_order](https://open.shopee.com/documents/v2/v2.order.cancel_order?module=94&type=1)
- [Order: get_buyer_invoice_info](https://open.shopee.com/documents/v2/v2.order.get_buyer_invoice_info?module=94&type=1)
- [python-shopee](https://github.com/JimCurryWang/python-shopee) — referensi client wrapper; proyek ini bukan port dari implementasi tersebut.