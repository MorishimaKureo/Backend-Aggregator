# Pemetaan utama

| Sumber | PostgreSQL | Aturan |
|---|---|---|
| merchantID | merchants.merchant_code | cari merchant_id internal |
| orderID | orders.external_order_id | awalan grabfood- untuk aggregator_order_id |
| orderState | orders.status | huruf besar, enam status dikenal |
| orderTime, submitTime | orders.order_time, submit_time | simpan waktu UTC, kelompokkan jam di Asia/Jakarta |
| paymentType, cutlery | orders.payment_type, cutlery | false tetap false |
| price, currency, featureFlags | orders.price, currency, feature_flags | objek JSONB, total terpisah |
| receiver | orders.receiver | tidak diekspor untuk analisis, jangan otomatis buat akun |
| items[].id, grabItemID | order_items.source_item_id, grab_item_id | pertahankan kedua ID |
| items[].menuID | menu_items.external_menu_id | usulan baru untuk menemukan menu_id |
| items[].quantity, price | order_items.quantity, unit_price | bilangan bulat positif dan rupiah nonnegatif |

Dua salinan mentah identik dalam satu file dihitung sekali. ID sama dengan isi berbeda di antara rekaman valid ditahan untuk pemeriksaan urutan status. Pesanan batal boleh tanpa item saat validasi dasar. Pemeriksaan harga tahap analisis dapat menahannya bila rincian tidak cukup.

## Sumber dan identitas blob GitHub

- https://github.com/MorishimaKureo/API-Grab-Simulation
- https://github.com/MorishimaKureo/Backend-Aggregator

- src/services/orderRepository.js — 2fb4423b467839b89149478ed979f629c90185a5
- src/services/orderNormalizer.js — 2b69aff2c8bb87fe346d3e3268cfd942d0ed6b9f
- API-Grab-Simulation/src/data/menu.js — 5cd58aed8eb390c8d8853566a5748f0077f9f0cf
- API-Grab-Simulation/src/data/orders.js — e5be71f6f297e6dc47262d1db938ab5d61fa50fb
