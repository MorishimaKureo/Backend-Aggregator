import test from 'node:test';
import assert from 'node:assert/strict';
import { findCatalogEntry } from '../src/services/menuLookup.js';

const catalog = [{ id: 'MN-01', name: 'Latte' }, { id: 'MN-02', name: 'Matcha' }];
const item = { id: 'item-1', name: 'Latte', grabItemID: 'IDGFSTI-MN-01-1234' };

test('Legacy simulator maps item position to the catalog without changing source ID', () => {
  assert.equal(findCatalogEntry(item, catalog).id, 'MN-01');
  assert.equal(item.id, 'item-1');
});

test('An explicit menuID takes priority over an embedded code', () => {
  const explicit = { ...item, menuID: 'MN-02', name: 'Matcha' };
  assert.equal(findCatalogEntry(explicit, catalog).id, 'MN-02');
});

test('Ambiguous matches and unknown catalog entries remain unlinked', () => {
  assert.equal(findCatalogEntry({ ...item, id: 'MN-02' }, catalog), null);
  assert.equal(findCatalogEntry(item, []), null);
  assert.equal(findCatalogEntry({ ...item, name: 'Different' }, catalog), null);
});

test('Saving an order keeps the line ID and links the menu for that merchant', async () => {
  const { PostgresOrderRepository } = await import('../src/services/orderRepository.js');
  const repository = new PostgresOrderRepository('test');
  let inserted;
  const client = {
    async query(sql, values) {
      if (sql.includes('INSERT INTO merchants')) return { rows: [{ merchant_id: 7 }] };
      if (sql.includes('INSERT INTO orders')) return { rows: [{ order_pk: 42 }] };
      if (sql.includes('SELECT menu_id')) {
        assert.deepEqual(values, [7, 'item-1', 'MN-01']);
        return { rows: [{ ...catalog[0], menu_id: 23 }] };
      }
      if (sql.includes('INSERT INTO order_items')) inserted = values;
      return { rows: [] };
    },
    release() {},
  };

  repository.ready = Promise.resolve();
  repository.pool = { connect: async () => client };
  await repository.save([{
    id: 'test-42',
    status: 'ACCEPTED',
    items: [{ name: 'Latte', quantity: 1, unitPrice: 15000 }],
    sourceData: { merchantID: 'test', items: [item] },
  }]);

  assert.deepEqual(inserted.slice(0, 4), [42, 23, 'item-1', item.grabItemID]);
});

test('Saving a Website order writes pending payment and its line items transactionally', async () => {
  const { PostgresOrderRepository } = await import('../src/services/orderRepository.js');
  const repository = new PostgresOrderRepository('test');
  const statements = [];
  const client = {
    async query(sql, values) {
      statements.push({ sql, values });
      if (sql.includes('INSERT INTO merchants')) return { rows: [{ merchant_id: 7 }] };
      if (sql.includes('INSERT INTO customers')) return { rows: [{ customer_id: 8 }] };
      if (sql.includes('INSERT INTO orders')) return { rows: [{ order_pk: 42 }] };
      return { rows: [] };
    },
    release() {},
  };
  repository.ready = Promise.resolve();
  repository.pool = { connect: async () => client };

  await repository.createWebsiteOrder({
    id: 'TN-test',
    orderTime: '2026-12-01T10:00:00.000Z',
    status: 'PENDING_PAYMENT',
    paymentStatus: 'pending',
    platform: 'Website',
    customer: { name: 'Sari', phone: '08123456789' },
    items: [{ id: 'p1', name: 'Butterscotch Coffee Latte', quantity: 2, unitPrice: 15000 }],
    total: 30000,
    currency: 'IDR',
    notes: '',
  });

  assert.ok(statements.some(({ sql, values }) =>
    sql.includes('payment_status') && values.includes('pending'),
  ));
  assert.deepEqual(
    statements.find(({ sql }) => sql.includes('INSERT INTO order_items')).values,
    [42, 'p1', 'Butterscotch Coffee Latte', 2, 15000],
  );
  assert.equal(statements[0].sql, 'BEGIN');
  assert.equal(statements.at(-1).sql, 'COMMIT');
});

test('Confirming a Website payment locks and updates the order transactionally', async () => {
  const { PostgresOrderRepository } = await import('../src/services/orderRepository.js');
  const repository = new PostgresOrderRepository('test');
  const statements = [];
  const client = {
    async query(sql, values) {
      statements.push({ sql, values });
      if (sql.includes('SELECT order_pk, platform, payment_status')) {
        return {
          rows: [{ order_pk: 42, platform: 'Website', payment_status: 'pending' }],
        };
      }
      return { rows: [] };
    },
    release() {},
  };
  repository.ready = Promise.resolve();
  repository.pool = { connect: async () => client };

  assert.equal(await repository.confirmWebsitePayment('TN-test'), true);
  assert.match(statements[1].sql, /FOR UPDATE/);
  assert.ok(statements.some(({ sql }) => sql.includes("payment_status = 'paid'")));
  assert.ok(statements.some(({ sql, values }) =>
    sql.includes('website_payment_confirmation') && values[0] === 42,
  ));
  assert.equal(statements.at(-1).sql, 'COMMIT');
});
