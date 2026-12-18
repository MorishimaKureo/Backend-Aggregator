import { isDeepStrictEqual } from 'node:util';
import { mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { extractOrders, normalizeOrder } from './src/services/orderNormalizer.js';
import { readJson, writeJson } from './src/json.js';

export function proses(data) {
  const orders = extractOrders(data);
  const groups = new Map();
  const lolos = [];
  const tinjau = [];
  const berulang = [];

  orders.forEach((raw, index) => {
    const order = normalizeOrder(raw, index + 1);

    if (order.masalah) {
      tinjau.push(order);
      return;
    }

    if (!groups.has(order.id)) groups.set(order.id, []);
    groups.get(order.id).push({ raw, order });
  });

  for (const group of groups.values()) {
    const first = group[0];
    const hasChanges = group.some(entry => !isDeepStrictEqual(entry.raw, first.raw));

    // ID yang sama bisa menandai perubahan status. Pertahankan semua versi untuk diperiksa.
    if (hasChanges) {
      for (const { order } of group) {
        tinjau.push({
          nomor: order.nomor,
          id: order.id,
          status: order.orders.status,
          masalah: ['ID sama dengan isi berbeda. Periksa urutan perubahan di sumber.'],
        });
      }
      continue;
    }

    lolos.push(first.order);
    for (const { order } of group.slice(1)) {
      berulang.push({
        nomor: order.nomor,
        id: order.id,
        sama_dengan: first.order.nomor,
      });
    }
  }

  const ringkasan = {
    masuk: orders.length,
    lolos: lolos.length,
    tinjau: tinjau.length,
    berulang: berulang.length,
    selesai: lolos.filter(order => order.orders.status === 'DELIVERED').length,
  };

  return { ringkasan, lolos, tinjau, berulang };
}

if (import.meta.main) {
  const input = process.argv[2] ?? new URL('./data/contoh.json', import.meta.url);
  const results = proses(readJson(input));
  const folder = mkdtempSync(resolve('hasil-'));

  for (const [name, contents] of Object.entries(results)) {
    writeJson(join(folder, name + '.json'), contents);
  }

  console.table(results.ringkasan);
  for (const order of results.tinjau) {
    console.log('Baris', order.nomor, order.masalah.join(' | '));
  }
  console.log('Buka folder', folder);
}
