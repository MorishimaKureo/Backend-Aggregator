import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { GrabFoodClient } from '../src/services/grabFoodClient.js';

const sampleOrders = [
  {
    orderID: 'GRAB-1',
    shortOrderNumber: 'GF-1',
    orderState: 'DELIVERED',
    orderTime: '2026-12-01T10:00:00.000Z',
    receiver: { name: 'Sari', address: { address: 'Bandung', deliveryInstruction: 'Pintu depan' } },
    items: [{ id: 'm1', name: 'Kopi Susu', quantity: 2, price: 18000 }],
    price: { total: 36000 },
  },
  {
    orderID: 'GRAB-2',
    shortOrderNumber: 'GF-2',
    orderState: 'PROCESSING',
    orderTime: '2026-12-02T10:00:00.000Z',
    receiver: { name: 'Dewi' },
    items: [{ id: 'm2', name: 'Matcha Latte', quantity: 1, price: 22000 }],
    price: { total: 22000 },
  },
  {
    orderID: 'GRAB-3',
    shortOrderNumber: 'GF-3',
    orderState: 'CANCELLED',
    orderTime: '2026-12-03T10:00:00.000Z',
    receiver: { name: 'Budi' },
    items: [],
    price: { total: 12000 },
  },
];

async function withServer(grabClient, run) {
  const server = createServer(createApp({ grabClient }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    const closed = new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    server.closeAllConnections();
    await closed;
  }
}

function fakeGrabClient(overrides = {}) {
  return {
    getOrders: async () => ({ orders: sampleOrders }),
    getMenu: async () => ({ success: true, data: [{ id: 'm1', name: 'Kopi Susu' }] }),
    simulateOrder: async () => ({ orderBaru: sampleOrders[1] }),
    updateOrderStatus: async (id, status) => ({
      order: { ...sampleOrders[0], orderID: id, orderState: status },
    }),
    ...overrides,
  };
}

test('dashboard returns normalized operational summary', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/dashboard`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.summary.totalOrders, 3);
    assert.equal(body.summary.activeOrders, 1);
    assert.equal(body.summary.completedOrders, 1);
    assert.equal(body.summary.revenue, 36000);
    const normalized = body.recentOrders.find((order) => order.orderId === 'GRAB-1');
    assert.equal(normalized.platform, 'GrabFood');
    assert.equal(normalized.items[0].quantity, 2);
    assert.deepEqual(normalized.customer, {
      name: 'Sari',
      phone: '',
      address: 'Bandung',
    });
  });
});

test('orders support filters, search, pagination, and history', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const listResponse = await fetch(
      `${baseUrl}/api/orders?platform=GrabFood&status=PROCESSING&search=matcha&pageSize=1`,
    );
    const list = await listResponse.json();
    assert.equal(list.pagination.total, 1);
    assert.equal(list.data[0].orderNumber, 'GF-2');

    const historyResponse = await fetch(`${baseUrl}/api/orders/history`);
    const history = await historyResponse.json();
    assert.deepEqual(history.data.map((order) => order.status), ['CANCELLED', 'DELIVERED']);
  });
});

test('notifications return recently received orders and validate the time cursor', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const invalid = await fetch(`${baseUrl}/api/notifications?since=invalid-date`);
    assert.equal(invalid.status, 400);

    const response = await fetch(
      `${baseUrl}/api/notifications?since=2026-12-01T00%3A00%3A00.000Z`,
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data.map((order) => order.orderId), ['GRAB-3', 'GRAB-2', 'GRAB-1']);
  });
});

test('stored orders remain available when an upstream source is temporarily unavailable', async () => {
  let requests = 0;
  const grabClient = fakeGrabClient({
    getOrders: async () => {
      requests += 1;
      if (requests > 1) throw new Error('upstream unavailable');
      return { orders: [sampleOrders[0]] };
    },
  });

  await withServer(grabClient, async (baseUrl) => {
    await fetch(`${baseUrl}/api/orders`);
    const response = await fetch(`${baseUrl}/api/orders`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data[0].orderId, 'GRAB-1');
    assert.equal(body.sources[0].status, 'error');
  });
});

test('order status is validated and forwarded to GrabFood', async () => {
  let updated;
  const grabClient = fakeGrabClient({
    updateOrderStatus: async (id, status) => {
      updated = { id, status };
      return { order: { ...sampleOrders[1], orderID: id, orderState: status } };
    },
  });

  await withServer(grabClient, async (baseUrl) => {
    const invalid = await fetch(`${baseUrl}/api/orders/GRAB-2/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'UNKNOWN' }),
    });
    assert.equal(invalid.status, 400);

    const valid = await fetch(`${baseUrl}/api/orders/GF-2/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderState: 'READY_FOR_COLLECTION' }),
    });
    const body = await valid.json();
    assert.equal(valid.status, 200);
    assert.deepEqual(updated, { id: 'GRAB-2', status: 'READY_FOR_COLLECTION' });
    assert.equal(body.data.status, 'READY_FOR_COLLECTION');
  });
});

test('GrabFood client requests and caches a server-side OAuth token', async () => {
  const calls = [];
  const client = new GrabFoodClient({
    baseUrl: 'http://grab.test',
    clientId: 'backend-client',
    clientSecret: 'backend-secret',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/oauth/token')) {
        return Response.json({ access_token: 'issued-token', expires_in: 3600 });
      }
      return Response.json({ orders: [] });
    },
  });

  await client.getOrders();
  await client.getMenu();

  assert.equal(calls.filter(({ url }) => url.endsWith('/oauth/token')).length, 1);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer issued-token');
  assert.equal(JSON.parse(calls[0].options.body).client_secret, 'backend-secret');
});
