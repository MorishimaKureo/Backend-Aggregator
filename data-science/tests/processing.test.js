import assert from 'node:assert/strict';
import test from 'node:test';
import { proses } from '../proses.mjs';
import { readJson } from '../src/json.js';

const examples = readJson(new URL('../data/contoh.json', import.meta.url));
const order = examples.orders[4];
const item = order.items[0];

function processExample(changes = {}) {
  return proses({ ...order, ...changes });
}

test('Semua input terhitung', () => {
  assert.deepEqual(proses(examples).ringkasan, {
    masuk: 7,
    lolos: 4,
    tinjau: 2,
    berulang: 1,
    selesai: 1,
  });
});

const invalidOrders = {
  'ID kosong': { orderID: ' ' },
  'Status asing': { orderState: 'XYZ' },
  'Tanggal mustahil': { orderTime: '2026-02-30T00:00:00Z' },
  'Tanpa zona waktu': { orderTime: '2026-01-01T00:00:00' },
  'Daftar kosong': { items: [] },
  'Harga kosong': { price: { total: '' } },
  'Mata uang lain': { currency: { code: 'USD' } },
  'Harga negatif': { items: [{ ...item, price: -2 }] },
};

for (const [name, changes] of Object.entries(invalidOrders)) {
  test(name, () => {
    assert.equal(processExample(changes).tinjau.length, 1);
  });
}

for (const quantity of [-2, 0, 1.5, undefined, '2']) {
  test('Jumlah tidak valid: ' + JSON.stringify(quantity), () => {
    const results = processExample({ items: [{ ...item, quantity }] });
    assert.equal(results.tinjau.length, 1);
  });
}

test('Normalisasi status, jam lokal, dan informasi merchant', () => {
  const [record] = processExample().lolos;

  assert.equal(record.orders.status, 'ACCEPTED');
  assert.equal(record.jam_wib, '17');
  assert.equal(record.orders.cutlery, false);
  assert.equal(record.merchant_code, 'TABUH-NGOPI-001');
  assert.equal(record.orders.payment_type, 'GOPAY');
  assert.equal(record.orders.submit_time, order.submitTime);
});

test('Ongkir tetap terpisah', () => {
  const { orders } = processExample().lolos[0];

  assert.equal(orders.total, 30_000);
  assert.equal(orders.price.subtotal, 20_000);
  assert.equal(orders.price.deliveryFee, 10_000);
});

test('Tandai salinan identik', () => {
  const results = proses([order, structuredClone(order)]);
  assert.equal(results.berulang.length, 1);
});

test('Tahan kedua versi jika status berubah', () => {
  const changed = { ...order, orderState: 'DELIVERED' };

  assert.deepEqual(proses([order, changed]).ringkasan, {
    masuk: 2,
    lolos: 0,
    tinjau: 2,
    berulang: 0,
    selesai: 0,
  });
});

test('Pesanan batal boleh tanpa item', () => {
  const results = processExample({ items: [], orderState: 'CANCELLED' });
  assert.equal(results.lolos.length, 1);
});

test('Data penerima tidak diekspor', () => {
  const results = processExample({ receiver: { name: 'NAMA_UJI' } });
  assert.ok(!JSON.stringify(results).includes('NAMA_UJI'));
});

test('Baca beberapa bentuk respons API', () => {
  const responses = [
    { data: [order] },
    { data: { orders: [order] } },
    { orderBaru: order },
  ];

  for (const response of responses) {
    assert.equal(proses(response).lolos.length, 1);
  }

  assert.throws(() => proses({ error: true }));
});
