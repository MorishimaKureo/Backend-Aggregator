import { mkdirSync } from 'node:fs';
import { proses } from './proses.mjs';
import { readJson, writeJson } from './src/json.js';
import { matchOrder } from './src/services/menuMapping.js';
import { createSalesSummary, recordSale } from './src/services/salesSummary.js';

export { kodeMenu } from './src/services/menuMapping.js';

export function analisis(input, catalog) {
  const batch = proses(input);
  const catalogIds = new Set(catalog.data.map(menu => menu.id));
  const statusCounts = Object.create(null);
  const hourlyCounts = Object.create(null);
  const sales = createSalesSummary();
  const review = [];
  const details = [];
  let directMatches = 0;

  for (const record of batch.lolos) {
    const { items, errors } = matchOrder(record, catalog);

    if (errors.length) {
      review.push({ id: record.id, masalah: errors });
      continue;
    }

    const { status } = record.orders;
    const hour = record.jam_wib;
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
    hourlyCounts[hour] = (hourlyCounts[hour] ?? 0) + 1;

    for (const item of items) {
      if (catalogIds.has(item.source_item_id)) directMatches++;

      details.push({
        orderID: record.id,
        source_item_id: item.source_item_id,
        external_menu_id: item.external_menu_id,
        quantity: item.quantity,
        unit_price: item.unit_price,
        status,
      });
    }

    // Semua status masuk statistik operasional. Penjualan hanya mencakup pesanan selesai.
    if (status === 'DELIVERED') recordSale(sales, record.orders, items);
  }

  return {
    validasi: batch.ringkasan,
    tinjau: batch.tinjau,
    berulang: batch.berulang,
    cek: review,
    masuk_analisis: batch.lolos.length - review.length,
    langsung: directMatches,
    cocok: details.length,
    status: statusCounts,
    jam_wib: hourlyCounts,
    selesai: {
      ...sales,
      unit_per_menu: Object.entries(sales.unit_per_menu).sort((a, b) => b[1] - a[1]),
    },
    detail: details,
  };
}

if (import.meta.main) {
  mkdirSync(new URL('./output/', import.meta.url), { recursive: true });
  const orders = readJson(new URL('./data/simulasi.json', import.meta.url));
  const catalog = readJson(new URL('./data/menu.json', import.meta.url));
  const { detail, ...summary } = analisis(orders, catalog);

  writeJson(new URL('./output/hasil.json', import.meta.url), summary);
  writeJson(new URL('./output/detail.json', import.meta.url), detail);
  console.log(summary);
}
