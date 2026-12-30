import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { GrabFoodClient } from '../src/services/grabFoodClient.js';
import { AIServiceClient } from '../src/services/aiServiceClient.js';
import { signOwnerToken } from '../src/services/jwt.js';
import { MemoryOrderRepository } from '../src/services/orderRepository.js';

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

async function withServer(grabClient, run, appOptions = {}) {
  const server = createServer(createApp({
    grabClient,
    ownerUsername: 'owner',
    ownerPassword: 'owner-password',
    jwtSecret: 'test-jwt-secret',
    ...appOptions,
  }));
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

async function ownerFetch(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Bearer ${signTestToken()}`,
    },
  });
  return response;
}

function signTestToken() {
  return signOwnerToken('owner', 'test-jwt-secret');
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
    const response = await ownerFetch(baseUrl, '/api/dashboard');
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
    const listResponse = await ownerFetch(
      baseUrl,
      '/api/orders?platform=GrabFood&status=PROCESSING&search=matcha&pageSize=1',
    );
    const list = await listResponse.json();
    assert.equal(list.pagination.total, 1);
    assert.equal(list.data[0].orderNumber, 'GF-2');

    const historyResponse = await ownerFetch(baseUrl, '/api/orders/history');
    const history = await historyResponse.json();
    assert.deepEqual(history.data.map((order) => order.status), ['CANCELLED', 'DELIVERED']);
  });
});

test('public website checkout is saved on the backend at server menu prices', async () => {
  const orderRepository = new MemoryOrderRepository();
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { name: 'Sari', phone: '+628123456789' },
        items: [{ id: 'p1', quantity: 2, price: 1 }],
        notes: 'Less ice',
      }),
    });
    const { data: created } = await response.json();

    assert.equal(response.status, 201);
    assert.match(created.orderId, /^TN-/);
    assert.equal(created.platform, 'Website');
    assert.equal(created.status, 'PENDING_PAYMENT');
    assert.equal(created.paymentStatus, 'pending');
    assert.equal(created.total, 30000);
    assert.equal(created.items[0].unitPrice, 15000);

    const listResponse = await ownerFetch(baseUrl, '/api/orders?platform=Website');
    const list = await listResponse.json();
    assert.equal(list.data.length, 1);
    assert.equal(list.data[0].orderId, created.orderId);
  }, { orderRepository });
});

test('website checkout rejects unknown menu items and invalid quantities', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    for (const item of [{ id: 'unknown', quantity: 1 }, { id: 'p1', quantity: 0 }]) {
      const response = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: { name: 'Sari', phone: '08123456789' },
          items: [item],
        }),
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'invalid_order');
    }
  });
});

test('unpaid website orders cannot be forwarded to the GrabFood status API', async () => {
  const orderRepository = new MemoryOrderRepository();
  let statusUpdateCalled = false;
  const grabClient = fakeGrabClient({
    updateOrderStatus: async () => {
      statusUpdateCalled = true;
      return { order: sampleOrders[0] };
    },
  });

  await withServer(grabClient, async (baseUrl) => {
    const checkout = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { name: 'Sari', phone: '08123456789' },
        items: [{ id: 'p1', quantity: 1 }],
      }),
    });
    const { data: created } = await checkout.json();
    const response = await ownerFetch(
      baseUrl,
      `/api/orders/${encodeURIComponent(created.orderId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'PROCESSING' }),
      },
    );

    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'website_order_payment_pending');
    assert.equal(statusUpdateCalled, false);
  }, { orderRepository });
});

test('owner confirms website payment before changing operational status', async () => {
  const orderRepository = new MemoryOrderRepository();
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const checkout = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { name: 'Sari', phone: '08123456789' },
        items: [{ id: 'p1', quantity: 1 }],
      }),
    });
    const { data: created } = await checkout.json();
    const paymentPath = `/api/orders/${encodeURIComponent(created.orderId)}/payment`;

    const unauthorized = await fetch(`${baseUrl}${paymentPath}`, { method: 'PATCH' });
    assert.equal(unauthorized.status, 401);

    const paymentResponse = await ownerFetch(baseUrl, paymentPath, { method: 'PATCH' });
    const paymentResult = await paymentResponse.json();
    assert.equal(paymentResponse.status, 200);
    assert.equal(paymentResult.data.paymentStatus, 'paid');
    assert.equal(paymentResult.data.status, 'ACCEPTED');

    const duplicate = await ownerFetch(baseUrl, paymentPath, { method: 'PATCH' });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error, 'website_order_payment_not_pending');

    const statusResponse = await ownerFetch(
      baseUrl,
      `/api/orders/${encodeURIComponent(created.orderId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'PROCESSING' }),
      },
    );
    const statusResult = await statusResponse.json();
    assert.equal(statusResponse.status, 200);
    assert.equal(statusResult.data.status, 'PROCESSING');
    assert.equal(statusResult.data.paymentStatus, 'paid');
  }, { orderRepository });
});

test('notifications return recently received orders and validate the time cursor', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const invalid = await ownerFetch(baseUrl, '/api/notifications?since=invalid-date');
    assert.equal(invalid.status, 400);

    const response = await ownerFetch(
      baseUrl,
      '/api/notifications?since=2026-12-01T00%3A00%3A00.000Z',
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
    await ownerFetch(baseUrl, '/api/orders');
    const response = await ownerFetch(baseUrl, '/api/orders');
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
    const invalid = await ownerFetch(baseUrl, '/api/orders/GRAB-2/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'UNKNOWN' }),
    });
    assert.equal(invalid.status, 400);

    const valid = await ownerFetch(baseUrl, '/api/orders/GF-2/status', {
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

test('Shopee status updates map aggregator status and persist the updated order', async () => {
  const sourceOrder = {
    order_sn: 'SHP-1',
    order_status: 'READY_TO_SHIP',
    create_time: 1_800_000_000,
    total_amount: 25000,
    item_list: [],
  };
  let forwarded;
  const orderRepository = new MemoryOrderRepository();
  const shopeeClient = {
    getOrders: async () => ({ orders: [sourceOrder] }),
    updateOrderStatus: async (orderSn, status) => {
      forwarded = { orderSn, status };
      sourceOrder.order_status = status;
      return { response: { update_time: 1_800_000_001 } };
    },
  };

  await withServer(fakeGrabClient({ getOrders: async () => ({ orders: [] }) }), async (baseUrl) => {
    const response = await ownerFetch(baseUrl, '/api/orders/SHP-1/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'PROCESSING' }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(forwarded, { orderSn: 'SHP-1', status: 'PROCESSED' });
    assert.equal(body.data.platform, 'Shopee');
    assert.equal(body.data.status, 'PROCESSING');
    assert.equal((await orderRepository.list())[0].status, 'PROCESSING');
  }, { orderRepository, shopeeClient });
});

test('order simulation randomly selects GrabFood, Shopee, or both', async () => {
  const choices = [0, 0.5, 0.9];
  let grabCalls = 0;
  let shopeeCalls = 0;
  const grabClient = fakeGrabClient({
    simulateOrder: async () => {
      grabCalls += 1;
      return { orderBaru: sampleOrders[1] };
    },
  });
  const shopeeClient = {
    simulateOrder: async () => {
      shopeeCalls += 1;
      return { response: { order_sn: 'SHP-SIM-1' } };
    },
  };

  await withServer(grabClient, async (baseUrl) => {
    const grab = await fetch(`${baseUrl}/api/orders/simulate`, { method: 'POST' });
    const grabBody = await grab.json();
    assert.equal(grabBody.platform, 'GrabFood');
    assert.equal(grabBody.data.orderBaru.orderID, 'GRAB-2');

    const shopee = await fetch(`${baseUrl}/api/orders/simulate`, { method: 'POST' });
    const shopeeBody = await shopee.json();
    assert.equal(shopeeBody.platform, 'Shopee');
    assert.equal(shopeeBody.data.response.order_sn, 'SHP-SIM-1');

    const both = await fetch(`${baseUrl}/api/orders/simulate`, { method: 'POST' });
    const bothBody = await both.json();
    assert.equal(bothBody.platform, 'both');
    assert.equal(bothBody.data.grabFood.orderBaru.orderID, 'GRAB-2');
    assert.equal(bothBody.data.shopee.response.order_sn, 'SHP-SIM-1');
    assert.equal(grabCalls, 2);
    assert.equal(shopeeCalls, 2);
  }, {
    nodeEnv: 'development',
    random: () => choices.shift(),
    shopeeClient,
  });
});

test('order simulation skips owner auth only in development mode', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const simulated = await fetch(`${baseUrl}/api/orders/simulate`, {
      method: 'POST',
    });
    assert.equal(simulated.status, 201);

    const dashboard = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(dashboard.status, 401);
  }, { nodeEnv: 'development', random: () => 0 });

  await withServer(fakeGrabClient(), async (baseUrl) => {
    const simulated = await fetch(`${baseUrl}/api/orders/simulate`, {
      method: 'POST',
    });
    assert.equal(simulated.status, 401);
  }, { nodeEnv: 'production' });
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

test('only the configured owner can log in and access owner endpoints', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const denied = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(denied.status, 401);
    const malformedToken = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: 'Bearer bnVsbA.bnVsbA.invalid' },
    });
    assert.equal(malformedToken.status, 401);

    const invalidLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'customer', password: 'owner-password' }),
    });
    assert.equal(invalidLogin.status, 401);

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'owner-password' }),
    });
    const body = await login.json();
    assert.equal(login.status, 200);
    assert.equal(body.tokenType, 'Bearer');

    const dashboard = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${body.token}` },
    });
    assert.equal(dashboard.status, 200);
  });
});

test('chat sessions validate customer identity and accept messages without owner auth', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const invalid = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sari' }),
    });
    assert.equal(invalid.status, 400);
    const invalidSessionId = await fetch(`${baseUrl}/api/chat/sessions/not-an-id/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageText: 'Halo' }),
    });
    assert.equal(invalidSessionId.status, 400);

    const created = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sari', phone: '+628123456789' }),
    });
    const sessionBody = await created.json();
    assert.equal(created.status, 201);
    assert.equal(sessionBody.data.sessionType, 'CUSTOMER');

    const message = await fetch(
      `${baseUrl}/api/chat/sessions/${sessionBody.data.chatSessionId}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageText: 'Apa menu hari ini?' }),
      },
    );
    const messageBody = await message.json();
    assert.equal(message.status, 201);
    assert.equal(messageBody.data.senderRole, 'CUSTOMER');
    assert.equal(messageBody.data.messageText, 'Apa menu hari ini?');
  });
});

test('chat sessions can be created for anonymous frontend visitors', async () => {
  await withServer(fakeGrabClient(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: 'frontend-visitor-123' }),
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.data.customerId, null);
    assert.equal(body.data.visitorId, 'frontend-visitor-123');
  });
});

test('database schema permission errors are explained to chat clients', async () => {
  const orderRepository = {
    startChatSession: async () => {
      const error = new Error('permission denied for schema public');
      error.code = '42501';
      throw error;
    },
  };

  await withServer(fakeGrabClient(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: 'frontend-visitor-123' }),
    });
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.error, 'database_permission_denied');
    assert.match(body.message, /izin CREATE pada schema public/);
  }, { orderRepository });
});

test('database migration errors explain how to initialize the schema', async () => {
  const orderRepository = {
    save: async () => {},
    list: async () => {
      const error = new Error('Skema database belum lengkap. Jalankan npm run db:migrate.');
      error.code = 'database_not_migrated';
      throw error;
    },
  };

  await withServer(fakeGrabClient(), async (baseUrl) => {
    const response = await ownerFetch(baseUrl, '/api/orders');
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.error, 'database_not_migrated');
    assert.match(body.message, /npm run db:migrate/);
  }, { orderRepository });
});

test('chat messages use the AI service and return its reply', async () => {
  const calls = [];
  const aiClient = new AIServiceClient({
    baseUrl: 'http://ai.test/',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const { session_id: sessionId } = JSON.parse(options.body);
      return Response.json({
        session_id: sessionId,
        intent: 'tanya_produk',
        confidence: 0.91,
        reply: 'Es Kopi Susu tersedia.',
        escalated: false,
        order_info: null,
      });
    },
  });

  await withServer(fakeGrabClient(), async (baseUrl) => {
    const created = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: 'frontend-visitor-123' }),
    });
    const sessionBody = await created.json();
    const sessionId = sessionBody.data.chatSessionId;

    const response = await fetch(`${baseUrl}/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageText: 'Ada menu kopi?' }),
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://ai.test/chat');
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      session_id: sessionId,
      visitor_id: 'frontend-visitor-123',
      session_type: 'customer',
      message: 'Ada menu kopi?',
    });
    assert.equal(body.data.reply, 'Es Kopi Susu tersedia.');
    assert.equal(body.data.intent, 'tanya_produk');
    assert.equal(body.data.degraded, false);

    const tooLong = await fetch(`${baseUrl}/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageText: 'a'.repeat(1001) }),
    });
    assert.equal(tooLong.status, 400);
    assert.equal(calls.length, 1);
  }, { aiClient });
});

test('chat endpoint forwards graceful AI fallback replies', async () => {
  const aiClient = new AIServiceClient({
    baseUrl: 'http://ai.test',
    fetchImpl: async (_url, options) => {
      const { session_id: sessionId } = JSON.parse(options.body);
      return Response.json({
        session_id: sessionId,
        intent: 'tanya_produk',
        confidence: 0.91,
        reply: 'Coba beberapa saat lagi ya.',
        escalated: false,
        order_info: null,
      }, { status: 503 });
    },
  });

  await withServer(fakeGrabClient(), async (baseUrl) => {
    const created = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: 'frontend-visitor-123' }),
    });
    const { data: session } = await created.json();
    const response = await fetch(
      `${baseUrl}/api/chat/sessions/${session.chatSessionId}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageText: 'Ada menu kopi?' }),
      },
    );
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.data.reply, 'Coba beberapa saat lagi ya.');
    assert.equal(body.data.degraded, true);
  }, { aiClient });
});
