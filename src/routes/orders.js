import { Router } from 'express';
import { extractOrders, normalizeOrder } from '../services/orderNormalizer.js';

const allowedStatuses = new Set([
  'ACCEPTED',
  'ALLOCATING',
  'PROCESSING',
  'READY_FOR_COLLECTION',
  'DELIVERED',
  'CANCELLED',
]);

const shopeeStatuses = {
  ACCEPTED: 'READY_TO_SHIP',
  PROCESSING: 'PROCESSED',
  READY_FOR_COLLECTION: 'SHIPPED',
  DELIVERED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

export function createOrderRouter({
  grabClient,
  shopeeClient,
  orderRepository,
  random = Math.random,
}) {
  const router = Router();

  router.get('/menu', async (req, res, next) => {
    try {
      const menu = await grabClient.getMenu();
      await orderRepository.saveMenu(menu);
      res.json(menu);
    } catch (error) {
      next(error);
    }
  });

  router.get('/orders', async (req, res, next) => {
    try {
      const { orders, sources } = await loadOrders(grabClient, shopeeClient, orderRepository);
      const filtered = filterOrders(orders, req.query);
      const page = positiveInteger(req.query.page, 1);
      const pageSize = Math.min(positiveInteger(req.query.pageSize, 25), 100);
      const start = (page - 1) * pageSize;

      res.json({
        success: true,
        data: filtered.slice(start, start + pageSize),
        pagination: {
          page,
          pageSize,
          total: filtered.length,
          totalPages: Math.ceil(filtered.length / pageSize),
        },
        sources,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/orders/history', async (req, res, next) => {
    try {
      const { orders, sources } = await loadOrders(grabClient, shopeeClient, orderRepository);
      const history = orders.filter((order) => ['DELIVERED', 'CANCELLED'].includes(order.status));
      const filtered = filterOrders(history, req.query);
      const page = positiveInteger(req.query.page, 1);
      const pageSize = Math.min(positiveInteger(req.query.pageSize, 25), 100);
      const start = (page - 1) * pageSize;

      res.json({
        success: true,
        data: filtered.slice(start, start + pageSize),
        pagination: {
          page,
          pageSize,
          total: filtered.length,
          totalPages: Math.ceil(filtered.length / pageSize),
        },
        sources,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/dashboard', async (req, res, next) => {
    try {
      const { orders, sources } = await loadOrders(grabClient, shopeeClient, orderRepository);
      const byStatus = {};
      const byPlatform = {};
      for (const order of orders) {
        byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
        byPlatform[order.platform] = (byPlatform[order.platform] ?? 0) + 1;
      }

      res.json({
        success: true,
        summary: {
          totalOrders: orders.length,
          activeOrders: orders.filter((order) => !['DELIVERED', 'CANCELLED'].includes(order.status)).length,
          completedOrders: byStatus.DELIVERED ?? 0,
          cancelledOrders: byStatus.CANCELLED ?? 0,
          revenue: orders
            .filter((order) => order.status === 'DELIVERED')
            .reduce((sum, order) => sum + order.total, 0),
          byStatus,
          byPlatform,
        },
        recentOrders: orders.slice(0, 5),
        sources,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/notifications', async (req, res, next) => {
    try {
      const since = req.query.since ? Date.parse(String(req.query.since)) : Date.now() - 5 * 60 * 1000;
      if (!Number.isFinite(since)) {
        return res.status(400).json({
          error: 'invalid_since',
          message: 'Parameter since harus berupa tanggal ISO yang valid.',
        });
      }

      const { orders, sources } = await loadOrders(grabClient, shopeeClient, orderRepository);
      const data = orders.filter((order) => {
        const orderTime = Date.parse(order.orderTime);
        return Number.isFinite(orderTime) && orderTime > since;
      });
      res.json({ success: true, data, sources, checkedAt: new Date().toISOString() });
    } catch (error) {
      next(error);
    }
  });

  router.get('/orders/:id', async (req, res, next) => {
    try {
      const { orders, sources } = await loadOrders(grabClient, shopeeClient, orderRepository);
      const order = orders.find((item) =>
        item.orderId === req.params.id || item.orderNumber === req.params.id,
      );
      if (!order) {
        return res.status(404).json({
          error: 'order_not_found',
          message: `Pesanan ${req.params.id} tidak ditemukan.`,
        });
      }
      res.json({ success: true, data: order, sources });
    } catch (error) {
      next(error);
    }
  });

  router.post('/orders/simulate', async (req, res, next) => {
    try {
      const platforms = ['GrabFood', 'Shopee', 'both'];
      const platform = platforms[Math.floor(random() * platforms.length)];
      const data = {};

      if (platform === 'GrabFood' || platform === 'both') {
        data.grabFood = await grabClient.simulateOrder();
        const newOrder = data.grabFood.orderBaru ?? data.grabFood.order;
        if (newOrder) {
          await orderRepository.save([normalizeOrder(newOrder)]);
        }
      }

      if (platform === 'Shopee' || platform === 'both') {
        data.shopee = await shopeeClient.simulateOrder();
      }

      res.status(201).json({
        success: true,
        platform,
        data: platform === 'GrabFood' ? data.grabFood
          : platform === 'Shopee' ? data.shopee
            : data,
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/orders/:id/payment', async (req, res, next) => {
    try {
      const { orders } = await loadOrders(grabClient, shopeeClient, orderRepository);
      const order = orders.find((item) =>
        item.orderId === req.params.id || item.orderNumber === req.params.id,
      );
      if (!order) {
        return res.status(404).json({
          error: 'order_not_found',
          message: `Pesanan ${req.params.id} tidak ditemukan.`,
        });
      }
      if (order.platform !== 'Website') {
        return res.status(409).json({
          error: 'website_payment_confirmation_unsupported',
          message: 'Konfirmasi pembayaran manual hanya tersedia untuk pesanan Website.',
        });
      }
      if (order.paymentStatus !== 'pending') {
        return res.status(409).json({
          error: 'website_order_payment_not_pending',
          message: 'Pembayaran pesanan ini sudah dikonfirmasi atau tidak menunggu pembayaran.',
        });
      }

      const confirmed = await orderRepository.confirmWebsitePayment(order.id);
      if (!confirmed) {
        return res.status(409).json({
          error: 'website_order_payment_not_pending',
          message: 'Status pembayaran sudah berubah. Muat ulang pesanan sebelum mencoba lagi.',
        });
      }

      res.json({
        success: true,
        data: {
          ...order,
          status: 'ACCEPTED',
          paymentStatus: 'paid',
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/orders/:id/status', async (req, res, next) => {
    try {
      const status = String(req.body?.status ?? req.body?.orderState ?? '').toUpperCase();
      if (!allowedStatuses.has(status)) {
        return res.status(400).json({
          error: 'invalid_status',
          message: `Status harus salah satu dari: ${[...allowedStatuses].join(', ')}.`,
        });
      }

      const { orders } = await loadOrders(grabClient, shopeeClient, orderRepository);
      const order = orders.find((item) =>
        item.orderId === req.params.id || item.orderNumber === req.params.id,
      );
      if (!order) {
        return res.status(404).json({
          error: 'order_not_found',
          message: `Pesanan ${req.params.id} tidak ditemukan.`,
        });
      }
      if (order.platform === 'Website' && order.paymentStatus !== 'paid') {
        return res.status(409).json({
          error: 'website_order_payment_pending',
          message: 'Pesanan Website hanya dapat diproses setelah pembayaran lunas.',
        });
      }
      let updatedOrder;
      if (order.platform === 'GrabFood') {
        const result = await grabClient.updateOrderStatus(order.orderId, status);
        updatedOrder = normalizeOrder(result.order ?? result);
      } else if (order.platform === 'Shopee') {
        const shopeeStatus = shopeeStatuses[status];
        if (!shopeeStatus) {
          return res.status(400).json({
            error: 'invalid_status_for_platform',
            message: `Status ${status} belum didukung untuk pesanan Shopee.`,
          });
        }

        await shopeeClient.updateOrderStatus(order.orderId, shopeeStatus);
        updatedOrder = { ...order, status };
        Object.defineProperty(updatedOrder, 'sourceData', {
          value: {
            ...(order.sourceData ?? order),
            order_status: shopeeStatus,
          },
        });
      } else if (order.platform === 'Website') {
        updatedOrder = { ...order, status };
      } else {
        return res.status(409).json({
          error: 'platform_status_update_unsupported',
          message: `Perubahan status pesanan ${order.platform} belum didukung melalui endpoint ini.`,
        });
      }
      await orderRepository.save([updatedOrder]);
      res.json({
        success: true,
        data: updatedOrder,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

async function loadOrders(grabClient, shopeeClient, orderRepository) {
  const sources = [];
  const orders = [];

  try {
    const result = await grabClient.getOrders();
    const grabOrders = extractOrders(result).map((order) => normalizeOrder(order));
    orders.push(...grabOrders);
    sources.push({ platform: 'GrabFood', status: 'connected', count: grabOrders.length });
  } catch (error) {
    sources.push({
      platform: 'GrabFood',
      status: error?.code === 'upstream_not_configured' ? 'not_configured' : 'error',
      ...(error?.code === 'upstream_not_configured' ? {} : { error: safeError(error) }),
    });
  }

  try {
    const result = await shopeeClient.getOrders();
    const shopeeOrders = extractOrders(result).map((order) => normalizeOrder(order, 'Shopee'));
    orders.push(...shopeeOrders);
    sources.push({ platform: 'Shopee', status: 'connected', count: shopeeOrders.length });
  } catch (error) {
    sources.push({
      platform: 'Shopee',
      status: error?.code === 'upstream_not_configured' ? 'not_configured' : 'error',
      ...(error?.code === 'upstream_not_configured' ? {} : { error: safeError(error) }),
    });
  }

  await orderRepository.save(orders);
  const storedOrders = await orderRepository.list();
  if (storedOrders.length === 0 && sources.every((source) => source.status !== 'connected')) {
    const error = new Error('Semua sumber pesanan gagal diakses.');
    error.status = 502;
    error.code = 'sources_unavailable';
    throw error;
  }

  storedOrders.sort((a, b) => Date.parse(b.orderTime) - Date.parse(a.orderTime));
  return { orders: storedOrders, sources };
}

function filterOrders(orders, query) {
  const status = String(query.status ?? query.state ?? '').toUpperCase();
  const platform = String(query.platform ?? '').toLowerCase();
  const search = String(query.search ?? '').trim().toLowerCase();

  return orders.filter((order) => {
    if (status && order.status !== status) return false;
    if (platform && order.platform.toLowerCase() !== platform) return false;
    if (search) {
      const searchable = [
        order.orderId,
        order.orderNumber,
        order.customer.name,
        ...order.items.map((item) => item.name),
      ].join(' ').toLowerCase();
      if (!searchable.includes(search)) return false;
    }
    return true;
  });
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function safeError(error) {
  return error instanceof Error ? error.message : 'Sumber pesanan gagal diakses.';
}
