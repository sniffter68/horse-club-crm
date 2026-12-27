require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const { BookingsService } = require('../dist/bookings/bookings.service');
const { BookingValidationError } = require('../dist/bookings/booking-validation.error');
const { QuarantineExpirationService } = require('../dist/horses/quarantine-expiration.service');
const actor = { id: 'admin', email: 'admin@test.local', role: 'ADMIN' };

function harness({ group = false, status = 'scheduled' } = {}) {
  const updates = [], inputs = [];
  const booking = { id: 'b1', clientId: 'c1', horseId: 'old', trainerId: 't1', arenaId: 'a1', status,
    startTime: new Date('2030-10-09T07:00:00Z'), endTime: new Date('2030-10-09T08:00:00Z'), lesson: null };
  if (group) booking.lesson = { id: 'l1', trainerId: 't1', arenaId: 'a1', status: 'SCHEDULED',
    startTime: booking.startTime, endTime: booking.endTime, bookings: [{ id: 'b1', horseId: 'old', clientId: 'c1' }, { id: 'b2', horseId: 'sick', clientId: 'c2' }] };
  const tx = { bookingHorseChange: { create: async () => ({}) }, booking: { findUnique: async () => booking, update: async args => { updates.push(args); return args.data; } },
    horse: { findMany: async () => [{ id: 'free' }, { id: 'busy' }, { id: 'heavy' }] } };
  const service = new BookingsService({ $transaction: async fn => fn(tx) }, { validate: async (_tx, input) => {
    inputs.push(input);
    const id = input.participants[0].horseId;
    if (id === 'busy') throw new BookingValidationError('HORSE_REST_VIOLATION', 'rest');
    if (id === 'heavy') throw new BookingValidationError('RIDER_WEIGHT_EXCEEDED', 'weight');
  } });
  return { service, booking, updates, inputs };
}
test('replacement preview excludes rest and weight conflicts and performs no writes', async () => {
  const h = harness();
  assert.deepEqual(await h.service.availableHorses('b1', actor), [{ id: 'free' }]);
  assert.equal(h.updates.length, 0);
  assert.ok(h.inputs.every(i => i.lockResources === false && i.excludeBookingId === 'b1'));
});
test('group replacement repairs one rider even if another horse is sick, preserving capacity', async () => {
  const h = harness({ group: true });
  await h.service.replaceHorse('b1', 'free', '  replacement  ', actor);
  assert.deepEqual(h.inputs[0].participants, [{ clientId: 'c1', horseId: 'free' }]);
  assert.equal(h.inputs[0].existingRiders, 1);
  assert.equal(h.inputs[0].excludeLessonId, 'l1');
  assert.notEqual(h.inputs[0].lockResources, false);
  assert.deepEqual(h.updates, [{ where: { id: 'b1' }, data: { horseId: 'free', horseChangeReason: 'replacement' } }]);
});
test('group replacement rejects a horse already assigned to another rider', async () => {
  const h = harness({ group: true });
  await assert.rejects(h.service.replaceHorse('b1', 'sick', undefined, actor), e => e.getResponse().code === 'HORSE_REST_VIOLATION');
  assert.equal(h.updates.length, 0);
});
test('preview and replacement reject terminal bookings', async () => {
  const h = harness({ status: 'completed' });
  for (const action of [() => h.service.availableHorses('b1', actor), () => h.service.replaceHorse('b1', 'free', undefined, actor)]) {
    await assert.rejects(action(), e => e.getResponse().code === 'BOOKING_NOT_UPCOMING');
  }
});
test('problem feed filters future scheduled records of both sources, includes unavailable status and paginates', async () => {
  let where;
  const tx = { horse: { findMany: async () => [] }, booking: {
    count: async args => { where = args.where; return 11; },
    findMany: async args => {
      assert.equal(args.skip, 10); assert.equal(args.take, 10);
      return [{ id: 'b1', horseId: 'h1', horse: { name: 'Horse' }, client: { id: 'c1' }, startTime: 'old', endTime: 'old', lesson: { startTime: 'future', endTime: 'end' } }];
    },
  } };
  const service = new BookingsService({ $transaction: async fn => fn(tx) }, {});
  const result = await service.horseIssues({ _start: 10, _end: 20 });
  assert.equal(result.total, 11); assert.equal(result.data[0].startTime, 'future');
  assert.deepEqual(where.horse.OR, [{ status: { not: 'active' } }, { isUnavailable: true }]);
  assert.equal(where.OR[0].status, 'scheduled'); assert.equal(where.OR[1].lesson.status, 'SCHEDULED');
  assert.ok(where.OR[0].startTime.gt instanceof Date);
  await service.horseIssues({ horseId: 'h1', _start: 10, _end: 20 });
  assert.equal(where.horseId, 'h1'); assert.equal(where.horse, undefined);
});

test('PostgreSQL only flags lessons starting during quarantine and keeps them all in the horse card', { skip: process.env.RUN_TRIAD_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.ok(url.pathname.startsWith('/horse_os_triad_check_') || /^horse_quarantine_check_[a-f0-9]{32}$/.test(url.searchParams.get('schema')));
  const prisma = new PrismaClient();
  const cutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const before = new Date(+cutoff - 60 * 60 * 1000);
  const after = new Date(+cutoff + 60 * 60 * 1000);
  const quarantine = { status: 'quarantine', healthStatus: 'QUARANTINE', isUnavailable: true };
  try {
    const [dated, indefinite, sick, client, service] = await prisma.$transaction([
      prisma.horse.create({ data: { name: 'Dated quarantine QA', ...quarantine, quarantineUntil: cutoff } }),
      prisma.horse.create({ data: { name: 'Indefinite quarantine QA', ...quarantine } }),
      prisma.horse.create({ data: { name: 'Treatment QA', healthStatus: 'TREATMENT', status: 'sick', isUnavailable: true } }),
      prisma.client.create({ data: { name: 'Quarantine QA' } }),
      prisma.service.create({ data: { name: 'Quarantine QA', title: 'Quarantine QA', durationMinutes: 60, price: 1000 } }),
    ]);
    const lesson = await prisma.lesson.create({ data: { serviceId: service.id, startTime: after, endTime: new Date(+after + 3600000) } });
    const groupBefore = await prisma.lesson.create({ data: { serviceId: service.id, startTime: before, endTime: cutoff } });
    const trainer = await prisma.trainer.create({ data: { name: 'Quarantine QA' } });
    const arena = await prisma.arena.create({ data: { name: 'Quarantine QA ' + client.id } });
    const book = (horseId, startTime, lessonId) => prisma.booking.create({ data: { horseId, clientId: client.id,
      lessonId, serviceType: 'dressage', trainerId: trainer.id, arenaId: arena.id, startTime, endTime: new Date(+startTime + 3600000) } });
    try {
      const [overlap, boundary, linkedAfter, linkedBefore, withoutDeadline, treatment] = await prisma.$transaction([
        book(dated.id, before), book(dated.id, cutoff), book(dated.id, before, lesson.id), book(dated.id, after, groupBefore.id),
        book(indefinite.id, after), book(sick.id, after),
      ]);
      const bookings = new BookingsService(prisma, {});
      const result = await bookings.horseIssues({});
      const ids = result.data.filter(row => [dated.id, indefinite.id, sick.id].includes(row.horseId)).map(row => row.id);
      assert.deepEqual(new Set(ids), new Set([overlap.id, linkedBefore.id, withoutDeadline.id, treatment.id]));
      assert.equal(result.total, 4);
      assert.equal((await bookings.horseIssues({ _start: 2, _end: 4 })).data.length, 2);
      const card = await bookings.horseIssues({ horseId: dated.id });
      assert.equal(card.total, 4);
      assert.deepEqual(new Set(card.data.filter(row => row.quarantineEndsBeforeStart).map(row => row.id)), new Set([boundary.id, linkedAfter.id]));
      await new QuarantineExpirationService(prisma).releaseExpired(cutoff);
      const released = await prisma.horse.findUniqueOrThrow({ where: { id: dated.id } });
      assert.deepEqual([released.healthStatus, released.status, released.isUnavailable, released.quarantineUntil], ['HEALTHY', 'active', false, null]);
      assert.equal((await prisma.horse.findUniqueOrThrow({ where: { id: indefinite.id } })).healthStatus, 'QUARANTINE');
    } finally {
      await prisma.$transaction([
        prisma.booking.deleteMany({ where: { clientId: client.id } }), prisma.lesson.deleteMany({ where: { serviceId: service.id } }),
        prisma.trainer.delete({ where: { id: trainer.id } }), prisma.arena.delete({ where: { id: arena.id } }),
        prisma.service.delete({ where: { id: service.id } }), prisma.client.delete({ where: { id: client.id } }),
        prisma.horse.deleteMany({ where: { id: { in: [dated.id, indefinite.id, sick.id] } } }),
      ]);
    }
  } finally {
    await prisma.$disconnect();
  }
});
