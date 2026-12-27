const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
require('reflect-metadata');
const { PrismaClient } = require('@prisma/client');
const { MembershipsService } = require('../dist/memberships/memberships.service');
const { MembershipLedgerService } = require('../dist/memberships/membership-ledger.service');
const { LessonsService } = require('../dist/lessons/lessons.service');
const { CashDeskService } = require('../dist/payments/cash-desk.service');

test('PostgreSQL replaces an exhausted pass on completion and debits each group participant once', {
  skip: process.env.RUN_MEMBERSHIP_SALE_TESTS !== '1', timeout: 60000,
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^membership_sale_check_\d+$/);
  const p = new PrismaClient();
  try {
    const actor = await p.user.create({ data: { email: `${randomUUID()}@replace.test`, passwordHash: 'test', role: 'ADMIN' } });
    const first = await p.client.create({ data: { name: 'Renewed rider' } });
    const second = await p.client.create({ data: { name: 'Other group rider' } });
    const trainer = await p.trainer.create({ data: { name: 'Group trainer' } });
    const service = await p.service.create({ data: { name: 'Group lesson', durationMinutes: 60, price: 1500, allowMembership: true } });
    const memberships = new MembershipsService(p);
    const sell = clientId => memberships.create({ clientId, serviceId: service.id, totalLessons: 4, totalPrice: 6000,
      paymentMethod: 'CARD', validUntil: '2099-12-31T20:59:59Z', requestId: randomUUID() }, actor);
    const old = await sell(first.id);
    const other = await sell(second.id);
    const startTime = new Date(Date.now() - 7200000);
    const endTime = new Date(+startTime + 3600000);
    const lesson = await p.lesson.create({ data: { trainerId: trainer.id, serviceId: service.id, startTime, endTime,
      bookings: { create: [old, other].map(m => ({
        clientId: m.clientId, membershipId: m.id, trainerId: trainer.id, startTime, endTime, legacyLessonBinding: true,
      })) } }, include: { bookings: true } });
    const booking = lesson.bookings.find(row => row.clientId === first.id);
    await p.membership.update({ where: { id: old.id }, data: { remainingUnits: 0, remainedLessons: 0 } });
    const renewed = await sell(first.id);
    const lessons = new LessonsService(p, new MembershipLedgerService(p));
    const completion = membershipId => ({ membershipReplacements: [{ bookingId: booking.id, membershipId }] });

    await assert.rejects(lessons.updateLessonStatus(lesson.id, 'COMPLETED', {}, actor), { status: 409 });
    await assert.rejects(lessons.updateLessonStatus(lesson.id, 'COMPLETED', completion(other.id), actor), { status: 400 });
    const failing = p.$extends({ query: { membershipOp: { async create({ args, query }) {
      if (args.data.membershipId === renewed.id) throw new Error('debit unavailable');
      return query(args);
    } } } });
    await assert.rejects(new LessonsService(failing, new MembershipLedgerService(failing))
      .updateLessonStatus(lesson.id, 'COMPLETED', completion(renewed.id), actor), /debit unavailable/);
    assert.equal((await p.booking.findUniqueOrThrow({ where: { id: booking.id } })).membershipId, old.id);
    assert.equal(await p.membershipOp.count({ where: { lessonId: lesson.id, type: 'DEBIT' } }), 0);

    await Promise.all([1, 2].map(() => lessons.updateLessonStatus(lesson.id, 'COMPLETED', completion(renewed.id), actor)));
    const completed = await lessons.findOne(lesson.id);
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(completed.paymentStatus, 'PAID_BY_MEMBERSHIP');
    assert.deepEqual(completed.bookings.map(b => b.membershipId).sort(), [renewed.id, other.id].sort());
    const debits = await p.membershipOp.findMany({ where: { lessonId: lesson.id, type: 'DEBIT' } });
    assert.deepEqual(debits.map(d => d.membershipId).sort(), [renewed.id, other.id].sort());
    const balances = await p.membership.findMany({ where: { id: { in: [renewed.id, old.id, other.id] } } });
    assert.equal(balances.find(m => m.id === old.id).remainedLessons, 0);
    assert.ok(balances.filter(m => m.id !== old.id).every(m => m.remainedLessons === 3));
    assert.equal(await p.cashAuditLog.count({ where: { action: 'LESSON_MEMBERSHIP_REPLACED', details: { path: ['lessonId'], equals: lesson.id } } }), 1);
  } finally { await p.$disconnect(); }
});

test('PostgreSQL concurrent completion/unlink refunds once and cancellation reverses the append-only settlement', {
  skip: process.env.RUN_MEMBERSHIP_SALE_TESTS !== '1', timeout: 60000,
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^membership_sale_check_\d+$/);
  const p = new PrismaClient();
  try {
    const actor = await p.user.create({ data: { email: `${randomUUID()}@unlink.test`, passwordHash: 'test', role: 'ADMIN' } });
    const client = await p.client.create({ data: { name: 'Unlink payer' } });
    const trainer = await p.trainer.create({ data: { name: 'Unlink trainer' } });
    const service = await p.service.create({ data: { name: 'Unlink training', durationMinutes: 60, price: 1500, allowMembership: true } });
    const membership = await new MembershipsService(p).create({ clientId: client.id, serviceId: service.id, totalLessons: 4, totalPrice: 4000,
      paymentMethod: 'CARD', validUntil: '2099-12-31T20:59:59Z', requestId: randomUUID() }, actor);
    const startTime = new Date(), endTime = new Date(+startTime + 3600000);
    const lesson = await p.lesson.create({ data: { trainerId: trainer.id, serviceId: service.id, startTime, endTime,
      bookings: { create: { trainerId: trainer.id, clientId: client.id, membershipId: membership.id, startTime, endTime, costAmount: 1200, legacyLessonBinding: true } } }, include: { bookings: true } });
    const lessons = new LessonsService(p, new MembershipLedgerService(p));
    await Promise.all([1, 2].map(() => lessons.updateLessonStatus(lesson.id, 'COMPLETED', {}, actor)));
    assert.equal((await p.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 3);
    const failing = p.$extends({ query: { cashAuditLog: { async create({ args, query }) {
      if (args.data.action === 'LESSON_MEMBERSHIP_UNLINKED') throw new Error('audit unavailable');
      return query(args);
    } } } });
    await assert.rejects(new LessonsService(failing, new MembershipLedgerService(failing))
      .unlinkMembership(lesson.id, lesson.bookings[0].id, 'Ошибка оплаты', actor), /audit unavailable/);
    assert.equal((await p.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 3);
    assert.equal((await p.booking.findUniqueOrThrow({ where: { id: lesson.bookings[0].id } })).membershipId, membership.id);
    assert.equal(await p.membershipOp.count({ where: { lessonId: lesson.id, type: 'REFUND' } }), 0);
    assert.equal(await p.revenueRecognition.count({ where: { bookingId: lesson.bookings[0].id, type: { startsWith: 'UNLINK_' } } }), 0);
    await Promise.all([1, 2].map(() => lessons.unlinkMembership(lesson.id, lesson.bookings[0].id, 'Ошибка оплаты', actor)));
    assert.equal((await p.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 4);
    assert.equal(await p.membershipOp.count({ where: { lessonId: lesson.id, type: 'REFUND' } }), 1);
    const earned = await p.revenueRecognition.findMany({ where: { bookingId: lesson.bookings[0].id } });
    assert.equal(earned.reduce((sum, r) => sum + Number(r.amount), 0), 1500);
    assert.equal(earned.filter(r => r.membershipId).reduce((sum, r) => sum + Number(r.amount), 0), 0);
    assert.equal(await p.cashAuditLog.count({ where: { action: 'LESSON_MEMBERSHIP_UNLINKED', details: { path: ['lessonId'], equals: lesson.id } } }), 1);
    await lessons.updateLessonStatus(lesson.id, 'CANCELLED', {}, actor, { requestId: randomUUID(), refund: false, reason: 'Отмена после отвязки' });
    const cancelled = await p.revenueRecognition.aggregate({ where: { bookingId: lesson.bookings[0].id }, _sum: { amount: true } });
    assert.equal(cancelled._sum.amount.toNumber(), 0);
    assert.equal((await p.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 4);
  } finally { await p.$disconnect(); }
});

test('PostgreSQL one-off settlement preserves revenue history and cancellation reverses revised price', {
  skip: process.env.RUN_MEMBERSHIP_SALE_TESTS !== '1', timeout: 60000,
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^membership_sale_check_\d+$/);
  const p = new PrismaClient();
  try {
    const actor = await p.user.create({ data: { email: `${randomUUID()}@oneoff.test`, passwordHash: 'test', role: 'ADMIN' } });
    const client = await p.client.create({ data: { name: 'One off payer' } });
    const trainer = await p.trainer.create({ data: { name: 'One off trainer' } });
    const service = await p.service.create({ data: { name: 'One off training', durationMinutes: 60, price: 1500 } });
    for (const originalCost of [0, 1500]) {
      const startTime = new Date(`2031-05-${originalCost ? '06' : '05'}T09:00Z`), endTime = new Date(+startTime + 3600000);
      const lesson = await p.lesson.create({ data: { trainerId: trainer.id, serviceId: service.id, startTime, endTime, cost: originalCost,
        bookings: { create: { trainerId: trainer.id, clientId: client.id, startTime, endTime, costAmount: originalCost, legacyLessonBinding: true } } }, include: { bookings: true } });
      await p.lesson.update({ where: { id: lesson.id }, data: { status: 'COMPLETED', financialActorId: actor.id } });
      const bookingId = lesson.bookings[0].id;
      await p.payment.create({ data: { clientId: client.id, bookingId, amount: originalCost, method: 'UNSPECIFIED', status: 'PENDING' } });
      const request = { clientId: client.id, bookingId, requestId: randomUUID(), amount: 1750.5, lessonCost: 1750.5, method: 'CARD' };
      const cash = new CashDeskService(p);
      const receipt = await cash.pay(request, actor.id);
      assert.equal((await cash.pay(request, actor.id)).id, receipt.id);
      assert.equal(await p.payment.count({ where: { bookingId, status: 'PAID' } }), 1);
      assert.equal(await p.payment.count({ where: { bookingId, status: 'PENDING' } }), 0);
      const updated = await p.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
      assert.equal(updated.paymentStatus, 'PAID'); assert.equal(updated.cost.toString(), '1750.5');
      const journal = await p.revenueRecognition.findMany({ where: { bookingId } });
      assert.equal(journal.find(row => row.type === 'REVENUE_RECOGNITION').amount.toString(), String(originalCost));
      assert.equal(journal.reduce((sum, row) => sum + Number(row.amount), 0), 1750.5);
      const lessons = new LessonsService(p, new MembershipLedgerService(p));
      await lessons.updateLessonStatus(lesson.id, 'CANCELLED', {}, actor, { requestId: randomUUID(), refund: false, reason: 'Settlement cancellation test' });
      const retained = await p.revenueRecognition.findFirstOrThrow({ where: { bookingId, type: 'CANCELLATION_RETENTION' } });
      assert.equal(retained.amount.toFixed(2), '1750.50');
      const reversed = await p.revenueRecognition.aggregate({ where: { bookingId, type: { not: 'CANCELLATION_RETENTION' } }, _sum: { amount: true } });
      assert.equal(reversed._sum.amount.toString(), '0');
    }
  } finally { await p.$disconnect(); }
});

test('PostgreSQL late membership payment reclassifies revenue, rejects duplicates and cancels without double debit', {
  skip: process.env.RUN_MEMBERSHIP_SALE_TESTS !== '1', timeout: 60000,
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^membership_sale_check_\d+$/);
  const p = new PrismaClient();
  try {
    const actor = await p.user.create({ data: { email: `${randomUUID()}@late.test`, passwordHash: 'test', role: 'ADMIN' } });
    const client = await p.client.create({ data: { name: 'Late payer' } });
    const trainer = await p.trainer.create({ data: { name: 'Late trainer' } });
    const service = await p.service.create({ data: { name: 'Late training', durationMinutes: 60, price: 1500, allowMembership: true } });
    const lessons = new LessonsService(p, new MembershipLedgerService(p));
    for (const completed of [false, true]) {
      const start = new Date(completed ? '2030-11-04T09:00Z' : '2030-11-03T09:00Z');
      const end = new Date(+start + 3600000);
      const lesson = await p.lesson.create({ data: { trainerId: trainer.id, serviceId: service.id, startTime: start, endTime: end, cost: 1500,
        bookings: { create: { trainerId: trainer.id, clientId: client.id, startTime: start, endTime: end, costAmount: 1500, legacyLessonBinding: true } } }, include: { bookings: true } });
      if (completed) await lessons.updateLessonStatus(lesson.id, 'COMPLETED', { payRemaining: false }, actor);
      const membership = await new MembershipsService(p).create({ clientId: client.id, serviceId: service.id, totalLessons: 4, totalPrice: 4000,
        paymentMethod: 'CARD', validUntil: '2099-12-31T20:59:59Z', requestId: randomUUID() }, actor);
      const receipts = await p.payment.count();
      await lessons.payWithMembership(lesson.id, membership.id, actor);
      await assert.rejects(lessons.payWithMembership(lesson.id, membership.id, actor));
      if (!completed) await lessons.updateLessonStatus(lesson.id, 'COMPLETED', {}, actor);
      assert.equal((await p.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 3);
      assert.equal(await p.membershipOp.count({ where: { lessonId: lesson.id, type: 'DEBIT' } }), 1);
      const journal = await p.revenueRecognition.findMany({ where: { bookingId: lesson.bookings[0].id } });
      assert.equal(journal.reduce((sum, row) => sum + Number(row.amount), 0), 1000);
      assert.equal(journal.filter(row => row.membershipId === membership.id).reduce((sum, row) => sum + Number(row.amount), 0), 1000);
      assert.ok(journal.every(row => row.createdById === actor.id));
      assert.equal(await p.payment.count(), receipts);
      await lessons.updateLessonStatus(lesson.id, 'CANCELLED', {}, actor, { requestId: randomUUID(), refund: false, reason: 'Late payment test' });
      assert.equal((await p.membership.findUniqueOrThrow({ where: { id: membership.id } })).remainedLessons, 4);
      const reversed = await p.revenueRecognition.aggregate({ where: { bookingId: lesson.bookings[0].id }, _sum: { amount: true } });
      assert.equal(reversed._sum.amount.toString(), '0');
    }
  } finally { await p.$disconnect(); }
});

