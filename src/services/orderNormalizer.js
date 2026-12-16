export function extractOrders(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.orders)) return payload.orders;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.orders)) return payload.data.orders;
  return [];
}

export function normalizeOrder(order) {
  const receiver = order.receiver ?? order.customer ?? {};
  const price = order.price ?? {};
  const items = order.items ?? order.item_list ?? [];
  const total = firstNumber(
    price.total,
    price.eaterPayment,
    order.total_amount,
    order.total,
    order.total_price,
  );
  const orderId = firstText(order.orderID, order.order_id, order.id, order.order_sn);
  const orderNumber = firstText(
    order.shortOrderNumber,
    order.order_number,
    order.order_sn,
    order.orderID,
    order.order_id,
    order.id,
  );
  const address = receiver.address;

  const normalized = {
    id: `grabfood-${orderId}`,
    platform: 'GrabFood',
    orderId,
    orderNumber,
    status: firstText(order.orderState, order.status, order.order_status, 'UNKNOWN').toUpperCase(),
    orderTime: firstText(order.orderTime, order.create_time, order.created_at, order.order_date),
    customer: {
      name: firstText(receiver.name, receiver.username, order.customer_name, 'Pelanggan'),
      phone: firstText(receiver.phones, receiver.phone, order.phone),
      address: typeof address === 'string'
        ? address
        : firstText(address?.address, address?.full_address, receiver.full_address),
    },
    items: Array.isArray(items) ? items.map(normalizeItem) : [],
    total,
    currency: firstText(order.currency?.code, order.currency, 'IDR'),
    notes: firstText(
      address?.deliveryInstruction,
      order.note,
      order.message_to_seller,
      order.shipping?.delivery_instruction,
    ),
    source: 'grabfood',
  };
  Object.defineProperty(normalized, 'sourceData', { value: order });
  return normalized;
}

function normalizeItem(item) {
  return {
    id: firstText(item.id, item.item_id, item.grabItemID, item.itemid),
    name: firstText(item.name, item.item_name, 'Menu'),
    quantity: firstNumber(item.quantity, item.amount, 1),
    unitPrice: firstNumber(item.price, item.item_price, item.unit_price),
    specifications: firstText(item.specifications, item.variation_name, item.notes),
  };
}

function firstText(...values) {
  const value = values.find((item) => typeof item === 'string' && item.trim());
  return value?.trim() ?? '';
}

function firstNumber(...values) {
  for (const value of values) {
    const number = Number(value);
    if (value !== undefined && value !== null && Number.isFinite(number)) return number;
  }
  return 0;
}
