import { findCatalogEntry } from '../../../src/services/menuLookup.js';

export function kodeMenu(item, catalog) {
  return findCatalogEntry(item, catalog)?.id ?? null;
}

function matchesSimulatorPrice(price, items) {
  const amounts = [price.subtotal, price.deliveryFee, price.merchantFundPromo];
  const validAmounts = amounts.every(value => Number.isSafeInteger(value) && value >= 0);
  if (!validAmounts || price.tax !== 0) return false;

  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  const total = subtotal + price.deliveryFee - price.merchantFundPromo;

  return price.subtotal === subtotal && price.total === total && price.eaterPayment === total;
}

export function matchOrder(record, catalog) {
  const { orders, order_items } = record;
  const errors = [];

  if (record.merchant_code !== catalog.merchantID) errors.push('merchant berbeda');
  if (orders.currency?.code !== 'IDR') errors.push('mata uang belum pasti');
  if (!matchesSimulatorPrice(orders.price, order_items)) {
    errors.push('rincian harga berbeda dari rumus simulator');
  }

  const items = order_items.map(item => ({
    ...item,
    external_menu_id: kodeMenu(item, catalog.data),
  }));

  if (items.some(item => !item.external_menu_id)) errors.push('kode menu belum cocok');
  return { items, errors };
}
