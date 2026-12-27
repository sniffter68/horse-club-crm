const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { LessonsService } = require('../dist/lessons/lessons.service');
const { MembershipLedgerService } = require('../dist/memberships/membership-ledger.service');
const { cashboxChannelBalance } = require('../dist/payments/cashbox-balances');

test('Lesson settlement in an isolated PostgreSQL schema', { skip: process.env.RUN_FINANCIAL_MONTH_TESTS !== '1' }, async t => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^financial_month_check_\d+$/);
  const p = new PrismaClient();
  t.after(() => p.$disconnect());
  const api = new LessonsService(p, new MembershipLedgerService(p));
  const actor = await p.user.create({ data: { email: randomUUID() + '@test.local', role: 'ADMIN', passwordHash: 'test' } });
  const client = await p.client.create({ data: { name: 'Участник' } });
  const service = await p.service.create({ data: { name: 'Урок', price: 2000, durationMinutes: 60, allowMembership: true, trainerParticipation: false } });
  const startTime = new Date('2027-05-10T09:00:00Z');
  const endTime = new Date(+startTime + 3600000);
  await p.clubPaymentSettings.upsert({ where: { id: 1 }, create: { id: 1, enableTerminal: true, terminalAcquiringPercent: 2 },
    update: { enableTerminal: true, terminalAcquiringPercent: 2 } });
  await p.payment.create({ data: { status: 'PAID', paidAt: new Date('2026-01-01'), method: 'CASH', amount: 10000, clientId: client.id } });
  const balance = async (method = 'CASH', box = 'MAIN') => Number(await cashboxChannelBalance(p, box, method, new Date()));
  const create = async (cost = 2000, clients = [client]) => p.lesson.create({ data: { startTime, endTime, serviceId: service.id,
    cost: cost * clients.length, bookings: { create: clients.map(c => ({ clientId: c.id, legacyLessonBinding: true, costAmount: cost, startTime, endTime,
      payments: { create: { clientId: c.id, amount: cost, status: 'PENDING', method: 'UNSPECIFIED' } } })) } }, include: { bookings: true } });
  const settle = (lesson, receipts = [], membershipId) => ({ requestId: randomUUID(),
    participants: [{ bookingId: lesson.bookings[0].id, attended: true, receipts, membershipId }] });
  const complete = (lesson, dto) => api.updateLessonStatus(lesson.id, 'COMPLETED', dto, actor);
  const cancel = (lesson, fields = {}) => api.deleteLesson(lesson.id, actor, { requestId: randomUUID(), reason: 'Отмена', refund: true, confirmed: true, ...fields });
  const earned = async lesson => Number((await p.revenueRecognition.aggregate({ where: { bookingId: lesson.bookings[0].id }, _sum: { amount: true } }))._sum.amount);
  const cash = { method: 'CASH', amount: 2000 };
  await t.test('1, 9. Cash, duplicate completion and cancellation', async () => {
    const lesson = await create();
    const dto = settle(lesson, [cash]);
    const results = await Promise.all([complete(lesson, dto), complete(lesson, dto)]);
    assert.equal(results[0].bookings[0].attended, true);
    assert.equal(await balance(), 12000);
    assert.equal(await earned(lesson), 2000);
    const quote = await api.refundQuote(lesson.id, actor);
    assert.equal(Number(quote.amount), 2000);
    assert.equal(Number(quote.balances.find(b => b.cashbox === 'MAIN' && b.method === 'CASH').balance), 12000);
    await assert.rejects(complete(lesson, { ...dto, participants: [] }), /Идентификатор/);
    const refund = { requestId: randomUUID() };
    await Promise.all([cancel(lesson, refund), cancel(lesson, refund)]);
    assert.equal(await balance(), 10000);
    assert.equal(await earned(lesson), 0);
    assert.equal(await p.payment.count({ where: { bookingId: lesson.bookings[0].id, status: 'PAID' } }), 1);
    assert.equal(await p.expense.count({ where: { refundPayment: { bookingId: lesson.bookings[0].id } } }), 1);
  });
  await t.test('2. Prepayment and full advance', async () => {
    for (const amount of [500, 2000]) {
      const lesson = await create();
      const bookingId = lesson.bookings[0].id;
      await p.payment.create({ data: { clientId: client.id, bookingId, status: 'PAID', method: 'CASH', amount } });
      await p.booking.update({ where: { id: bookingId }, data: { prepaymentAmount: amount } });
      await p.lesson.update({ where: { id: lesson.id }, data: { prepaymentAmount: amount } });
      await complete(lesson, settle(lesson, amount === 500 ? [{ ...cash, amount: 1500 }] : []));
      assert.equal(await earned(lesson), 2000);
      assert.equal(await balance(), 12000);
      await cancel(lesson);
    }
  });
  await t.test('3. Acquiring fee is retained', async () => {
    const lesson = await create();
    await complete(lesson, settle(lesson, [{ method: 'TERMINAL', amount: 2000 }]));
    assert.equal(await balance('BANK_ACCOUNT'), 1960);
    await assert.rejects(cancel(lesson), /Недостаточно/);
    await p.payment.create({ data: { clientId: client.id, status: 'PAID', paidAt: new Date('2026-01-01'), method: 'BANK_ACCOUNT', amount: 100 } });
    await cancel(lesson);
    assert.equal(await balance('BANK_ACCOUNT'), 60);
  });
  for (const type of ['fixed_lessons', 'deposit']) await t.test('4, 5. ' + type, async () => {
    const lesson = await create();
    const fixed = type === 'fixed_lessons';
    const member = await p.membership.create({ data: { type, clientId: client.id, validFrom: new Date('2020-01-01'),
      validTo: new Date('2099-01-01'), validUntil: new Date('2099-01-01'), ...(fixed
        ? { totalLessons: 8, remainedLessons: 8, totalPrice: 12000, pricePerLesson: 1500 }
        : { initialUnits: 5000, remainingUnits: 5000 }) } });
    const read = async () => { const m = await p.membership.findUniqueOrThrow({ where: { id: member.id } }); return fixed ? m.remainedLessons : Number(m.remainingUnits); };
    await complete(lesson, settle(lesson, [], member.id));
    assert.equal(await read(), fixed ? 7 : 3000);
    assert.equal(await earned(lesson), fixed ? 1500 : 2000);
    assert.equal(await balance(), 10000);
    const requestId = randomUUID();
    await cancel(lesson, { requestId });
    await cancel(lesson, { requestId });
    assert.equal(await read(), fixed ? 8 : 5000);
    assert.equal(await earned(lesson), 0);
  });
  await t.test('Deposit and cash are restored separately', async () => {
    const lesson = await create();
    const member = await p.membership.create({ data: { type: 'deposit', clientId: client.id,
      validFrom: new Date('2020-01-01'), validTo: new Date('2099-01-01'), initialUnits: 1200, remainingUnits: 1200 } });
    await complete(lesson, settle(lesson, [{ method: 'CASH', amount: 800 }], member.id));
    assert.equal(await balance(), 10800);
    assert.equal(await earned(lesson), 2000);
    assert.equal(Number((await p.membership.findUniqueOrThrow({ where: { id: member.id } })).remainingUnits), 0);
    await cancel(lesson);
    assert.equal(await balance(), 10000);
    assert.equal(Number((await p.membership.findUniqueOrThrow({ where: { id: member.id } })).remainingUnits), 1200);
    assert.equal(await earned(lesson), 0);
  });
  await t.test('6. Moving a prepaid lesson preserves the receipt and blocks an occupied time', async () => {
    await p.clubSchedule.upsert({ where: { id: 1 }, create: { id: 1, daysOfWeekOff: [] }, update: { daysOfWeekOff: [] } });
    const lesson = await create();
    const bookingId = lesson.bookings[0].id;
    await p.payment.create({ data: { bookingId, clientId: client.id, status: 'PAID', method: 'CASH', amount: 2000 } });
    await p.booking.update({ where: { id: bookingId }, data: { isPaid: true, prepaymentAmount: 2000 } });
    const move = time => api.rescheduleLesson(lesson.id, time, 60, undefined, undefined, actor);
    const moved = await move('2027-05-11T09:00:00Z');
    assert.equal(moved.bookings[0].id, bookingId);
    assert.equal(await balance(), 12000);
    await create();
    await assert.rejects(move(startTime.toISOString()));
    assert.equal(+(await api.findOne(lesson.id)).startTime, +moved.startTime);
    await cancel(lesson);
  });
  await t.test('7, 10. Alternative source and insufficient funds', async () => {
    const lesson = await create();
    await complete(lesson, settle(lesson, [cash]));
    const other = { refundCashbox: 'BOARDING' };
    await assert.rejects(cancel(lesson, other), /Недостаточно/);
    assert.equal((await api.findOne(lesson.id)).status, 'COMPLETED');
    const horse = await p.horse.create({ data: { name: 'Тест' } });
    const contract = await p.boardingContract.create({ data: { horseId: horse.id, clientId: client.id, startsAt: startTime, monthlyRate: 3000 } });
    await p.payment.create({ data: { clientId: client.id, boardingContractId: contract.id, amount: 3000, paidAt: new Date('2026-01-01'), status: 'PAID', method: 'CASH' } });
    await cancel(lesson, other);
    assert.equal(await balance('CASH', 'BOARDING'), 1000);
    assert.equal(await balance(), 12000);
  });
  await t.test('8. Agreed price and split payment', async () => {
    const lesson = await create(1500);
    await complete(lesson, settle(lesson, [{ method: 'CASH', amount: 500 }, { method: 'CARD', amount: 1000 }]));
    assert.equal(await earned(lesson), 1500);
    assert.equal(await balance('CARD'), 1000);
    await assert.rejects(cancel(lesson, { refundMethod: 'CASH', refundAmount: 1501 }), /превышает/);
    await cancel(lesson, { refundMethod: 'CASH', refundAmount: 1200 });
    assert.equal(await earned(lesson), 300);
  });
  await t.test('Group payer, absence and cancellation of one participant', async () => {
    const others = await Promise.all(['Второй', 'Третий'].map(name => p.client.create({ data: { name } })));
    const lesson = await create(2000, [client, ...others]);
    const dto = { requestId: randomUUID(), participants: lesson.bookings.map((b, index) => ({
      bookingId: b.id, attended: index !== 2, receipts: index === 2 ? [] : [{ ...cash, payerId: lesson.bookings[0].clientId }],
    })) };
    const done = await complete(lesson, dto);
    assert.equal(done.bookings.filter(b => b.attended).length, 2);
    assert.equal(done.bookings.find(b => b.status === 'no_show').attended, false);
    assert.equal(await p.revenueRecognition.count({ where: { bookingId: { in: lesson.bookings.map(b => b.id) } } }), 2);
    const bookingId = lesson.bookings[1].id;
    await cancel(lesson, { bookingId });
    assert.equal((await api.findOne(lesson.id)).bookings.length, 2);
    assert.equal(await earned(lesson), 2000);
    await cancel(lesson);
    assert.equal(await earned(lesson), 0);
  });
  await t.test('Rollback, unpaid cancellation and debt', async () => {
    const lesson = await create();
    await assert.rejects(complete(lesson, settle(lesson, [{ method: 'CASH', amount: 500 }, { method: 'BANK_ACCOUNT', amount: 1500 }])));
    assert.equal((await api.findOne(lesson.id)).status, 'SCHEDULED');
    assert.equal(await p.payment.count({ where: { bookingId: lesson.bookings[0].id, status: 'PAID' } }), 0);
    await cancel(lesson, { refund: false });
    const debt = await create();
    await complete(debt, settle(debt, [{ method: 'CASH', amount: 500 }]));
    assert.equal(await earned(debt), 2000);
    assert.equal((await api.findOne(debt.id)).paymentStatus, 'PARTIALLY_PAID');
  });
  await t.test('No-show penalties are separate from delivered service revenue', async () => {
    const lesson = await create();
    const bookingId = lesson.bookings[0].id;
    await p.payment.create({ data: { status: 'PAID', method: 'CASH', clientId: client.id, bookingId, amount: 500 } });
    await api.updateLessonStatus(lesson.id, 'NO_SHOW', {}, actor);
    assert.equal(await earned(lesson), 500);
    assert.equal((await p.revenueRecognition.findFirstOrThrow({ where: { bookingId } })).type, 'NO_SHOW_RETENTION');
    await cancel(lesson);
    assert.equal(await earned(lesson), 0);
    const visit = await create();
    const member = await p.membership.create({ data: { clientId: client.id, type: 'fixed_lessons', totalLessons: 4, remainedLessons: 4,
      totalPrice: 6000, pricePerLesson: 1500, validFrom: new Date('2020-01-01'), validUntil: new Date('2099-01-01') } });
    await p.booking.update({ where: { id: visit.bookings[0].id }, data: { membershipId: member.id } });
    await api.updateLessonStatus(visit.id, 'NO_SHOW', {}, actor);
    assert.equal(await earned(visit), 1500);
    assert.equal((await p.revenueRecognition.findFirstOrThrow({ where: { bookingId: visit.bookings[0].id } })).type, 'NO_SHOW_VISIT');
    await cancel(visit);
    assert.equal(await earned(visit), 0);
  });
  const group = async () => create(2000, [client, await p.client.create({ data: { name: 'Другой' } })]);
  await t.test('P0 approved payroll prevents participant and legacy cancellation', async () => {
    const lesson = await group();
    const trainer = await p.trainer.create({ data: { name: 'Payroll lock' } });
    await p.lesson.update({ where: { id: lesson.id }, data: { trainerId: trainer.id } });
    await complete(lesson, { requestId: randomUUID(), participants: lesson.bookings.map(b => ({ bookingId: b.id, attended: true })) });
    await p.trainerPayout.create({ data: { trainerId: trainer.id, month: '2027-05', type: 'FINAL_SALARY',
      periodStart: new Date('2027-05-01'), periodEnd: new Date('2027-05-31'), lessonsCount: 1, nominalBase: 2000,
      accrued: 600, advanceDeducted: 0, totalAmount: 600, lessonBreakdown: [{ id: lesson.id }], createdById: actor.id, status: 'APPROVED' } });
    await assert.rejects(cancel(lesson, { bookingId: lesson.bookings[0].id }), /зарплат/);
    await assert.rejects(api.deleteLesson(lesson.id, actor, { refund: false }), /зарплат/);
    assert.equal(await earned(lesson), 2000);
  });
  await t.test('P0 paid staff payroll blocks cancellation even outside trainer statements', async () => {
    const lesson = await create();
    const trainer = await p.trainer.create({ data: { name: 'Paid staff' } });
    const user = await p.user.create({ data: { email: randomUUID() + '@test.local', role: 'TRAINER', passwordHash: 'test', trainerId: trainer.id } });
    const staff = await p.staffProfile.create({ data: { userId: user.id, fullName: trainer.name, roleTitle: 'Тренер' } });
    await p.lesson.update({ where: { id: lesson.id }, data: { trainerId: trainer.id } });
    await complete(lesson, settle(lesson, [cash]));
    const salary = await p.expense.create({ data: { amount: 600, category: 'SALARY', paymentMethod: 'CASH',
      date: new Date(), createdById: actor.id, description: 'Staff salary' } });
    await p.payrollCalculation.create({ data: { staffId: staff.id, createdById: actor.id, isPaid: true, paidAt: salary.date, expenseId: salary.id,
      periodStart: new Date('2027-05-01'), periodEnd: new Date('2027-05-31'), shiftsCount: 0, shiftsTotal: 0,
      lessonsCount: 1, lessonsTotal: 600, totalAmount: 600, lessonBreakdown: [{ id: lesson.id }] } });
    await assert.rejects(cancel(lesson), /Зарплата/);
    assert.equal(await earned(lesson), 2000);
  });
  await t.test('P0 approval races cancellation and a paid advance locks the lesson', async () => {
    const { TrainerPayoutService } = require('../dist/staff/trainer-payout.service');
    const payroll = new TrainerPayoutService(p);
    const owner = await p.user.create({ data: { email: randomUUID() + '@test.local', role: 'OWNER', passwordHash: 'test' } });
    for (const race of [false, true]) {
      const lesson = await create();
      const trainer = await p.trainer.create({ data: { name: 'Race' } });
      await p.lesson.update({ where: { id: lesson.id }, data: { trainerId: trainer.id } });
      await complete(lesson, settle(lesson, [cash]));
      const [draft] = await payroll.generate({ trainerId: trainer.id, month: '2027-05', type: 'ADVANCE' }, actor);
      if (!race) {
        await payroll.transition(draft.id, false, actor);
        await payroll.transition(draft.id, true, owner);
        await assert.rejects(cancel(lesson), /зарплат/);
        assert.equal(await earned(lesson), 2000);
        continue;
      }
      const results = await Promise.allSettled([payroll.transition(draft.id, false, actor), cancel(lesson)]);
      assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
      const rejected = results.find(r => r.status === 'rejected');
      assert.equal(rejected.reason.status, 409);
      const approved = results[0].status === 'fulfilled';
      assert.equal((await p.trainerPayout.findUniqueOrThrow({ where: { id: draft.id } })).status, approved ? 'APPROVED' : 'DRAFT');
      assert.equal(await earned(lesson), approved ? 2000 : 0);
    }
  });
  for (const visit of [true, false]) await t.test('P0 partial no-show reversal ' + (visit ? 'visit' : 'retention'), async () => {
    const lesson = await group();
    const { id: bookingId, clientId } = lesson.bookings[0];
    const member = visit && await p.membership.create({ data: { clientId, type: 'fixed_lessons', totalLessons: 4, remainedLessons: 4,
      totalPrice: 6000, pricePerLesson: 1500, validFrom: new Date('2020-01-01'), validUntil: new Date('2099-01-01') } });
    if (member) await p.booking.update({ where: { id: bookingId }, data: { membershipId: member.id } });
    else await p.payment.create({ data: { status: 'PAID', method: 'CASH', clientId, bookingId, amount: 500 } });
    await api.updateLessonStatus(lesson.id, 'NO_SHOW', {}, actor);
    assert.equal(await earned(lesson), visit ? 1500 : 500);
    const fields = { bookingId, requestId: randomUUID() };
    await Promise.all([cancel(lesson, fields), cancel(lesson, fields)]);
    assert.equal(await earned(lesson), 0);
    assert.equal(await p.revenueRecognition.count({ where: { bookingId } }), 2);
    if (member) assert.equal((await p.membership.findUniqueOrThrow({ where: { id: member.id } })).remainedLessons, 4);
    else assert.equal(await p.expense.count({ where: { refundPayment: { bookingId } } }), 1);
    await cancel(lesson);
    assert.equal(await earned(lesson), 0);
  });
  await t.test('P0 schedule cannot expose hidden cashbox', async () => {
    const lesson = await create();
    await complete(lesson, settle(lesson, [cash]));
    await p.roleModulePermission.update({ where: { role_module: { role: 'MANAGER', module: 'CASHBOX' } }, data: { accessLevel: 'HIDDEN' } });
    const manager = { ...actor, role: 'MANAGER' };
    const { LessonsController } = require('../dist/lessons/lessons.controller');
    const controller = new LessonsController(api);
    await assert.rejects(controller.refundQuote(lesson.id, manager), { status: 403 });
    await assert.rejects(controller.refundQuote(lesson.id, { ...actor, role: 'TRAINER' }), { status: 403 });
    const free = await create();
    const redacted = await controller.refundQuote(free.id, manager);
    assert.deepEqual(Object.keys(redacted).sort(), ['balances', 'cancelled', 'participants', 'receipts']);
    assert.deepEqual(redacted.balances, []);
    assert.deepEqual(Object.keys(redacted.participants[0]).sort(), ['id', 'name']);
    await api.deleteLesson(free.id, manager, { refund: false });
    await p.roleModulePermission.update({ where: { role_module: { role: 'MANAGER', module: 'CASHBOX' } }, data: { accessLevel: 'READ_ONLY' } });
    assert.ok((await controller.refundQuote(lesson.id, manager)).balances.length);
    await assert.rejects(api.deleteLesson(lesson.id, manager, { refund: false }), { status: 403 });
  });
  await t.test('P0 paid cancellation needs requestId even on DELETE', async () => {
    const lesson = await create();
    await complete(lesson, settle(lesson, [cash]));
    await assert.rejects(api.deleteLesson(lesson.id, actor, { refund: true }), /requestId/);
    await assert.rejects(api.deleteLesson(lesson.id, actor, { refund: false }), /requestId/);
    const { LessonsController } = require('../dist/lessons/lessons.controller');
    const controller = new LessonsController(api);
    await assert.rejects(controller.cancel(lesson.id, { refund: true }, actor), /requestId/);
    await assert.rejects(controller.updateStatus(lesson.id, { status: 'CANCELLED', refund: true }, actor), /requestId/);
    await assert.rejects(controller.remove(lesson.id, actor, { refund: true }), /requestId/);
    await assert.rejects(cancel(lesson, { reason: ' ' }), /причину/);
    await assert.rejects(cancel(lesson, { requestId: 'invalid' }), /requestId/);
    assert.equal(await earned(lesson), 2000);
  });
  await t.test('P0 HTTP guards, financial endpoints and replay across cancellation routes', async () => {
    const { Test } = require('@nestjs/testing');
    const { ValidationPipe } = require('@nestjs/common');
    const { LessonsController } = require('../dist/lessons/lessons.controller');
    const { JwtAuthGuard } = require('../dist/auth/guards/jwt-auth.guard');
    const { ModuleAccessService } = require('../dist/settings/module-access.service');
    const request = require('supertest');
    const lesson = await create();
    await complete(lesson, settle(lesson, [cash]));
    let role = 'MANAGER';
    const module = await Test.createTestingModule({ controllers: [LessonsController],
      providers: [{ provide: LessonsService, useValue: api }, { provide: ModuleAccessService, useValue: new ModuleAccessService(p) }] })
      .overrideGuard(JwtAuthGuard).useValue({ canActivate(ctx) {
        ctx.switchToHttp().getRequest().user = { ...actor, role };
        return true;
      } }).compile();
    const app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
    try {
      const http = request(app.getHttpServer());
      const path = '/lessons/' + lesson.id;
      const quote = () => http.get(path + '/refund-quote');
      const permissions = accessLevel => p.roleModulePermission.update({
        where: { role_module: { role: 'MANAGER', module: 'CASHBOX' } }, data: { accessLevel } });
      await permissions('HIDDEN');
      const hidden = await quote().expect(403);
      assert.doesNotMatch(hidden.text, /balance|receipt|amount|2000|MAIN|BOARDING/i);
      await http.post(path + '/cancel').send({ requestId: randomUUID(), reason: 'Test', refund: true,
        confirmed: true, expectedAvailable: 1 }).expect(403);
      role = 'TRAINER';
      await quote().expect(403);
      role = 'MANAGER';
      await permissions('READ_ONLY');
      await quote().expect(200);
      await http.delete(path).send({ refund: false, requestId: randomUUID(), reason: 'Test' }).expect(403);
      await permissions('FULL');
      assert.equal(Number((await quote().expect(200)).body.amount), 2000);
      await p.clubModuleSettings.update({ where: { module: 'CASHBOX' }, data: { isEnabled: false } });
      await quote().expect(403);
      await http.delete(path).send({ refund: false, requestId: randomUUID(), reason: 'Test' }).expect(403);
      await p.clubModuleSettings.update({ where: { module: 'CASHBOX' }, data: { isEnabled: true } });
      role = 'ADMIN';
      await http.post(path + '/cancel').send({ refund: true }).expect(400);
      await http.delete(path).send({ refund: false }).expect(400);
      await http.patch(path + '/status').send({ status: 'CANCELLED', refund: true }).expect(400);
      await http.patch(path + '/scheduled-cancel').send({ status: 'CANCELLED', reason: 'Test' }).expect(409);
      const body = { requestId: randomUUID(), reason: 'Test', refund: true, confirmed: true };
      await http.post(path + '/cancel').send(body).expect(201);
      await http.delete(path).send(body).expect(200);
      await http.delete(path).send({ ...body, reason: 'Changed' }).expect(409);
      const bookingId = lesson.bookings[0].id;
      assert.equal(await p.cashAuditLog.count({ where: { requestId: body.requestId, actorId: actor.id } }), 1);
      assert.equal(await p.expense.count({ where: { refundPayment: { bookingId } } }), 1);
      assert.equal(await p.ledgerTransaction.count({ where: { bookingId, transactionType: 'refund' } }), 1);
      assert.equal(await earned(lesson), 0);
    } finally { await app.close(); }
  });
  await t.test('Permission, closed period and unconfirmed refund', async () => {
    const lesson = await create();
    await p.roleModulePermission.update({ where: { role_module: { role: 'MANAGER', module: 'CASHBOX' } }, data: { accessLevel: 'READ_ONLY' } });
    await assert.rejects(api.updateLessonStatus(lesson.id, 'COMPLETED', settle(lesson, [cash]), { ...actor, role: 'MANAGER' }),
      error => error.status === 403);
    await complete(lesson, settle(lesson, [cash]));
    await assert.rejects(cancel(lesson, { confirmed: false }), /Подтвердите/);
    await assert.rejects(cancel(lesson, { expectedAvailable: 1000 }), /Платежи изменились/);
    await p.financialPeriodClosing.create({ data: { type: 'MONTH', periodStart: new Date('2027-04-30T21:00:00Z'),
      periodEnd: new Date('2027-05-31T21:00:00Z'), snapshot: {}, closedById: actor.id } });
    await assert.rejects(cancel(lesson));
    assert.equal((await api.findOne(lesson.id)).status, 'COMPLETED');
  });
});
