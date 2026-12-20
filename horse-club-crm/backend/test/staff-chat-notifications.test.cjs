const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { queueTrainingConfirmation } = require('../dist/vk-bot/vk-training-notifications');
const { telegramStaffChatId, staffChatNotificationPending, queueStaffChatBooking, queueStaffTrainingChange, queueStaffTrainingCancellation, readStaffBooking } = require('../dist/settings/staff-chat-notifications');
const { TelegramDelivery } = require('../dist/modules/telegram-bot/telegram-delivery');

const peer = '-1001234567890';
async function withChat(value, work) {
  const original = process.env.TELEGRAM_STAFF_CHAT_ID;
  if (value === undefined) delete process.env.TELEGRAM_STAFF_CHAT_ID;
  else process.env.TELEGRAM_STAFF_CHAT_ID = value;
  try { await work(); }
  finally {
    if (original === undefined) delete process.env.TELEGRAM_STAFF_CHAT_ID;
    else process.env.TELEGRAM_STAFF_CHAT_ID = original;
  }
}
function queue() {
  const rows = new Map();
  return { rows, tx: { telegramNotification: { upsert: async ({ create }) => {
    if (!rows.has(create.key)) rows.set(create.key, create);
  } }, clubNotificationSettings: { findUnique: async () => ({ trainerNewBooking: false }) } } };
}
const training = {
  startTime: new Date('2026-12-21T11:00:00Z'), endTime: new Date('2026-12-21T12:00:00Z'),
  trainer: { id: 'trainer', name: 'Мария' }, trainingType: 'Выездка', arena: { name: 'Манеж' },
  notes: 'SECRET NOTE', participants: [{ client: { id: 'client', name: 'Анна', phone: '+79991234567' }, horse: { name: 'Валдай' } }],
};
test('staff group receives one sanitised message per creation regardless of linked personal recipients or trainer preference', async () => {
  await withChat(peer, async () => {
    const { rows, tx } = queue();
    await queueTrainingConfirmation(tx, 'lesson:1:created', training);
    await queueTrainingConfirmation(tx, 'lesson:1:created', training);
    assert.equal(rows.size, 1);
    const row = [...rows.values()][0];
    assert.equal(row.peerId, peer);
    assert.match(row.message, /Мария/);
    assert.match(row.message, /Манеж/);
    assert.match(row.message, /Анна — Валдай/);
    assert.match(row.message, /Выездка/);
    assert.match(row.message, /21 декабря 2026 г\., 14:00–15:00/);
    assert.doesNotMatch(row.message, /7999|SECRET NOTE/);
    assert.equal(staffChatNotificationPending(row.key, row.peerId), true);
    await queueTrainingConfirmation(tx, 'booking:2:created', { ...training, trainer: null });
    assert.equal(rows.size, 2);
  });
});
test('unset or invalid staff group never queues a message; unrelated references are rejected', async () => {
  for (const id of [undefined, '', '12345', 'not-an-id', '-9999999999999999']) {
    await withChat(id, async () => {
      const { rows, tx } = queue();
      assert.equal(telegramStaffChatId(), undefined);
      await queueStaffChatBooking(tx, 'lesson:1:created', 'test');
      assert.equal(rows.size, 0);
    });
  }
  await withChat(peer, async () => {
    const { rows, tx } = queue();
    await queueStaffChatBooking(tx, 'lesson:1:cancelled', 'test');
    assert.equal(rows.size, 0);
  });
});
test('delivery sends only to current configured group; changed or disabled target is rejected', async () => {
  await withChat(peer, async () => {
    const { tx, rows } = queue();
    await queueStaffChatBooking(tx, 'lesson:1:created', 'allowed');
    const valid = [...rows.values()][0];
    const old = { ...valid, key: 'staff-chat|telegram|new-booking|lesson:2:created', peerId: '-1001111111111' };
    const sent = [], updated = [];
    const delivery = new TelegramDelivery({ telegramNotification: {
      findMany: async () => [valid, old].map(row => ({ ...row, attempts: 0 })),
      updateMany: async () => ({ count: 1 }),
      update: async args => updated.push(args),
    } });
    delivery.api = { sendMessage: async (target, message) => sent.push({ target, message }) };
    await delivery.flush();
    assert.deepEqual(sent, [{ target: peer, message: 'allowed' }]);
    assert.ok(updated.some(row => row.where.key === old.key && row.data.attempts === 5));
    assert.ok(updated.some(row => row.where.key === valid.key && row.data.sentAt instanceof Date));
  });
});

test('staff changes contain before and after, without duplicates on unchanged save', async () => {
  await withChat(peer, async () => {
    const { rows, tx } = queue();
    const before = { ...training, participants: [{ id: 'rider', client: { id: 'client', name: 'Анна' }, horse: { id: 'old', name: 'Валдай' } }] };
    const after = { ...before, startTime: new Date('2026-12-21T12:00Z'), endTime: new Date('2026-12-21T13:00Z'),
      trainer: { id: 'new', name: 'Ольга' }, participants: [{ ...before.participants[0], horse: { id: 'new-horse', name: 'Буран' } }] };
    const key = 'lesson:1:change:01234567-89ab-cdef-0123-456789abcdef';
    await queueStaffTrainingChange(tx, key, before, before);
    assert.equal(rows.size, 0);
    await queueStaffTrainingChange(tx, key, before, after);
    await queueStaffTrainingChange(tx, key, before, after);
    assert.equal(rows.size, 1);
    const row = [...rows.values()][0];
    assert.match(row.message, /14:00–15:00 → .*15:00–16:00/);
    assert.match(row.message, /Мария → Ольга/);
    assert.match(row.message, /Валдай → Буран/);
    assert.doesNotMatch(row.message, /SECRET NOTE/);
    assert.equal(staffChatNotificationPending(row.key, peer), true);
    assert.equal(staffChatNotificationPending(row.key, '-1001111111111'), false);
    await queueStaffTrainingChange(tx, 'lesson:1:change:11234567-89ab-cdef-0123-456789abcdef', after, before);
    assert.equal(rows.size, 2);
    await queueStaffTrainingCancellation(tx, 'lesson:1:cancelled', before, true);
    await queueStaffTrainingCancellation(tx, 'lesson:1:cancelled', before, false);
    assert.equal(rows.size, 3);
    const cancelled = [...rows.values()][2];
    assert.match(cancelled.message, /удалено из расписания/);
    assert.equal(staffChatNotificationPending(cancelled.key, peer), true);
  });
});
test('disabled staff chat does not enqueue a change or cancellation', async () => {
  await withChat(undefined, async () => {
    const { rows, tx } = queue();
    await queueStaffTrainingChange(tx, 'lesson:1:change:01234567-89ab-cdef-0123-456789abcdef', training, training);
    await queueStaffTrainingCancellation(tx, 'lesson:1:cancelled', { ...training, participants: [] });
    assert.equal(rows.size, 0);
  });
});

test('booking snapshots prefer lesson time and trainer and select only shared fields', async () => {
  await withChat(peer, async () => {
    const { tx } = queue();
    tx.booking = { findUnique: async ({ select }) => {
      assert.equal(select.client.select.phone, undefined);
      assert.equal(select.lesson.select.trainer.select.telegramId, undefined);
      return { id: 'rider', startTime: new Date('2026-12-21T10:00Z'), endTime: new Date('2026-12-21T11:00Z'),
        client: { id: 'client', name: 'Анна' }, horse: { id: 'horse', name: 'Буран' },
        lesson: { startTime: training.startTime, endTime: training.endTime, trainer: training.trainer,
          arena: { id: 'arena', name: 'Манеж' }, service: { title: 'Выездка' } } };
    } };
    const result = await readStaffBooking(tx, 'rider');
    assert.equal(result.startTime, training.startTime);
    assert.equal(result.trainer.name, 'Мария');
    assert.equal(result.participants[0].horse.name, 'Буран');
  });
  await withChat(undefined, async () => assert.equal(await readStaffBooking({}, 'rider'), undefined));
});
