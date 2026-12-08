const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
require('reflect-metadata');
const { PrismaClient } = require('@prisma/client');
const { MembershipsService } = require('../dist/memberships/memberships.service');
const { MembershipLedgerService } = require('../dist/memberships/membership-ledger.service');

test('PostgreSQL rolls back a failed refund, then settles competing requests exactly once', {
  skip: process.env.RUN_MEMBERSHIP_SALE_TESTS !== '1', timeout: 60000,
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^membership_sale_check_\d+$/);
  const prisma = new PrismaClient();
  try {
    const actor = await prisma.user.create({ data: { email: `${randomUUID()}@refund.test`, passwordHash: 'test', role: 'ADMIN' } });
    const client = await prisma.client.create({ data: { name: 'Анна Орлова' } });
    const other = await prisma.client.create({ data: { name: 'Другой участник' } });
    const trainer = await prisma.trainer.create({ data: { name: 'Тренер' } });
    const horse = await prisma.horse.create({ data: { name: 'Лошадь' } });
    const arena = await prisma.arena.create({ data: { name: 'Манеж' } });
    const service = await prisma.service.create({ data: { name: 'Клубный тариф', durationMinutes: 60, price: 1500, allowMembership: true } });
    const memberships = new MembershipsService(prisma);
    const membership = await memberships.create({ clientId: client.id, serviceId: service.id, totalLessons: 4, totalPrice: 6000,
      paymentMethod: 'CARD', validUntil: '2099-12-31T20:59:59Z', requestId: randomUUID() }, actor);
    const bookingFields = { trainerId: trainer.id, startTime: new Date(Date.now() + 86400000), endTime: new Date(Date.now() + 90000000) };
    const rider = { ...bookingFields, clientId: client.id, membershipId: membership.id };
    const makeLesson = (bookings, status = 'SCHEDULED') => prisma.lesson.create({ data: {
      ...bookingFields, serviceId: service.id, status, bookings: { create: bookings.map(booking => ({ ...booking, legacyLessonBinding: true })) },
    }, include: { bookings: true } });
    const solo = await makeLesson([rider]);
    const group = await makeLesson([rider, { ...bookingFields, clientId: other.id }]);
    const completed = await makeLesson([{ ...rider, status: 'completed', attended: true, attendanceStatus: 'ATTENDED' }], 'COMPLETED');
    const standalone = await prisma.booking.create({ data: { ...rider, horseId: horse.id, arenaId: arena.id, serviceType: 'dressage' } });
    await prisma.membershipOp.create({ data: {
      membershipId: membership.id, lessonId: completed.id, type: 'DEBIT', amount: 1, reason: 'Посещение',
    } });
    const pending = await prisma.payment.create({ data: { clientId: client.id, bookingId: standalone.id, amount: 500, method: 'UNSPECIFIED' } });
    const dto = { amount: 2345.67, reason: 'Отказ клиента' };
    const failing = prisma.$extends({ query: { cashAuditLog: { create() { throw new Error('audit unavailable'); } } } });

    await assert.rejects(new MembershipsService(failing).refundCancel(membership.id, dto, actor), /audit unavailable/);
    assert.equal((await prisma.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 4);
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: standalone.id } })).status, 'scheduled');
    assert.equal((await prisma.lesson.findUniqueOrThrow({ where: { id: solo.id } })).status, 'SCHEDULED');
    assert.equal(await prisma.expense.count({ where: { createdById: actor.id } }), 0);

    const results = await Promise.allSettled([1, 2].map(() => memberships.refundCancel(membership.id, dto, actor)));
    const success = results.find(result => result.status === 'fulfilled').value;
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
    assert.equal(success.membership.remainedLessons, 0);
    assert.equal(success.membership.remainingUnits.toString(), '0');
    assert.equal(success.membership.status, 'exhausted');
    assert.ok(success.membership.cancelledAt);
    assert.equal(success.membership.isActive, false);
    assert.equal(success.expense.amount.toFixed(2), '2345.67');
    assert.equal(success.expense.cashboxType, 'MAIN');
    assert.equal(success.expense.category, 'OTHER');
    assert.equal(success.expense.operationType, 'REFUND');
    assert.equal(success.expense.paymentMethod, 'CARD');
    assert.equal(success.expense.createdById, actor.id);
    assert.match(success.expense.description, /Клубный тариф.*Анна Орлова.*4 зан.*Отказ клиента/);
    assert.equal(await prisma.expense.count({ where: { createdById: actor.id } }), 1);
    assert.equal(await prisma.cashAuditLog.count({ where: { action: 'MEMBERSHIP_REFUND_CANCELLED', actorId: actor.id } }), 1);
    assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: pending.id } })).status, 'CANCELLED');
    assert.equal(await prisma.payment.count({ where: { membershipId: membership.id, status: 'PAID' } }), 1);
    assert.equal((await prisma.lesson.findUniqueOrThrow({ where: { id: solo.id } })).status, 'CANCELLED');
    const remainingGroup = await prisma.lesson.findUniqueOrThrow({ where: { id: group.id }, include: { bookings: true } });
    assert.equal(remainingGroup.status, 'SCHEDULED');
    assert.deepEqual(remainingGroup.bookings.map(booking => booking.clientId), [other.id]);
    const closedBookings = await prisma.booking.findMany({ where: { id: { in: [standalone.id, solo.bookings[0].id, group.bookings.find(b => b.clientId === client.id).id] } } });
    assert.equal(closedBookings.length, 3);
    assert.ok(closedBookings.every(booking => booking.status === 'cancelled_club' && booking.membershipId === null));
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: completed.bookings[0].id } })).membershipId, membership.id);
    await new MembershipLedgerService(prisma).refundLesson(membership.id, completed.id, 'Поздняя отмена');
    assert.equal((await prisma.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 0);
  } finally { await prisma.$disconnect(); }
});
