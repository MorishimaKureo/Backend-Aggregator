import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { ShopeeClient } from '../src/services/shopeeClient.js';
import { signOwnerToken } from '../src/services/jwt.js';
import { MemoryOrderRepository } from '../src/services/orderRepository.js';

const credentials = {
  baseUrl: 'http://shopee.test',
  partnerId: 'partner-1',
  partnerKey: 'partner-secret',
  accessToken: 'access-1',
  shopId: 'shop-1',
  now: () => 1_800_000_000_000,
};

test('Shopee client signs requests, paginates, and fetches order details', async () => {
  const calls = [];
  const client = new ShopeeClient({
    ...credentials,
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      calls.push(parsed);
      if (parsed.pathname.endsWith('get_order_list')) {
        const cursor = parsed.searchParams.get('cursor');
        return Response.json({
          error: '',
          response: cursor
            ? { more: false, next_cursor: '', order_list: [{ order_sn: 'SHP-2' }] }
            : { more: true, next_cursor: 'page-2', order_list: [{ order_sn: 'SHP-1' }] },
        });
      }
      return Response.json({
        error: '',
        response: {
          order_list: parsed.searchParams.get('order_sn_list')
            .split(',')
            .map((order_sn) => ({ order_sn, order_status: 'COMPLETED' })),
        },
      });
    },
  });

  const result = await client.getOrders();

  assert.deepEqual(result.orders.map((order) => order.order_sn), ['SHP-1', 'SHP-2']);
  assert.equal(calls.length, 3);
  for (const url of calls) {
    const apiPath = url.pathname;
    const expected = createHmac('sha256', credentials.partnerKey)
      .update(
        `${credentials.partnerId}${apiPath}1800000000${credentials.accessToken}${credentials.shopId}`,
      )
      .digest('hex');
    assert.equal(url.searchParams.get('sign'), expected);
    assert.equal(url.searchParams.get('partner_id'), credentials.partnerId);
    assert.equal(url.searchParams.get('shop_id'), credentials.shopId);
  }
  assert.equal(calls[0].searchParams.get('time_range_field'), 'update_time');
  assert.equal(calls[0].searchParams.get('time_to'), '1800000000');
  assert.equal(calls[1].searchParams.get('cursor'), 'page-2');
  assert.equal(calls[2].searchParams.get('order_sn_list'), 'SHP-1,SHP-2');
  assert.match(calls[2].searchParams.get('response_optional_fields'), /item_list/);
});

test('Shopee simulation sends a signed POST to the mock create-order endpoint', async () => {
  let request;
  const client = new ShopeeClient({
    ...credentials,
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return Response.json({ error: '', response: { order_sn: 'SHP-SIM-1' } });
    },
  });

  const result = await client.simulateOrder();

  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.body, undefined);
  assert.equal(request.url.pathname, '/api/v2/order/create_order');
  const expectedSign = createHmac('sha256', credentials.partnerKey)
    .update(
      `${credentials.partnerId}${request.url.pathname}1800000000${credentials.accessToken}${credentials.shopId}`,
    )
    .digest('hex');
  assert.equal(request.url.searchParams.get('sign'), expectedSign);
  assert.equal(result.response.order_sn, 'SHP-SIM-1');
});

test('Shopee status updates send a signed POST with the order and new status', async () => {
  let request;
  const client = new ShopeeClient({
    ...credentials,
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return Response.json({ error: '', response: { update_time: 1_800_000_001 } });
    },
  });

  const result = await client.updateOrderStatus('SHP-1', 'PROCESSED');

  assert.equal(request.options.method, 'POST');
  assert.equal(request.url.pathname, '/api/v2/order/update_order_status');
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(request.options.body), {
    order_sn: 'SHP-1',
    order_status: 'PROCESSED',
  });
  const expectedSign = createHmac('sha256', credentials.partnerKey)
    .update(
      `${credentials.partnerId}${request.url.pathname}1800000000${credentials.accessToken}${credentials.shopId}`,
    )
    .digest('hex');
  assert.equal(request.url.searchParams.get('sign'), expectedSign);
  assert.equal(result.response.update_time, 1_800_000_001);
});

test('Shopee orders are normalized and included in aggregator order results', async () => {
  const orderRepository = new MemoryOrderRepository();
  const shopeeOrder = {
    order_sn: 'SHP-ORDER-1',
    order_status: 'COMPLETED',
    create_time: 1_800_000_000,
    currency: 'IDR',
    total_amount: 42000,
    buyer_username: 'sari-shop',
    recipient_address: {
      name: 'Sari',
      phone: '08123456789',
      full_address: 'Bandung',
    },
    item_list: [{
      item_id: 123,
      item_name: 'Kopi Susu',
      model_id: 456,
      model_quantity_purchased: 2,
      model_discounted_price: 21000,
    }],
    note: 'Less ice',
  };
  const app = createApp({
    grabClient: {
      getOrders: async () => ({ orders: [] }),
    },
    shopeeClient: {
      getOrders: async () => ({ orders: [shopeeOrder] }),
    },
    orderRepository,
    ownerUsername: 'owner',
    ownerPassword: 'owner-password',
    jwtSecret: 'test-jwt-secret',
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/orders?platform=Shopee`, {
      headers: { Authorization: `Bearer ${signOwnerToken('owner', 'test-jwt-secret')}` },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.pagination.total, 1);
    assert.equal(body.data[0].id, 'shopee-SHP-ORDER-1');
    assert.equal(body.data[0].platform, 'Shopee');
    assert.equal(body.data[0].status, 'DELIVERED');
    assert.equal(body.data[0].orderTime, '2027-01-15T08:00:00.000Z');
    assert.equal(body.data[0].customer.name, 'Sari');
    assert.equal(body.data[0].customer.address, 'Bandung');
    assert.equal(body.data[0].items[0].quantity, 2);
    assert.equal(body.data[0].items[0].unitPrice, 21000);
    assert.equal(body.data[0].notes, 'Less ice');
    assert.equal(body.sources.find((source) => source.platform === 'Shopee').status, 'connected');
    assert.equal((await orderRepository.list()).length, 1);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
