export function extractOrders(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.orders)) return payload.orders;
  if (Array.isArray(payload?.response?.order_list)) return payload.response.order_list;
  if (Array.isArray(payload?.order_list)) return payload.order_list;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.orders)) return payload.data.orders;
  return [];
}

export function normalizeOrder(order, platform = 'GrabFood') {
  const isShopee = platform === 'Shopee';
  const receiver = order.receiver
    ?? order.customer
    ?? (isShopee ? order.recipient_address : {})
    ?? {};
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
  const address = isShopee ? receiver : receiver.address;

  const normalized = {
    id: `${platform.toLowerCase()}-${orderId}`,
    platform,
    orderId,
    orderNumber,
    status: normalizeStatus(
      firstText(order.orderState, order.status, order.order_status, 'UNKNOWN'),
      isShopee,
    ),
    orderTime: normalizeOrderTime(
      order.orderTime ?? order.create_time ?? order.created_at ?? order.order_date,
    ),
    customer: {
      name: firstText(
        receiver.name,
        receiver.username,
        order.buyer_username,
        order.customer_name,
        'Pelanggan',
      ),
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
    source: platform.toLowerCase(),
  };
  Object.defineProperty(normalized, 'sourceData', { value: order });
  return normalized;
}

function normalizeItem(item) {
  return {
    id: firstText(item.id, item.item_id, item.grabItemID, item.itemid, item.model_id),
    name: firstText(item.name, item.item_name, item.model_name, 'Menu'),
    quantity: firstNumber(item.quantity, item.amount, item.model_quantity_purchased, 1),
    unitPrice: firstNumber(
      item.price,
      item.item_price,
      item.unit_price,
      item.model_discounted_price,
      item.model_original_price,
    ),
    specifications: firstText(item.specifications, item.variation_name, item.notes),
  };
}

function normalizeStatus(status, isShopee) {
  const normalized = status.toUpperCase();
  if (!isShopee) return normalized;

  return {
    UNPAID: 'PENDING_PAYMENT',
    READY_TO_SHIP: 'ACCEPTED',
    PROCESSED: 'PROCESSING',
    SHIPPED: 'READY_FOR_COLLECTION',
    COMPLETED: 'DELIVERED',
    CANCELLED: 'CANCELLED',
  }[normalized] ?? normalized;
}

function normalizeOrderTime(value) {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) {
    const timestamp = Number(value);
    if (Number.isFinite(timestamp)) return new Date(timestamp * 1000).toISOString();
  }
  return typeof value === 'string' ? value : '';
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
