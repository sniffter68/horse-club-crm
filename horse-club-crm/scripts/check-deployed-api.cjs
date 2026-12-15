// Read-only smoke test, run inside the backend's environment. The short-lived
// administrative token stays in memory and is never printed or persisted.
const { createHmac } = require('node:crypto');
const { createRequire } = require('node:module');
const requireBackend = createRequire(`${process.cwd()}/package.json`);
const { PrismaClient } = requireBackend('@prisma/client');
const { administrativeRoles } = requireBackend('./dist/auth/administrative-role');
const { createAuthOptions } = requireBackend('./dist/auth/auth.config');
const { notificationEvents, isNotificationRule } = requireBackend('./dist/settings/notification-rules');
async function check() {
  const base = process.env.DEPLOY_API_URL || 'http://127.0.0.1:3000/api';
  const health = await fetch(`${base}/health`, { signal: AbortSignal.timeout(10000) });
  if (health.status !== 200) throw new Error(`Health HTTP ${health.status}`);
  const { secret } = createAuthOptions();
  const prisma = new PrismaClient();
  try {
    await prisma.vkIntegrationSettings.findUnique({ where: { id: 1 }, select: { id: true } });
    const user = await prisma.user.findFirst({ where: { role: { in: administrativeRoles }, crmAccess: true },
      select: { id: true, email: true, role: true, tokenVersion: true } });
    if (!user) throw new Error('No OWNER or ADMIN with CRM access available for authenticated VK smoke test');
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, email: user.email,
      role: user.role, authVersion: String(user.tokenVersion), iat: now, exp: now + 60 })}`;
    const token = `${content}.${createHmac('sha256', secret).update(content).digest('base64url')}`;
    const response = await fetch(`${base}/settings/vk`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    if (response.status !== 200) throw new Error(`Authenticated VK settings HTTP ${response.status}`);
    const body = await response.json();
    if (typeof body.configured !== 'boolean' || typeof body.callbackUrl !== 'string') throw new Error('Unexpected VK settings response');
    console.log(`Health HTTP 200; authenticated GET /settings/vk HTTP 200 (${user.role}); VK settings table readable.`);
    const [notificationSettings, schedule] = await Promise.all([
      prisma.clubNotificationSettings.findUnique({ where: { id: 1 }, select: { eventRules: true } }),
      prisma.clubModuleSettings.findUnique({ where: { module: 'SCHEDULE' }, select: { isEnabled: true } }),
    ]);
    if (!notificationSettings || schedule?.isEnabled === false) {
      console.log('Notification settings schema readable; HTTP check skipped because settings are uninitialized or Schedule is disabled.');
      return;
    }
    const notifications = await fetch(`${base}/settings/notifications`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000),
    });
    if (notifications.status !== 200) throw new Error(`Authenticated notification settings HTTP ${notifications.status}`);
    const matrix = await notifications.json();
    if (typeof matrix.leadCrmAlert !== 'boolean' || !notificationEvents.every(event => isNotificationRule(matrix.eventRules?.[event])))
      throw new Error('Unexpected notification settings response');
    console.log(`Authenticated GET /settings/notifications HTTP 200; validated ${notificationEvents.length} event rules.`);
  } finally { await prisma.$disconnect(); }
}
check().catch(error => { console.error(error.message); process.exitCode = 1; });
