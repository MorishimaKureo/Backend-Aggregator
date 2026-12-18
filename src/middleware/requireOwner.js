import { verifyOwnerToken } from '../services/jwt.js';

export function requireOwner(secret, { allowDevelopmentSimulation = false } = {}) {
  return (req, res, next) => {
    if (allowDevelopmentSimulation
      && req.method === 'POST'
      && req.path === '/orders/simulate') {
      return next();
    }

    const authorization = req.get('authorization') ?? '';
    const match = /^Bearer ([^\s]+)$/i.exec(authorization);
    const owner = match ? verifyOwnerToken(match[1], secret) : null;
    if (!owner) {
      return res.status(401).json({
        error: 'unauthorized',
        message: 'Token owner tidak ada atau tidak valid.',
      });
    }

    req.owner = owner;
    return next();
  };
}
