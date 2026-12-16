import { Router } from 'express';
import { createAuthController } from '../controllers/authController.js';
import { requireOwner } from '../middleware/requireOwner.js';

export function createAuthRouter({
  ownerUsername,
  ownerPassword,
  jwtSecret,
} = {}) {
  const router = Router();
  const controller = createAuthController({ ownerUsername, ownerPassword, jwtSecret });

  router.post('/auth/login', controller.login);
  router.get('/auth/me', requireOwner(jwtSecret ?? process.env.JWT_SECRET), (req, res) => {
    res.json({ success: true, data: req.owner });
  });
  return router;
}
