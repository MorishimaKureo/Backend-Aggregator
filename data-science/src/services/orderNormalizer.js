const MAX_QUANTITY = 2_147_483_647;
const MAX_RUPIAH = 9_999_999_999;

const ORDER_STATUSES = new Set([
  'ACCEPTED',
  'ALLOCATING',
  'PROCESSING',
  'READY_FOR_COLLECTION',
  'DELIVERED',
  'CANCELLED',
]);

const jakartaHour = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  hourCycle: 'h23',
});

function cleanText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRupiah(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_RUPIAH;
}

function parseTimestamp(value) {
  const text = cleanText(value);
  if (!text) return null;

  const pattern = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/;
  const match = text.match(pattern);
  if (!match || !Number.isFinite(Date.parse(text))) return null;

  // JavaScript dapat menggeser tanggal seperti 30 Februari ke bulan berikutnya.
  const date = new Date(match[1]);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== match[1]) {
    return null;
  }

  return new Date(text).toISOString();
}

export function extractOrders(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.orders)) return payload.orders;
  if (Array.isArray(payload?.data?.orders)) return payload.data.orders;
  if (Array.isArray(payload?.data)) return payload.data;
  if (isObject(payload?.orderBaru)) return [payload.orderBaru];

  if (isObject(payload) && ('orderID' in payload || 'orderState' in payload)) {
    return [payload];
  }

  throw new Error('Format tidak dikenal. Gunakan detail pesanan atau daftar orders GrabFood.');
}

function validatePrice(price, currency, errors) {
  if (!isRupiah(price?.total)) {
    errors.push('price.total harus berupa rupiah bulat nonnegatif');
  }

  for (const field of ['subtotal', 'deliveryFee', 'tax']) {
    if (price?.[field] != null && !isRupiah(price[field])) {
      errors.push('price.' + field + ' tidak valid');
    }
  }

  if (currency != null && (currency.code !== 'IDR' || (currency.exponent ?? 0) !== 0)) {
    errors.push('Format mata uang di luar cakupan simulasi IDR');
  }
}

function normalizeItem(item, index, errors) {
  const label = 'Item ' + (index + 1) + ': ';
  const quantity = item?.quantity;

  if (!cleanText(item?.name)) errors.push(label + 'nama kosong');
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
    errors.push(label + 'quantity harus bilangan bulat positif dalam batas PostgreSQL');
  }
  if (!isRupiah(item?.price)) errors.push(label + 'harga satuan tidak valid');
  if (item?.tax != null && !isRupiah(item.tax)) errors.push(label + 'pajak tidak valid');

  return {
    source_item_id: cleanText(item?.id),
    ...(item?.menuID != null ? { menuID: item.menuID } : {}),
    grab_item_id: cleanText(item?.grabItemID),
    item_name: cleanText(item?.name),
    quantity,
    unit_price: item?.price,
    tax: item?.tax ?? null,
    specifications: cleanText(item?.specifications),
    modifiers: item?.modifiers ?? null,
    out_of_stock_instruction: item?.outOfStockInstruction ?? null,
  };
}

function normalizeItems(items, status, errors) {
  if (!Array.isArray(items)) {
    errors.push('items harus berupa daftar');
    return [];
  }

  if (items.length === 0 && status !== 'CANCELLED') {
    errors.push('Detail menu kosong, minta pesanan lengkap');
  }

  return items.map((item, index) => normalizeItem(item, index, errors));
}

export function normalizeOrder(raw, nomor) {
  const order = isObject(raw) ? raw : {};
  const id = cleanText(order.orderID);
  const status = cleanText(order.orderState)?.toUpperCase();
  const orderTime = parseTimestamp(order.orderTime);
  const submitTime = parseTimestamp(order.submitTime);
  const errors = [];
  const notes = [];

  if (!id || id.length > 100) errors.push('orderID kosong atau terlalu panjang');
  if (!ORDER_STATUSES.has(status)) errors.push('orderState kosong atau belum dikenal');
  if (!orderTime) errors.push('orderTime tidak valid atau tanpa zona waktu');
  if (order.submitTime != null && !submitTime) errors.push('submitTime tidak valid');
  if (order.cutlery != null && typeof order.cutlery !== 'boolean') {
    errors.push('cutlery harus boolean');
  }

  validatePrice(order.price, order.currency, errors);
  const items = normalizeItems(order.items, status, errors);
  if (errors.length) return { nomor, id, masalah: errors };

  if (order.currency == null) notes.push('Mata uang belum dikonfirmasi');
  if (!cleanText(order.merchantID)) {
    notes.push('Kode merchant belum ada, perlu dicocokkan sebelum integrasi');
  }
  if (!cleanText(order.paymentType)) notes.push('Metode pembayaran belum ada');

  // Ekspor hanya kolom yang digunakan untuk analisis. Data penerima tetap di sumber.
  return {
    nomor,
    id,
    catatan: notes,
    merchant_code: cleanText(order.merchantID),
    partner_merchant_code: cleanText(order.partnerMerchantID),
    orders: {
      aggregator_order_id: 'grabfood-' + id,
      external_order_id: id,
      order_number: cleanText(order.shortOrderNumber),
      platform: 'GrabFood',
      payment_type: cleanText(order.paymentType),
      cutlery: order.cutlery ?? null,
      order_time: orderTime,
      submit_time: submitTime,
      status,
      price: order.price,
      total: order.price.total,
      currency: order.currency ?? null,
      feature_flags: order.featureFlags ?? null,
    },
    jam_wib: jakartaHour.format(new Date(orderTime)),
    order_items: items,
  };
}
