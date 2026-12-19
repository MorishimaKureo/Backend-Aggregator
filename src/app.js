import express from 'express';
import { GrabFoodClient } from './services/grabFoodClient.js';
import { ShopeeClient } from './services/shopeeClient.js';
import { createOrderRepository } from './services/orderRepository.js';
import { createOrderRouter } from './routes/orders.js';
import { createCustomerOrderRouter } from './routes/customerOrders.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { requireOwner } from './middleware/requireOwner.js';
import { AIServiceClient } from './services/aiServiceClient.js';

export function createApp({
  grabClient = new GrabFoodClient(),
  shopeeClient = new ShopeeClient(),
  orderRepository = createOrderRepository(),
  aiClient = process.env.AI_SERVICE_URL ? new AIServiceClient() : null,
  ownerUsername = process.env.OWNER_USERNAME,
  ownerPassword = process.env.OWNER_PASSWORD,
  jwtSecret = process.env.JWT_SECRET,
  nodeEnv = process.env.NODE_ENV,
  random = Math.random,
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
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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

  app.use('/api', createAuthRouter({ ownerUsername, ownerPassword, jwtSecret }));
  app.use('/api', createChatRouter({ chatRepository: orderRepository, aiClient }));
  app.use('/api/orders', createCustomerOrderRouter({ orderRepository }));
  app.use('/api', requireOwner(jwtSecret, {
    allowDevelopmentSimulation: nodeEnv === 'development',
  }), createOrderRouter({ grabClient, shopeeClient, orderRepository, random }));

  app.use((req, res) => {
    res.status(404).json({
      error: 'not_found',
      message: `Endpoint ${req.method} ${req.path} tidak ditemukan.`,
    });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    if (error.code === '42501') {
      console.error(error.message);
      return res.status(503).json({
        error: 'database_permission_denied',
        message: 'Role database backend belum memiliki izin CREATE pada schema public. Minta pemilik database memberikan izin tersebut, lalu restart backend dan AI Service.',
      });
    }

    if (error.code === 'database_not_migrated') {
      return res.status(503).json({
        error: error.code,
        message: error.message,
      });
    }

    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error(error.message);
    res.status(status).json({
      error: error.code ?? 'server_error',
      message: status >= 500 ? 'Permintaan gagal diproses.' : error.message,
    });
  });

  return app;
}
