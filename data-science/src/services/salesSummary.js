export function createSalesSummary() {
  return {
    jumlah: 0,
    pembayaran: Object.create(null),
    subtotal: 0,
    ongkir: 0,
    promo: 0,
    total: 0,
    unit_per_menu: Object.create(null),
  };
}

export function recordSale(summary, order, items) {
  const payment = order.payment_type ?? 'Tidak tersedia';
  const { pembayaran, unit_per_menu } = summary;

  // Ongkir dan promo berlaku sekali per pesanan, meskipun ada beberapa item.
  summary.jumlah++;
  summary.subtotal += order.price.subtotal;
  summary.ongkir += order.price.deliveryFee;
  summary.promo += order.price.merchantFundPromo;
  summary.total += order.total;
  pembayaran[payment] = (pembayaran[payment] ?? 0) + 1;

  for (const item of items) {
    const name = item.item_name;
    unit_per_menu[name] = (unit_per_menu[name] ?? 0) + item.quantity;
  }
}
