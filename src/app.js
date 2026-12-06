import express from 'express';
import { GrabFoodClient } from './services/grabFoodClient.js';
import { createOrderRepository } from './services/orderRepository.js';
import { createOrderRouter } from './routes/orders.js';

export function createApp({
  grabClient = new GrabFoodClient(),
  orderRepository = createOrderRepository(),
} = {}) {
  const app = express();
  const allowedOrigin = process.env.FRONTEND_ORIGIN;

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (allowedOrigin && origin === allowedOrigin) {
      res.set('Access-Control-Allow-Origin', allowedOrigin);
      res.set('Vary', 'Origin');
    }

    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.sendStatus(204);
    }

    next();
  });
  app.use(express.json({ limit: '32kb' }));

  app.get('/', (req, res) => {
    res.type('text').send('Food Order Aggregator API is running');
  });
  app.get('/api/health', (req, res) => {
    res.json({ success: true, service: 'food-order-aggregator' });
  });

  app.use('/api', createOrderRouter({ grabClient, orderRepository }));

  app.use((req, res) => {
    res.status(404).json({
      error: 'not_found',
      message: `Endpoint ${req.method} ${req.path} tidak ditemukan.`,
    });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error(error.message);
    res.status(status).json({
      error: error.code ?? 'server_error',
      message: status >= 500 ? 'Permintaan gagal diproses.' : error.message,
    });
  });

  return app;
}
