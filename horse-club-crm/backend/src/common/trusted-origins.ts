// Shared by CORS and mutation/CSRF validation. Never use a wildcard with cookies.
// The Mini App runs at horseclub68.ru even when VK frames it. The exact localhost
// origins are used by packaged Capacitor clients against the production API.
export const trustedOrigins = [
  'https://horseclub68.ru',
  'https://vk.com',
  'https://m.vk.com',
  'https://crm.horseclub68.ru',
  'https://demo.horseclub68.ru',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
];

export const isTrustedOrigin = (origin: string): boolean => trustedOrigins.includes(origin);

export const corsOptions = {
  origin: (origin: string | undefined, callback: (error: Error | null, allowed?: boolean) => void) => callback(null, !origin || isTrustedOrigin(origin)),
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['X-Total-Count', 'Content-Disposition', 'Retry-After'],
};
