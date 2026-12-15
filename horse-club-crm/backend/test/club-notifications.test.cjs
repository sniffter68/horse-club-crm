const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chooseNotificationChannel, queueClubNotification, clubNotificationPending } = require('../dist/settings/club-notifications');
const { notificationEvents, notificationRules } = require('../dist/settings/notification-rules');
const { notificationClaims } = require('./club-notification-fixtures.cjs');

const client = { id: 'client', audience: 'client', vkUserId: 42n, telegramUserId: '23' };

test('all event types default to VK and preserve existing switches independently', () => {
  const rules = notificationRules({ trainerCancellation: false, adminDigest: true, clientReminder24h: false });
  assert.deepEqual(Object.keys(rules), notificationEvents);
  assert.ok(Object.values(rules).every(rule => rule.channel === 'VK'));
  assert.equal(rules.trainerCancellation.enabled, false);
  assert.equal(rules.clientReminder24h.enabled, false);
  assert.equal(rules.clientReminder2h.enabled, true);
  assert.equal(rules.adminDigest.enabled, true);
  assert.equal(rules.adminVet.enabled, false);
});

test('the fallback is selected only when the preferred account is unlinked', () => {
  assert.deepEqual(chooseNotificationChannel('VK', client), { channel: 'VK', peer: 42n });
  assert.deepEqual(chooseNotificationChannel('TELEGRAM', client), { channel: 'TELEGRAM', peer: '23' });
  assert.deepEqual(chooseNotificationChannel('VK', { ...client, vkUserId: null }), { channel: 'TELEGRAM', peer: '23' });
  assert.deepEqual(chooseNotificationChannel('TELEGRAM', { ...client, telegramUserId: null }), { channel: 'VK', peer: 42n });
  assert.equal(chooseNotificationChannel('VK', {}), null);
});

test('per-event rules can disable delivery or select Telegram without creating a second message on retry', async () => {
  const vk = [], telegram = [];
  const tx = {
    ...notificationClaims(key => [...vk, ...telegram].some(row => row.key === key)),
    vkNotification: { upsert: async ({ create }) => vk.push(create) },
    telegramNotification: { upsert: async ({ create }) => telegram.push(create) },
  };
  const settings = { eventRules: {
    clientBooking: { enabled: true, channel: 'TELEGRAM' },
    clientReschedule: { enabled: false, channel: 'VK' },
  } };
  await queueClubNotification(tx, settings, 'clientBooking', 'booking', client, 'Запись подтверждена');
  await queueClubNotification(tx, null, 'clientBooking', 'booking', client, 'Повтор');
  await queueClubNotification(tx, settings, 'clientReschedule', 'move', client, 'Запись перенесена');
  await queueClubNotification(tx, null, 'clientCancellation', 'cancel', client, 'Запись отменена');
  assert.deepEqual(vk.map(row => row.message), ['Запись отменена']);
  assert.deepEqual(telegram.map(row => row.message), ['Запись подтверждена']);
});

test('pending staff messages require an active employee with the same linked account', async () => {
  const key = 'club|staffPayrollPaid|staff|employee|statement:1';
  const user = { telegramUserId: '111', staffProfile: { isActive: true } };
  const tx = { clubNotificationSettings: { findUnique: async () => null }, user: { findUnique: async () => user } };
  assert.equal(await clubNotificationPending(tx, key, 'TELEGRAM', '111'), true);
  user.staffProfile.isActive = false;
  assert.equal(await clubNotificationPending(tx, key, 'TELEGRAM', '111'), false);
  user.staffProfile.isActive = true;
  user.telegramUserId = '900';
  assert.equal(await clubNotificationPending(tx, key, 'TELEGRAM', '111'), false);
});
