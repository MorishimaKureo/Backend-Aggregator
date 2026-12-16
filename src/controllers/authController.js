import { createHash, timingSafeEqual } from 'node:crypto';
import { signOwnerToken } from '../services/jwt.js';

export function createAuthController({
  ownerUsername = process.env.OWNER_USERNAME,
  ownerPassword = process.env.OWNER_PASSWORD,
  jwtSecret = process.env.JWT_SECRET,
} = {}) {
  return {
    login(req, res) {
      if (!ownerUsername || !ownerPassword || !jwtSecret) {
        return res.status(503).json({
          error: 'auth_not_configured',
          message: 'OWNER_USERNAME, OWNER_PASSWORD, dan JWT_SECRET harus diatur.',
        });
      }

      const { username, password } = req.body ?? {};
      if (typeof username !== 'string' || typeof password !== 'string'
        || !constantTimeEqual(username, ownerUsername)
        || !constantTimeEqual(password, ownerPassword)) {
        return res.status(401).json({
          error: 'invalid_credentials',
          message: 'Username atau password tidak valid.',
        });
      }

      return res.json({
        success: true,
        token: signOwnerToken(ownerUsername, jwtSecret),
        tokenType: 'Bearer',
        expiresIn: 28800,
      });
    },
  };
}

function constantTimeEqual(value, expected) {
  const valueHash = createHash('sha256').update(value).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(valueHash, expectedHash);
}
