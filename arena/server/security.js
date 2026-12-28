export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.tile.opentopomap.org https://unpkg.com",
    "connect-src 'self' https://tile.openstreetmap.org https://*.tile.opentopomap.org",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isPrivateProxyIp(remoteAddr) {
  const clean = String(remoteAddr || '').replace(/^::ffff:/i, '');
  if (/^10\./.test(clean)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(clean)) return true; // CGNAT (Render proxy)
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(clean)) return true;
  if (/^192\.168\./.test(clean)) return true;
  return false;
}

function isTrustedProxyIp(remoteAddr, trustedProxies) {
  if (!remoteAddr) return false;
  if (LOOPBACK_IPS.has(remoteAddr)) return true;
  if (trustedProxies === undefined && process.env.RENDER === 'true' && isPrivateProxyIp(remoteAddr)) {
    return true;
  }
  const rawList =
    trustedProxies !== undefined ? trustedProxies : process.env.TRUSTED_PROXY_IPS || '';
  const list = Array.isArray(rawList)
    ? rawList
    : String(rawList)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  return list.includes(remoteAddr);
}

export function getClientIp(req, { trustedProxies } = {}) {
  const remoteAddr = String(req?.socket?.remoteAddress || '').trim();
  if (isTrustedProxyIp(remoteAddr, trustedProxies)) {
    const fwd = req?.headers?.['x-forwarded-for'];
    const raw = Array.isArray(fwd) ? fwd.join(',') : typeof fwd === 'string' ? fwd : '';
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }
  return remoteAddr || 'unknown';
}

export function createRateLimiter({ windowMs = 60_000, max = 60 } = {}) {
  const buckets = new Map();
  const cleanupEvery = Math.max(1000, Math.min(windowMs, 60_000));
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, cleanupEvery);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return {
    check(key) {
      const now = Date.now();
      let entry = buckets.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        buckets.set(key, entry);
      }
      entry.count += 1;
      const allowed = entry.count <= max;
      const remaining = Math.max(0, max - entry.count);
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      return { allowed, remaining, retryAfterSec };
    },
    reset() {
      buckets.clear();
    },
  };
}

export function isValidTileCoord(z, x, y) {
  if (!Number.isInteger(z) || z < 0 || z > 19) return false;
  const maxCoord = 2 ** z;
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < maxCoord &&
    y < maxCoord
  );
}
