require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { StaffService } = require('../dist/staff/staff.service');
const { TrainerPayoutService } = require('../dist/staff/trainer-payout.service');
const { PeriodClosingService } = require('../dist/payments/period-closing.service');
const { MonthlyClosingService } = require('../dist/payments/monthly-closing.service');
const { FinanceService } = require('../dist/payments/finance.service');
const { UsersService } = require('../dist/users/users.service');

test('PostgreSQL payroll: actual lessons, rollback after expense insertion, concurrent retries, privacy and cash/card balances', { skip: process.env.RUN_STAFF_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname)); assert.match(url.searchParams.get('schema'), /^staff_check_\d+$/);
  const p = new PrismaClient(), service = new StaffService(p), finance = new FinanceService(p);
  try {
    const trainer = await p.trainer.create({ data: { name: 'Тренер', fullName: 'Тренер' } });
    const user = await p.user.create({ data: { email: `${randomUUID()}@staff.test`, passwordHash: 'test', role: 'ADMIN', trainerId: trainer.id } });
    const actor = { id: user.id, role: 'ADMIN' };
    const owner = await p.user.create({ data: { email: 'owner-payroll@test.local', passwordHash: 'test', role: 'OWNER' } });
    assert.ok((await service.candidates(owner)).some(candidate => candidate.id === owner.id && candidate.crmAccess));
    assert.ok(!(await service.candidates(actor)).some(candidate => candidate.id === owner.id));
    const ownerProfile = await service.saveProfile({ userId: owner.id, role: 'OWNER', fullName: 'Владелец клуба' }, owner);
    await service.saveProfile({ roleTitle: 'Руководитель клуба' }, owner, ownerProfile.id);
    const staff = await service.saveProfile({ userId: user.id, fullName: 'Тест расчета', roleTitle: 'Тренер', shiftRate: 1500.1, lessonRate: 400.2, groupLessonRate: 700.3, lessonPercentage: 12.5 }, actor);
    await p.user.update({ where: { id: user.id }, data: { vkUserId: 321001n, telegramUserId: '321002' } });
    const eventRules = { staffPayrollAccrued: { enabled: true, channel: 'TELEGRAM' } };
    await p.clubNotificationSettings.upsert({ where: { id: 1 }, create: { eventRules }, update: { eventRules } });
    assert.deepEqual(await service.profiles(owner, {}), await service.profiles(actor, {}));
    const administrators = await service.profiles(owner, { group: 'administration' });
    assert.deepEqual(administrators.data.map(row => row.user.role).sort(), ['ADMIN', 'OWNER']);
    const owners = await service.profiles(owner, { role: 'OWNER' });
    assert.equal(owners.total, 1);
    assert.equal(owners.data[0].roleTitle, 'Руководитель клуба');
    assert.equal(owners.data[0].user.crmAccess, true);
    const { data: accounts } = await new UsersService(p).findAll({});
    const ownerAccount = accounts.find(account => account.id === owner.id);
    assert.equal(ownerAccount.role, 'OWNER');
    assert.equal(ownerAccount.crmAccess, true);
    assert.equal(ownerAccount.passwordHash, undefined);
    const client = await p.client.create({ data: { name: 'Клиент' } });
    const offering = await p.service.create({ data: { name: 'Урок', durationMinutes: 60, maxCapacity: 2, price: 9999 } });
    const arena = await p.arena.create({ data: { name: randomUUID(), capacity: 2, maxRidersCapacity: 2 } });
    const horses = await Promise.all([0, 1].map(() => p.horse.create({ data: { name: randomUUID() } })));
    for (const [index, amounts] of [[1, [1000.1]], [2, [1000.1, 2000.2]], [3, [9999]]]) {
      await p.lesson.create({ data: { trainerId: trainer.id, serviceId: offering.id, arenaId: arena.id, status: index === 3 ? 'CANCELLED' : 'COMPLETED', startTime: new Date(`2026-01-0${index}T09:00Z`), endTime: new Date(`2026-01-0${index}T10:00Z`), bookings: { create: amounts.map((costAmount, i) => ({ trainerId: trainer.id, clientId: client.id, serviceType: 'dressage', horseId: horses[i].id, arenaId: arena.id, costAmount, status: 'scheduled', startTime: new Date(`2026-01-0${index}T09:00Z`), endTime: new Date(`2026-01-0${index}T10:00Z`) })) } } });
    }
    await service.createShifts({ staffId: staff.id, dates: ['2026-01-01', '2026-01-02', '2026-01-03'], startTime: '08:00', endTime: '20:00' }, actor);
    const assignment = { key: { startsWith: `club|staffShift|staff|${user.id}|assigned:` } };
    assert.equal(await p.vkNotification.count({ where: assignment }), 1);
    assert.equal(await p.telegramNotification.count({ where: assignment }), 0);
    const shifts = await service.shifts({ staffId: staff.id, from: '2026-01-01', to: '2026-01-31' }, actor);
    await service.changeShift(shifts.data[0].id, { status: 'COMPLETED' }, actor); await service.changeShift(shifts.data[1].id, { status: 'COMPLETED' }, actor); await service.changeShift(shifts.data[2].id, { status: 'SICK' }, actor);
    // A duplicate in a batch rolls back the entire batch, including the new date.
    await assert.rejects(() => service.createShifts({ staffId: staff.id, dates: ['2026-01-04', '2026-01-01'], startTime: '08:00', endTime: '20:00' }, actor), e => e.status === 409);
    assert.equal(await p.workShift.count({ where: { staffId: staff.id } }), 3);
    const period = { staffId: staff.id, from: '2026-01-01', to: '2026-01-31' };
    const preview = (await service.calculate(period, actor)).data[0];
    assert.equal(preview.lessonsCount, 2); assert.equal(preview.shiftsCount, 2); assert.equal(preview.totalAmount.toFixed(2), '10100.70');
    const row = await service.savePayroll({ ...period, bonuses: 100.1, penalties: 50.2 }, actor);
    const accrued = { key: { startsWith: `club|staffPayrollAccrued|staff|${user.id}|payroll:${row.id}:` } };
    assert.equal(await p.telegramNotification.count({ where: accrued }), 1);
    assert.equal(await p.vkNotification.count({ where: accrued }), 0);
    await assert.rejects(() => service.savePayroll({ ...period, bonuses: 1, penalties: 0, expectedUpdatedAt: null }, actor), e => e.status === 409);
    await assert.rejects(() => service.savePayroll({ ...period, bonuses: 1, penalties: 0, expectedUpdatedAt: '2000-01-01T00:00:00.000Z' }, actor), e => e.status === 409);
    assert.equal(row.totalAmount.toFixed(2), '10150.60');
    const payout = { calculationId: row.id, paymentMethod: 'CASH', expectedTotal: 10150.60 };
    await p.staffProfile.update({ where: { id: staff.id }, data: { shiftRate: 2000 } });
    await assert.rejects(() => service.payout(payout, owner), e => e.status === 409); assert.equal(await p.expense.count(), 0);
    await p.staffProfile.update({ where: { id: staff.id }, data: { shiftRate: 1500.1 } });
    await assert.rejects(() => service.payout(payout, owner), e => e.getResponse().code === 'INSUFFICIENT_PAYROLL_FUNDS');
    assert.equal(await p.expense.count(), 0);
    const fundingClient = await p.client.create({ data: { name: 'Cash and card funding' } });
    await p.payment.createMany({ data: [
      { clientId: fundingClient.id, amount: 25000, method: 'CASH', status: 'PAID', paidAt: new Date('2026-01-01T10:00:00Z') },
      { clientId: fundingClient.id, amount: 100, method: 'CARD', status: 'PAID', paidAt: new Date('2026-01-01T10:00:00Z') },
    ] });
    // Fail after creating Expense, at the final update: both changes must roll back.
    await p.$executeRawUnsafe(`CREATE FUNCTION reject_staff_test_payout() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."isPaid" THEN RAISE EXCEPTION 'forced payroll rollback'; END IF; RETURN NEW; END $$`);
    await p.$executeRawUnsafe(`CREATE TRIGGER reject_staff_test_payout BEFORE UPDATE ON "PayrollCalculation" FOR EACH ROW EXECUTE FUNCTION reject_staff_test_payout()`);
    const payoutNotification = { key: { startsWith: `club|staffPayrollPaid|staff|${user.id}|payroll:${row.id}:` } };
    await assert.rejects(() => service.payout(payout, owner)); assert.equal(await p.expense.count(), 0); assert.equal((await p.payrollCalculation.findUnique({ where: { id: row.id } })).isPaid, false);
    assert.equal(await p.vkNotification.count({ where: payoutNotification }), 0);
    await p.$executeRawUnsafe(`DROP TRIGGER reject_staff_test_payout ON "PayrollCalculation"`); await p.$executeRawUnsafe(`DROP FUNCTION reject_staff_test_payout()`);
    const before = await finance.summary({ from: '2026-01-01', to: '2099-01-01', page: 1, pageSize: 20 });
    const paid = await Promise.all([service.payout(payout, owner), service.payout(payout, owner), service.payout(payout, owner)]);
    assert.equal(new Set(paid.map(row => row.expenseId)).size, 1); assert.equal(await p.expense.count(), 1);
    assert.equal(await p.vkNotification.count({ where: payoutNotification }), 1);
    assert.equal(await p.telegramNotification.count({ where: payoutNotification }), 0);
    const expense = await p.expense.findUnique({ where: { id: paid[0].expenseId } });
    assert.equal(expense.category, 'SALARY'); assert.equal(expense.createdById, owner.id); assert.equal(expense.amount.toFixed(2), '10150.60'); assert.match(expense.description, /2026-01-01–2026-01-31/);
    const after = await finance.summary({ from: '2026-01-01', to: '2099-01-01', page: 1, pageSize: 20 });
    assert.equal(before.balanceCash.minus(after.balanceCash).toFixed(2), '10150.60');
    await assert.rejects(() => finance.cancel(expense.id, actor), e => e.status === 409);
    await assert.rejects(() => service.payout({ ...payout, paymentMethod: 'CARD' }, owner), e => e.status === 409);
    await assert.rejects(() => service.savePayroll({ ...period, to: '2026-02-01', bonuses: 0, penalties: 0 }, actor), e => e.status === 409);
    await assert.rejects(() => service.changeShift(shifts.data[0].id, { status: 'ABSENT' }, actor), e => e.status === 409);
    await p.staffProfile.update({ where: { id: staff.id }, data: { shiftRate: 9999 } });
    assert.equal((await service.calculate(period, actor)).data[0].totalAmount.toFixed(2), '10150.60');
    const card = await service.savePayroll({ staffId: staff.id, from: '2026-02-01', to: '2026-02-28', bonuses: 100, penalties: 0 }, actor);
    await service.payout({ calculationId: card.id, expectedTotal: 100, paymentMethod: 'CARD' }, owner);
    const cardBalance = await finance.summary({ from: '2026-01-01', to: '2099-01-01', page: 1, pageSize: 20 });
    assert.equal(cardBalance.balanceCash.toString(), after.balanceCash.toString()); assert.equal(after.balanceCard.minus(cardBalance.balanceCard).toString(), '100');
    const reader = { id: user.id, role: 'TRAINER' };
    assert.equal((await service.calculate(period, reader)).total, 1);
    await assert.rejects(() => service.calculate({ ...period, staffId: randomUUID() }, reader), e => e.status === 403);

    const closedPeriod = { staffId: staff.id, from: '2026-03-01', to: '2026-03-31' };
    await service.createShifts({ staffId: staff.id, date: '2026-03-05', startTime: '08:00', endTime: '20:00' }, actor);
    const marchShift = (await service.shifts(closedPeriod, actor)).data[0];
    await service.changeShift(marchShift.id, { status: 'COMPLETED' }, actor);
    const march = await service.savePayroll({ ...closedPeriod, bonuses: 0, penalties: 0 }, actor);
    await p.monthlyFinancialClosing.create({ data: {
      year: 2026, month: 3, closedById: owner.id, cashFlowIncome: 0, cashFlowExpense: 0,
      recognizedRevenue: 0, deferredRevenueCarriedOver: 0, activeMembershipsCarriedOver: 0,
    } });
    await p.staffProfile.update({ where: { id: staff.id }, data: { shiftRate: 1500 } });
    const frozen = (await service.calculate(closedPeriod, actor)).data[0];
    assert.equal(frozen.periodClosed, true);
    assert.equal(frozen.totalAmount.toFixed(2), '9999.00');
    await assert.rejects(() => service.savePayroll({ ...closedPeriod, bonuses: 10, penalties: 0 }, actor), /Период начисления закрыт/);
    await assert.rejects(() => p.payrollCalculation.update({ where: { id: march.id }, data: { totalAmount: 10000 } }), /Период .* закрыт/);
    const missing = { ...closedPeriod, to: '2026-03-15' };
    const missingPreview = (await service.calculate(missing, actor)).data[0];
    assert.equal(missingPreview.periodClosed, true);
    assert.equal(missingPreview.totalAmount, undefined);
    await assert.rejects(() => service.savePayroll({ ...missing, bonuses: 0, penalties: 0 }, actor), /Период начисления закрыт/);
    const settled = await service.payout({ calculationId: march.id, expectedTotal: 9999, paymentMethod: 'CASH' }, owner);
    assert.equal(settled.isPaid, true);
    const marchExpense = await p.expense.findUnique({ where: { id: settled.expenseId } });
    assert.equal(marchExpense.amount.toFixed(2), '9999.00');
  } finally { await p.$disconnect(); }
});

test('PostgreSQL: a trainer draft can be approved and paid at its frozen amount after month close', { skip: process.env.RUN_STAFF_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^staff_check_\d+$/);
  const p = new PrismaClient();
  try {
    const admin = await p.user.create({ data: { email: 'late-trainer-admin@test.local', passwordHash: 'test', role: 'ADMIN' } });
    const owner = await p.user.create({ data: { email: 'late-trainer-owner@test.local', passwordHash: 'test', role: 'OWNER' } });
    const trainer = await p.trainer.create({ data: { name: 'Выплата после закрытия' } });
    const client = await p.client.create({ data: { name: 'Cash funding' } });
    await p.payment.create({ data: { clientId: client.id, amount: 1000, method: 'CASH',
      status: 'PAID', paidAt: new Date('2026-04-01T10:00:00Z') } });
    const offering = await p.service.create({ data: { name: 'Урок', price: '1000.50', durationMinutes: 60 } });
    await p.lesson.create({ data: {
      trainerId: trainer.id, serviceId: offering.id, status: 'COMPLETED',
      startTime: new Date('2026-04-20T08:00Z'), endTime: new Date('2026-04-20T09:00Z'),
    } });
    const payroll = new TrainerPayoutService(p);
    const closing = new PeriodClosingService(p, new MonthlyClosingService(p));
    const dto = { type: 'FINAL_SALARY', month: '2026-04', trainerId: trainer.id };
    const [draft] = await payroll.generate(dto, admin);
    assert.equal(draft.status, 'DRAFT');
    const period = { type: 'MONTH', month: dto.month };
    const closed = await closing.close(period, admin);
    assert.equal(closed.isClosed, true);
    await assert.rejects(() => p.trainerPayout.update({ where: { id: draft.id }, data: { status: 'APPROVED', commissionPercent: 50 } }), /закрыт/);
    await assert.rejects(() => payroll.generate(dto, admin), /уже сохранены/);
    await assert.rejects(() => payroll.transition(draft.id, true, owner), /Сначала утвердите/);
    await p.service.update({ where: { id: offering.id }, data: { price: 2500 } });
    assert.equal((await payroll.list({ month: dto.month })).find(row => row.id === draft.id).accrualMonthClosed, true);
    const approved = await payroll.transition(draft.id, false, admin);
    assert.equal(approved.status, 'APPROVED');
    assert.deepEqual(approved.lessonBreakdown, draft.lessonBreakdown);
    assert.throws(() => payroll.transition(draft.id, true, { ...admin, role: 'MANAGER' }), { status: 403 });
    const payments = await Promise.all([payroll.transition(draft.id, true, owner), payroll.transition(draft.id, true, owner)]);
    const [paid] = payments;
    assert.equal(payments[1].expenseId, paid.expenseId);
    assert.equal(paid.totalAmount.toFixed(2), '300.15');
    const expense = await p.expense.findUniqueOrThrow({ where: { id: paid.expenseId } });
    assert.equal(expense.isPriorPeriodExpense, true);
    assert.equal(expense.createdById, owner.id);
    assert.deepEqual(expense.date, paid.paidAt);
    assert.deepEqual((await closing.preview(period)).cashboxes, closed.cashboxes);
  } finally { await p.$disconnect(); }
});
