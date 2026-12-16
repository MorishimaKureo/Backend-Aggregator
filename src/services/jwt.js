import { createHmac, timingSafeEqual } from 'node:crypto';

const TOKEN_TTL_SECONDS = 8 * 60 * 60;

export function signOwnerToken(username, secret, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    sub: username,
    role: 'owner',
    iat: issuedAt,
    exp: issuedAt + TOKEN_TTL_SECONDS,
  });
  const content = `${header}.${payload}`;
  return `${content}.${signature(content, secret)}`;
}

export function verifyOwnerToken(token, secret, now = Date.now()) {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerPart, payloadPart, signaturePart] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!header || typeof header !== 'object' || Array.isArray(header)
    || !payload || typeof payload !== 'object' || Array.isArray(payload)
    || header.alg !== 'HS256' || header.typ !== 'JWT') return null;

  const expected = Buffer.from(signature(`${headerPart}.${payloadPart}`, secret));
  const received = Buffer.from(signaturePart);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

  const currentTime = Math.floor(now / 1000);
  if (payload.role !== 'owner' || typeof payload.sub !== 'string'
    || !Number.isInteger(payload.exp) || payload.exp <= currentTime) return null;
  return { username: payload.sub, role: payload.role };
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(content, secret) {
  return createHmac('sha256', secret).update(content).digest('base64url');
}
