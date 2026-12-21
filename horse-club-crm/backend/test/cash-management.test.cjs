require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Prisma, Role } = require('@prisma/client');
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const request = require('supertest');
const { CashManagementService } = require('../dist/payments/cash-management.service');
const { FinanceService } = require('../dist/payments/finance.service');
const { CashController } = require('../dist/payments/cash.controller');
const { JwtAuthGuard } = require('../dist/auth/guards/jwt-auth.guard');
const { ModuleAccessGuard } = require('../dist/auth/module-access.guard');
const { RolesGuard } = require('../dist/auth/guards/roles.guard');
const user = { id: randomUUID(), email: 'owner@example.com', role: 'ADMIN' };

function fixture(failAudit = false) {
  let state = {
    payments: [{ id: 'receipt', amount: 1000.10, method: 'CASH', status: 'PAID', archivedAt: null, bookingId: 'booking', membershipId: 'membership' }],
    expenses: [{ id: 'salary', amount: 200, paymentMethod: 'CASH', archivedAt: null, cancelledAt: null, isEncashment: false }],
    shifts: [{ id: 'shift', archivedAt: null, closedAt: null }], audits: [],
    booking: { id: 'booking', isPaid: true }, ledger: { cashDeskPaymentId: 'receipt' }, payroll: { expenseId: 'salary', isPaid: true },
  };
  const matches = (row, where) => Object.entries(where).every(([key, value]) => value === undefined || ['OR', 'date'].includes(key) || row[key] === value);
  const tx = {};
  for (const [model, key] of [['payment', 'payments'], ['expense', 'expenses'], ['cashShift', 'shifts']]) {
    tx[model] = {
      updateMany: async ({ where, data }) => { const rows = state[key].filter(row => matches(row, where)); rows.forEach(row => Object.assign(row, data)); return { count: rows.length }; },
      findUnique: async ({ where }) => { const row = state[key].find(row => matches(row, where)); return row ? { ...row, amount: new Prisma.Decimal(row.amount) } : null; },
      findFirst: async ({ where }) => state[key].find(row => matches(row, where)),
      findMany: async ({ where }) => state[key].filter(row => where.id?.in ? where.id.in.includes(row.id)
        : where.requestId?.in ? where.requestId.in.includes(row.requestId) : matches(row, where))
        .map(row => ({ ...row, amount: new Prisma.Decimal(row.amount) })),
      create: async ({ data }) => {
        const row = { id: randomUUID(), archivedAt: null, cancelledAt: null, ...data };
        if (Prisma.Decimal.isDecimal(row.amount)) row.amount = row.amount.toString();
        state[key].push(row);
        return row;
      },
      aggregate: async ({ where }) => ({ _sum: { amount: state[key].filter(row => matches(row, where)).reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0)) } }),
      groupBy: async ({ by, where }) => {
        const groups = new Map();
        for (const row of state[key].filter(row => matches(row, where))) {
          if (where.date?.gte && row.date < where.date.gte) continue;
          const dimensions = Object.fromEntries(by.map(field => [field, row[field]]));
          const name = JSON.stringify(dimensions);
          const group = groups.get(name) ?? { ...dimensions, _sum: { amount: new Prisma.Decimal(0) }, _count: { _all: 0 } };
          group._sum.amount = group._sum.amount.plus(row.amount); group._count._all++; groups.set(name, group);
        }
        return [...groups.values()];
      },
    };
  }
  tx.$executeRaw = async () => 0;
  tx.$queryRaw = async (statement, ...parameters) => {
    if (statement.join?.('').includes('SUM(amount) AS adjustment')) return [];
    if (statement.join?.('').includes('GROUP BY cashbox')) {
      return ['MAIN', 'BOARDING'].map(cashbox => {
        const payments = state.payments.filter(row => row.status === 'PAID' && !row.archivedAt && (row.boardingContractId ? 'BOARDING' : 'MAIN') === cashbox);
        const expenses = state.expenses.filter(row => !row.archivedAt && !row.cancelledAt && (row.cashboxType ?? 'MAIN') === cashbox);
        const balance = payments.reduce((sum, row) => sum.plus(row.netAmount ?? row.amount), new Prisma.Decimal(0))
          .minus(expenses.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0)));
        return { cashbox, balance, count: BigInt(payments.length + expenses.length) };
      });
    }
    if (Array.isArray(statement) && statement.join('').includes('at <=')) {
      const [, box, , channel] = parameters;
      const { paymentChannel } = require('../dist/payments/payment-channels');
      const matchesChannel = method => paymentChannel(method) === channel;
      const paid = state.payments.filter(row => row.status === 'PAID' && !row.archivedAt
        && (row.boardingContractId ? 'BOARDING' : 'MAIN') === box && matchesChannel(row.method));
      const expenses = state.expenses.filter(row => !row.archivedAt && !row.cancelledAt
        && (row.cashboxType ?? 'MAIN') === box && matchesChannel(row.paymentMethod));
      return [{ balance: paid.reduce((sum, row) => sum.plus(row.netAmount ?? row.amount), new Prisma.Decimal(0))
        .minus(expenses.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0))) }];
    }
    if (!statement.sql) return [];
    if (statement.sql.includes('GROUP BY method')) return (await tx.payment.groupBy({ by: ['method'], where: { archivedAt: null, status: 'PAID' } }))
      .map(row => ({ method: row.method, amount: row._sum.amount, count: row._count._all }));
    if (statement.sql.includes('ORDER BY at')) return state.payments.filter(row => !row.archivedAt && row.status === 'PAID').map(row => ({ id: row.id }));
    return [];
  };
  tx.membership = { findMany: async () => [] };
  tx.user = { findUniqueOrThrow: async () => ({ ...user, staffProfile: { fullName: 'Владелец клуба' } }) };
  tx.cashAuditLog = {
    findFirst: async ({ where }) => state.audits.find(row => row.action === where.action),
    findUnique: async ({ where }) => state.audits.find(row => row.requestId === where.requestId),
    create: async ({ data }) => { if (failAudit) throw new Error('audit unavailable'); state.audits.push(data); return data; },
  };
  const prisma = { $transaction: async (work, options) => {
    assert.ok(['Serializable', 'RepeatableRead'].includes(options.isolationLevel));
    const before = structuredClone(state);
    try { return await work(tx); } catch (error) { state = before; throw error; }
  } };
  return { service: new CashManagementService(prisma), finance: new FinanceService(prisma), state: () => state, tx };
}

function setDemoMode(t, value) {
  const previous = process.env.DEMO_MODE;
  process.env.DEMO_MODE = value;
  t.after(() => {
    if (previous === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previous;
  });
}

test('production cash reset is rejected before touching the ledger', t => {
  setDemoMode(t, 'false');
  const f = fixture();
  assert.throws(() => f.service.reset({ confirmation: 'RESET_CASH' }, user), e => e.status === 409);
});

test('reset archives receipts, expenses and shifts, zeros report, preserves ledger/payment/payroll links and audits actor', async t => {
  setDemoMode(t, 'true');
  const f = fixture(); const dto = { confirmation: 'RESET_CASH', requestId: randomUUID() };
  const result = await f.service.reset(dto, user);
  assert.deepEqual(result, { success: true, message: 'Касса и история операций успешно обнулены', currentBalance: 0 });
  const s = f.state();
  assert.ok(s.payments[0].archivedAt); assert.ok(s.expenses[0].archivedAt); assert.ok(s.shifts[0].archivedAt); assert.ok(s.shifts[0].closedAt);
  assert.equal(s.payments[0].status, 'PAID'); assert.equal(s.booking.isPaid, true);
  assert.equal(s.ledger.cashDeskPaymentId, s.payments[0].id); assert.equal(s.payroll.expenseId, s.expenses[0].id); assert.equal(s.payroll.isPaid, true);
  assert.equal(s.audits[0].actorId, user.id); assert.equal(s.audits[0].actorName, 'Владелец клуба');
  assert.deepEqual([s.audits[0].details.payments, s.audits[0].details.expenses, s.audits[0].details.shifts], [1, 1, 1]);
  const report = await f.finance.summary({ from: '2026-10-21', to: '2026-10-21', page: 1, pageSize: 20 });
  for (const key of ['balanceCash', 'balanceCard', 'balanceTotal', 'totalRevenue', 'totalExpenses']) assert.equal(report[key].toString(), '0');
  assert.deepEqual(report.operations, []);
  // A lost reset response must not reset receipts accepted after the original operation.
  s.payments.push({ id: 'new', archivedAt: null });
  await f.service.reset(dto, user); assert.equal(s.payments[1].archivedAt, null); assert.equal(s.audits.length, 1);
});

test('audit failure rolls back the entire reset and withdrawal', async t => {
  setDemoMode(t, 'true');
  for (const action of ['reset', 'withdraw']) {
    const f = fixture(true); const before = structuredClone(f.state());
    const dto = action === 'reset' ? { confirmation: 'RESET_CASH', requestId: randomUUID() } : { amount: 100, requestId: randomUUID() };
    await assert.rejects(() => f.service[action](dto, user), /audit unavailable/);
    assert.deepEqual(f.state(), before);
  }
});

test('withdrawal keeps kopecks, preserves history, prevents overdraft and duplicate/changed requests', async () => {
  const f = fixture(); const dto = { amount: 800.10, requestId: randomUUID() };
  await assert.rejects(() => f.service.withdraw({ ...dto, amount: 800.11 }, user), e => e.status === 400);
  const receipt = await f.service.withdraw(dto, user);
  assert.equal(receipt.isEncashment, true); assert.equal(receipt.createdById, user.id);
  assert.equal((await f.service.withdraw(dto, user)).id, receipt.id);
  assert.equal(f.state().expenses.length, 2); assert.equal(f.state().audits.length, 1);
  await assert.rejects(() => f.service.withdraw({ ...dto, amount: 1 }, user), e => e.status === 409);
  await assert.rejects(() => f.service.withdraw({ amount: 0.01, requestId: randomUUID() }, user), e => e.status === 400);
  const report = await f.finance.summary({ from: '2026-10-21', to: '2026-10-21', page: 1, pageSize: 20 });
  assert.equal(report.balanceCash.toString(), '0'); assert.equal(report.operations.length, 1);
  await assert.rejects(() => f.finance.cancel(receipt.id, user), e => e.status === 409);
});

test('withdrawal debits the selected cashbox and groups historical noncash under the owner card', async () => {
  const f = fixture();
  f.state().payments.push(
    { status: 'PAID', method: 'CARD_TERMINAL', amount: 100, boardingContractId: 'contract' },
    { status: 'PAID', method: 'TRANSFER', amount: 25.50, boardingContractId: 'contract' },
  );
  const dto = { amount: 125.50, requestId: randomUUID(), cashboxType: 'BOARDING', paymentMethod: 'TRANSFER' };
  const expense = await f.service.withdraw(dto, user);
  assert.equal(expense.cashboxType, 'BOARDING');
  assert.equal(expense.paymentMethod, 'CARD');
  assert.equal(f.state().audits.at(-1).details.balanceAfter, '0.00');
  await assert.rejects(() => f.service.withdraw({ ...dto, cashboxType: 'MAIN', requestId: randomUUID() }, user), e => e.status === 400);
  await assert.rejects(() => f.service.withdraw({ ...dto, paymentMethod: 'CASH' }, user), e => e.status === 409);
});

test('monthly transfer uses frozen balances, posts at Moscow month start and is atomic and idempotent', async () => {
  const f = fixture();
  const closing = { id: randomUUID(), ledgerSnapshot: { cashboxes: [
    { cashbox: 'MAIN', method: 'CASH', closing: '800.10' },
    { cashbox: 'MAIN', method: 'BANK', closing: '300.25' },
  ] } };
  f.tx.monthlyFinancialClosing = { findUnique: async () => closing, findFirst: async () => null };
  f.tx.financialPeriodClosing = { findMany: async () => [] };
  const dto = { year: 2020, month: 11, cashboxType: 'MAIN', changeToKeep: 100, cashAmount: 700.10, transferBank: true, bankAmount: 300.25, requestId: randomUUID() };
  const manager = { ...user, role: 'MANAGER' };
  const before = structuredClone(closing);
  await assert.rejects(() => f.service.transferMonthlyRevenue(dto, manager), e => e.status === 400);
  assert.equal(f.state().expenses.length, 1, 'failure on the bank leg rolls back the cash leg');
  assert.equal(f.state().audits.length, 0);
  f.state().payments.push({ status: 'PAID', method: 'TRANSFER', amount: 300.25 });
  const result = await f.service.transferMonthlyRevenue(dto, manager);
  assert.equal(result.date, '2020-11-30T21:00:00.000Z');
  assert.equal(result.closingId, closing.id);
  assert.deepEqual(result.entries.map(({ paymentMethod, amount }) => [paymentMethod, amount]), [['CASH', '700.10'], ['CARD', '300.25']]);
  assert.ok(f.state().expenses.slice(1).every(row => row.isEncashment && row.description.includes('2020-11') && row.createdById === manager.id));
  assert.deepEqual(closing, before);
  assert.deepEqual(await f.service.transferMonthlyRevenue(dto, manager), result);
  await assert.rejects(() => f.service.transferMonthlyRevenue({ ...dto, requestId: randomUUID() }, manager), e => e.status === 409);
  const plan = await f.service.monthlyTransferStatus(dto);
  assert.deepEqual(plan.channels.filter(row => row.cashboxType === 'MAIN').map(row => [row.remaining, row.transferred]), [['100.00', '700.10'], ['0.00', '300.25'], [null, null]]);
  f.tx.monthlyFinancialClosing.findFirst = async () => ({ year: 2020, month: 12 });
  const currentPlan = await f.service.monthlyTransferStatus(dto);
  assert.ok(Date.now() - currentPlan.date.getTime() < 5000);
  f.tx.monthlyFinancialClosing.findUnique = async () => null;
  await assert.rejects(() => f.service.monthlyTransferStatus(dto), e => e.status === 409);
});

test('monthly bank account transfer uses the frozen net independently of owner card and cash', async () => {
  const f = fixture();
  f.state().payments.push({ status: 'PAID', method: 'TERMINAL', amount: 2000, netAmount: 1964 });
  const closing = { id: randomUUID(), ledgerSnapshot: { cashboxes: [
    { cashbox: 'MAIN', method: 'CASH', closing: '800.10' },
    { cashbox: 'MAIN', method: 'CARD', closing: '300.25' },
    { cashbox: 'MAIN', method: 'BANK_ACCOUNT', closing: '1964.00' },
  ] } };
  f.tx.monthlyFinancialClosing = { findUnique: async () => closing, findFirst: async () => null };
  f.tx.financialPeriodClosing = { findMany: async () => [] };
  const dto = { year: 2020, month: 11, cashboxType: 'MAIN', transferBank: false, transferBankAccount: true,
    bankAccountAmount: 1964, requestId: randomUUID() };
  const transfer = await f.service.transferMonthlyRevenue(dto, user);
  assert.deepEqual(transfer.entries.map(row => [row.paymentMethod, row.amount]), [['BANK_ACCOUNT', '1964.00']]);
  const plan = await f.service.monthlyTransferStatus(dto);
  assert.deepEqual(plan.channels.filter(row => row.cashboxType === 'MAIN').map(row => row.remaining), ['800.10', '300.25', '0.00']);
});

test('OWNER can withdraw, reset and retain the audit actor', async t => {
  setDemoMode(t, 'true');
  const f = fixture();
  const owner = { ...user, role: 'OWNER' };
  const receipt = await f.service.withdraw({ amount: 100, requestId: randomUUID() }, owner);
  assert.equal(receipt.createdById, owner.id);
  assert.equal((await f.service.reset({ confirmation: 'RESET_CASH' }, owner)).success, true);
  assert.deepEqual(f.state().audits.map(row => row.actorId), [owner.id, owner.id]);
});

test('service denies roles without administrative rights and reset without exact confirmation', () => {
  const f = fixture();
  for (const role of Object.values(Role).filter(role => role !== 'ADMIN' && role !== 'OWNER')) {
    for (const action of ['reset', 'withdraw']) assert.throws(() => f.service[action]({}, { ...user, role }), e => e.status === 403);
  }
  assert.throws(() => f.service.reset({ confirmation: 'reset_cash' }, user), e => e.status === 400);
});

test('HTTP: exact reset confirmation, UUID/money validation, session actor and administrative mutations', async () => {
  let role = 'MANAGER', authenticated = true, calls = 0, writable = true;
  const module = await Test.createTestingModule({ controllers: [CashController], providers: [RolesGuard, { provide: CashManagementService, useValue: {
    reset: (dto, actor) => { calls++; assert.equal(actor.id, user.id); return { success: true }; }, withdraw: () => { calls++; return {}; },
    transfer: (dto, actor) => { assert.equal(actor.id, user.id); return dto; }, distribute: (dto, actor) => { assert.equal(actor.id, user.id); return dto; },
  } }] }).overrideGuard(ModuleAccessGuard).useValue({ canActivate: () => writable })
    .overrideGuard(JwtAuthGuard).useValue({ canActivate: context => { context.switchToHttp().getRequest().user = { ...user, role }; return authenticated; } }).compile();
  const app = module.createNestApplication(); app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })); await app.init();
  try {
    for (role of Object.values(Role).filter(role => role !== 'ADMIN' && role !== 'OWNER')) {
      await request(app.getHttpServer()).post('/api/cash/reset').send({ confirmation: 'RESET_CASH' }).expect(403);
      await request(app.getHttpServer()).post('/api/cash/withdraw').send({ amount: 1, requestId: randomUUID() }).expect(403);
    }
    assert.equal(calls, 0); role = 'ADMIN';
    for (const body of [{}, { confirmation: 'СБРОСИТЬ' }, { confirmation: 'RESET_CASH', actorId: randomUUID() }, { confirmation: 'RESET_CASH', requestId: 'bad' }]) await request(app.getHttpServer()).post('/api/cash/reset').send(body).expect(400);
    for (const amount of [0, -1, 1.001, '100']) await request(app.getHttpServer()).post('/api/cash/withdraw').send({ amount, requestId: randomUUID() }).expect(400);
    for (role of ['ADMIN', 'OWNER']) {
      await request(app.getHttpServer()).post('/api/cash/reset').send({ confirmation: 'RESET_CASH' }).expect(201);
      await request(app.getHttpServer()).post('/api/cash/withdraw').send({ amount: 1, requestId: randomUUID() }).expect(201);
    }
    const transfer = { from: 'MAIN', to: 'BOARDING', amount: 10.01, comment: 'Перевод', requestId: randomUUID() };
    const distribution = { main: 100, boarding: 50, comment: 'Сверка', requestId: randomUUID() };
    role = 'TRAINER';
    await request(app.getHttpServer()).post('/api/cash/transfer').send(transfer).expect(403);
    role = 'MANAGER';
    await request(app.getHttpServer()).post('/api/cash/transfer').send(transfer).expect(201);
    await request(app.getHttpServer()).post('/api/cash/initial-distribution').send(distribution).expect(403);
    role = 'OWNER';
    await request(app.getHttpServer()).post('/api/cash/initial-distribution').send(distribution).expect(201);
    for (const change of [{ amount: -1 }, { amount: 0.001 }, { from: 'OTHER' }, { comment: '  ' }, { requestId: 'invalid' }])
      await request(app.getHttpServer()).post('/api/cash/transfer').send({ ...transfer, ...change }).expect(400);
    writable = false;
    await request(app.getHttpServer()).post('/api/cash/transfer').send(transfer).expect(403);
    await request(app.getHttpServer()).post('/api/cash/initial-distribution').send(distribution).expect(403);
    writable = true;
    authenticated = false; await request(app.getHttpServer()).post('/api/cash/reset').send({ confirmation: 'RESET_CASH' }).expect(403);
    assert.equal(calls, 4);
  } finally { await app.close(); }
});
