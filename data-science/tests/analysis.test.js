import assert from 'node:assert/strict';
import test from 'node:test';
import { analisis, kodeMenu } from '../analisis.mjs';
import { readJson } from '../src/json.js';

const simulation = readJson(new URL('../data/simulasi.json', import.meta.url));
const catalog = readJson(new URL('../data/menu.json', import.meta.url));
const results = analisis(simulation, catalog);
const order = simulation.orders[0];
const item = order.items[0];

test('60 pesanan unik menghasilkan 120 detail', () => {
  assert.equal(results.masuk_analisis, 60);
  assert.equal(results.detail.length, 120);
  assert.equal(results.cek.length, 0);
});

test('Seluruh item terhubung ke katalog setelah pemetaan', () => {
  assert.equal(results.langsung, 0);
  assert.equal(results.cocok, 120);

  for (const row of results.detail) {
    assert.ok(catalog.data.some(menu => menu.id === row.external_menu_id));
  }
});

test('Hitung nilai penjualan hanya dari pesanan selesai', () => {
  const sales = results.selesai;
  const units = sales.unit_per_menu.reduce((sum, [, quantity]) => sum + quantity, 0);

  assert.equal(sales.jumlah, 20);
  assert.equal(sales.subtotal, 1_065_000);
  assert.equal(sales.total, 1_215_000);
  assert.equal(units, 62);
});

test('Nama yang berbeda perlu ditinjau', () => {
  assert.equal(kodeMenu({ ...item, name: 'Tidak sama' }, catalog.data), null);
});

test('Total yang salah dikeluarkan dari analisis', () => {
  const price = { ...order.price, total: 1 };
  const report = analisis([{ ...order, price }], catalog);

  assert.equal(report.masuk_analisis, 0);
});

test('Pisahkan pesanan dari merchant berbeda', () => {
  const report = analisis([{ ...order, merchantID: 'lain' }], catalog);

  assert.equal(report.cek.length, 1);
});

test('Gunakan kode katalog eksplisit bila tersedia', () => {
  const menu = catalog.data[0];
  const entry = { id: 'item-1', menuID: menu.id, name: menu.name };

  assert.equal(kodeMenu(entry, catalog.data), menu.id);
});

test('menuID diteruskan ke analisis meskipun grabItemID tidak tersedia', () => {
  const items = order.items.map(entry => ({
    ...entry,
    menuID: catalog.data.find(menu => menu.name === entry.name).id,
    grabItemID: null,
  }));

  const report = analisis([{ ...order, items }], catalog);

  assert.equal(report.masuk_analisis, 1);
  assert.deepEqual(report.detail.map(row => row.external_menu_id), items.map(row => row.menuID));
});
