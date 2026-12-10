import type { Request, Response, NextFunction } from 'express';
import { sessionCookie, refreshCookie } from '../auth/session-cookie';
import { isTrustedOrigin } from './trusted-origins';

const minute = 60_000;
const apiLimit = { name: 'api', limit: 300, duration: minute };
function ratePolicy(method: string, path: string) {
  if (method !== 'POST') return apiLimit;
  switch (path) {
    case '/api/auth/refresh': return { name: 'refresh', limit: 30, duration: minute };
    case '/api/auth/logout': return { name: 'logout', limit: 30, duration: minute };
    case '/api/upload/image': return { name: 'upload', limit: 30, duration: minute };
    case '/api/auth/vk-mini-app': return { name: 'vk-bootstrap', limit: 30, duration: minute };
    case '/api/leads': return { name: 'lead', limit: 5, duration: 15 * minute };
  }
  if (path === '/api/auth/login' || path === '/api/demo/login' || path.startsWith('/api/auth/vk-mini-app/')) {
    return { name: 'login', limit: 10, duration: 15 * minute };
  }
  return apiLimit;
}

// Single-process limiter for the single backend in docker-compose.prod.yml.
// Fail closed on capacity rather than evicting active limits.
export function requestLimits() {
  const buckets = new Map<string, { count: number; until: number }>();
  let sweepAt = 0;
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if ((origin && origin !== `${req.protocol}://${req.get('host')}` && !isTrustedOrigin(origin)) || ((sessionCookie(req) || refreshCookie(req)) && !origin)) {
        res.status(403).json({ statusCode: 403, error: 'Forbidden', message: 'Недопустимый источник запроса' });
        return;
      }
    }
    const now = Date.now();
    if (now >= sweepAt) {
      for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key);
      sweepAt = now + 60_000;
    }
    const path = req.path.replace(/\/+$/, '').toLowerCase();
    const { name, limit, duration } = ratePolicy(req.method, path);
    const key = `${name}:${req.ip ?? req.socket.remoteAddress}`;
    const bucket = buckets.get(key);
    if ((!bucket && buckets.size >= 10_000) || (bucket && bucket.until > now && bucket.count >= limit)) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(((bucket?.until ?? now + duration) - now) / 1000))));
      res.status(429).json({ statusCode: 429, error: 'Too Many Requests', message: 'Слишком много запросов. Повторите позже.' });
      return;
    }
    if (!bucket || bucket.until <= now) buckets.set(key, { count: 1, until: now + duration });
    else bucket.count++;
    next();
  };
}
