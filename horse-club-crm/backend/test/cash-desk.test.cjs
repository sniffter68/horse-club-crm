const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { Prisma } = require('@prisma/client');
const { calculateCashChange, aggregatePaymentMethods } = require('../dist/payments/cash-desk.math');
const { CashDeskService } = require('../dist/payments/cash-desk.service');
const { PaymentsService } = require('../dist/payments/payments.service');

test('cash calculator uses exact kopecks, accepts exact payment and optional tender', () => {
  assert.equal(calculateCashChange(1000.10, 2000).toString(), '999.9');
  assert.equal(calculateCashChange('0.1', '0.3').toString(), '0.2');
  assert.equal(calculateCashChange(1200, 1200).toString(), '0');
  assert.equal(calculateCashChange(1200), null);
});
test('cash calculator rejects insufficient, negative, nonfinite and fractional kopecks', () => {
  for (const [amount, cash] of [[1000, 999.99], [0, 100], [-1, 100], [NaN, 100], [1, Infinity], [1.001, 2], [1, 2.001]]) {
    assert.throws(() => calculateCashChange(amount, cash), error => error.status === 400);
  }
});
test('summary counts cash as receipt amount, aggregates all noncash and exact totals', () => {
  const groups = [['CASH', '1200.10', 2], ['CARD_TERMINAL', '3000', 1], ['SBP', '900.20', 1], ['TRANSFER', '200', 1], ['CARD', '100', 1]]
    .map(([method, amount, count]) => ({ method, _sum: { amount: new Prisma.Decimal(amount) }, _count: { _all: count } }));
  const sum = aggregatePaymentMethods(groups);
  assert.equal(sum.totalCash.toString(), '1200.1');
  assert.equal(sum.totalCard.toString(), '4200.2');
  assert.equal(sum.totalRevenue.toString(), '5400.3');
  assert.equal(sum.operationsCount, 6);
  assert.equal(aggregatePaymentMethods([]).totalRevenue.toString(), '0');
});
function fixture({ booking, membership, previous = null, pending = null, failLedger = false } = {}) {
  const calls = [], periodChecks = [];
  const tx = {
    clubPaymentSettings: { findUnique: async () => ({ enableCash: true, enableCardTransfer: true, enableTerminal: true, enableBankAccount: true, terminalAcquiringPercent: 0 }) },
    cashAuditLog: { create: async args => calls.push(['audit', args]) },
    $queryRaw: async (sql, at) => { if (sql.join('').includes('assert_financial_period_open')) periodChecks.push(at); return []; },
    client: { findUnique: async () => ({ id: 'c1' }) },
    cashShift: { findFirst: async () => ({ id: 'shift1' }) },
    booking: { findUnique: async () => booking, update: async args => calls.push(['booking', args]) },
    membership: { findUnique: async () => membership, update: async args => calls.push(['membership', args]) },
    payment: {
      findUnique: async () => previous, count: async () => 0, findFirst: async () => pending,
      create: async args => { calls.push(['payment', args]); return { id: 'p1', ...args.data }; },
      update: async args => { calls.push(['settle', args]); return { id: args.where.id, ...args.data }; },
      updateMany: async args => calls.push(['cancel', args]),
    },
    ledgerTransaction: { create: async args => { if (failLedger) throw new Error('ledger failed'); calls.push(['ledger', args]); } },
  };
  const prisma = { $transaction: async (fn, options) => { assert.equal(options.isolationLevel, 'Serializable'); return fn(tx); } };
  return { service: new CashDeskService(prisma), calls, periodChecks };
}
const dto = { clientId: 'c1', amount: 1200.1, method: 'CASH', cashGiven: 2000, requestId: 'request1' };
test('cash payment links receipt, cashier, shift and purchase in one transaction', async () => {
  const { service, calls } = fixture(); const result = await service.pay(dto, 'u1');
  assert.equal(result.cashChange.toString(), '799.9'); assert.equal(result.cashierId, 'u1'); assert.equal(result.shiftId, 'shift1');
  assert.equal(calls.find(([name]) => name === 'audit')[1].data.action, 'PAYMENT_RECEIVED');
  const ledger = calls.find(([name]) => name === 'ledger')[1].data;
  assert.equal(ledger.cashDeskPaymentId, 'p1'); assert.equal(ledger.transactionType, 'purchase'); assert.equal(ledger.amount.toString(), '1200.1');
});
test('payment settles existing pending charge and marks booking paid', async () => {
  const { service, calls } = fixture({ booking: { id: 'b1', clientId: 'c1', isPaid: false, status: 'scheduled', transactions: [] }, pending: { id: 'pending1' } });
  const result = await service.pay({ ...dto, bookingId: 'b1' }, 'u1');
  assert.equal(result.id, 'pending1'); assert.equal(calls.some(([name]) => name === 'payment'), false);
  assert.equal(calls.find(([name]) => name === 'booking')[1].data.isPaid, true);
});

test('checkout uses the December receipt date for a scheduled charge created in closed November', async t => {
  const now = new Date('2026-12-01T12:15:00+03:00');
  t.mock.timers.enable({ apis: ['Date'], now });
  const booking = { id: 'b1', clientId: 'c1', isPaid: false, status: 'scheduled', transactions: [], startTime: new Date('2026-12-01T11:30:00+03:00') };
  const pending = { id: 'pending', createdAt: new Date('2026-11-19T14:00:00+03:00') };
  const { service, periodChecks, calls } = fixture({ booking, pending });
  const receipt = await service.pay({ ...dto, bookingId: booking.id }, 'u1');
  assert.deepEqual(periodChecks, [now]);
  assert.deepEqual(receipt.paidAt, now);
  assert.equal(calls.find(([kind]) => kind === 'settle')[1].data.createdAt, undefined);
});

test('lesson balance can be collected after prepayment without overwriting the pending charge', async () => {
  const booking = { id: 'b1', clientId: 'c1', lessonId: 'lesson1', membershipId: null, isPaid: false, status: 'completed',
    costAmount: new Prisma.Decimal(1500), prepaymentAmount: new Prisma.Decimal(500), finalPaymentAmount: new Prisma.Decimal(0),
    payments: [{ amount: new Prisma.Decimal(500) }], transactions: [] };
  let lessonData;
  const receipts = [];
  const tx = {
    clubPaymentSettings: { findUnique: async () => ({ enableCash: true, enableCardTransfer: true, enableTerminal: true, enableBankAccount: true, terminalAcquiringPercent: 0 }) },
    cashAuditLog: { create: async () => {} },
    $queryRaw: async () => [], client: { findUnique: async () => ({ id: 'c1' }) }, cashShift: { findFirst: async () => null },
    booking: { findUnique: async () => booking, update: async ({ data }) => Object.assign(booking, data), findMany: async () => [booking] },
    lesson: { update: async ({ data }) => { lessonData = data; } },
    payment: { findUnique: async () => null, findFirst: async () => ({ id: 'pending' }),
      create: async ({ data }) => { receipts.push(data); booking.payments.push({ amount: data.amount }); return { id: 'receipt', ...data }; },
      update: async () => { throw new Error('Must not overwrite pending or prepaid receipt'); }, updateMany: async () => {} },
    ledgerTransaction: { create: async () => {} },
  };
  const service = new CashDeskService({ $transaction: async work => work(tx) });
  await assert.rejects(service.pay({ clientId: 'c1', bookingId: 'b1', amount: 1001, method: 'CARD' }, 'u1'), /остаток/);
  assert.equal(receipts.length, 0);
  await service.pay({ clientId: 'c1', bookingId: 'b1', amount: 1000, method: 'CARD' }, 'u1');
  assert.equal(receipts.length, 1); assert.equal(booking.isPaid, true);
  assert.equal(lessonData.paymentStatus, 'PAID'); assert.equal(lessonData.finalPaymentAmount.toString(), '1000');
});
test('rejects paid bookings, wrong client and unsupported cash tender', async () => {
  for (const booking of [{ id: 'b1', clientId: 'other', status: 'scheduled' }, { id: 'b1', clientId: 'c1', isPaid: true, status: 'scheduled' }]) {
    const { service, calls } = fixture({ booking });
    await assert.rejects(() => service.pay({ ...dto, bookingId: 'b1' }, 'u1'), e => [400,409].includes(e.status));
    assert.equal(calls.length, 0);
  }
  await assert.rejects(() => fixture().service.pay({ ...dto, method: 'SBP' }, 'u1'), e => e.status === 400);
});
test('fixed lessons are not credited twice; deposits credit exact payment', async () => {
  for (const type of ['fixed_lessons', 'deposit']) {
    const { service, calls } = fixture({ membership: { id: 'm1', clientId: 'c1', status: 'active', type, validTo: new Date('2099-01-01') } });
    await service.pay({ ...dto, membershipId: 'm1' }, 'u1');
    const data = calls.find(([name]) => name === 'membership')[1].data;
    assert.equal(data.status, 'active');
    assert.equal(data.remainingUnits?.increment, type === 'deposit' ? dto.amount : undefined);
    assert.equal(data.remainedLessons, undefined);
  }
});
test('idempotent retry returns original payment; changed retry conflicts', async () => {
  const previous = { id: 'p1', cashierId: 'u1', clientId: 'c1', amount: new Prisma.Decimal(dto.amount), method: 'CASH', bookingId: null, membershipId: null, serviceId: null, serviceType: null, notes: null, cashGiven: new Prisma.Decimal(2000) };
  const { service, calls } = fixture({ previous });
  assert.equal((await service.pay(dto, 'u1')).id, 'p1'); assert.equal(calls.length, 0);
  await assert.rejects(() => service.pay({ ...dto, amount: 1 }, 'u1'), e => e.status === 409);
});
test('ledger failure rejects entire transactional operation', async () => {
  await assert.rejects(() => fixture({ failLedger: true }).service.pay(dto, 'u1'), /ledger failed/);
});
test('summary applies paid/date/cashier filters and paginates operations without limiting totals', async () => {
  const statements = [];
  const service = new CashDeskService({ $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, 'RepeatableRead');
    return fn({ $queryRaw: async statement => {
      statements.push(statement);
      return statement.sql.includes('GROUP BY method') ? [{ method: 'CASH', amount: new Prisma.Decimal(2500), count: 25 }] : [];
    } });
  } });
  const result = await service.summary({ from: '2026-10-08T21:00:00Z', to: '2026-10-09T21:00:00Z', cashierId: 'u1', page: 2, pageSize: 20 });
  assert.equal(result.operationsCount, 25); assert.equal(result.totalCash.toString(), '2500');
  for (const statement of statements) {
    assert.match(statement.sql, /p.status = 'PAID' AND p\."archivedAt" IS NULL/);
    assert.ok(statement.values.includes('u1'));
  }
  assert.match(statements[1].sql, /ORDER BY at DESC, id DESC LIMIT \? OFFSET \?/);
  assert.deepEqual(statements[1].values.slice(-2), [20, 20]);
  await assert.rejects(() => service.summary({ from: '2026-10-10', to: '2026-10-09' }), e => e.status === 400);
});
test('cash receipts cannot be edited or removed through legacy CRUD', async () => {
  const service = new PaymentsService({ $transaction: async fn => fn({ $queryRaw: async () => [], payment: { findUnique: async () => ({ cashierId: 'u1' }) } }) });
  await assert.rejects(() => service.update('p1', {}), e => e.status === 409);
  await assert.rejects(() => service.remove('p1'), e => e.status === 409);
});
test('legacy unspecified receipts remain in revenue without being classified as noncash', () => {
  const sum = aggregatePaymentMethods([{ method: 'UNSPECIFIED', _sum: { amount: new Prisma.Decimal(1500) }, _count: { _all: 1 } }]);
  assert.equal(sum.totalUnspecified.toString(), '1500');
  assert.equal(sum.totalRevenue.toString(), '1500');
  assert.equal(sum.totalCash.toString(), '0'); assert.equal(sum.totalCard.toString(), '0');
});

for (const method of ['CASH', 'TERMINAL', 'BANK_ACCOUNT']) test(`unpaid zero-cost completed lesson settles at revised price via ${method}`, async () => {
  const booking = { id: 'b1', clientId: 'c1', lessonId: 'l1', membershipId: null, isPaid: false, status: 'completed',
    costAmount: new Prisma.Decimal(0), prepaymentAmount: new Prisma.Decimal(0), finalPaymentAmount: new Prisma.Decimal(0), payments: [], transactions: [] };
  const calls = []; let receipt; let audit; let lessonData;
  const tx = {
    clubPaymentSettings: { findUnique: async () => ({ enableCash: true, enableCardTransfer: true, enableTerminal: true, enableBankAccount: true, terminalAcquiringPercent: 0 }) },
    $queryRaw: async () => [], client: { findUnique: async () => ({ id: 'c1' }) },
    user: { findUniqueOrThrow: async () => ({ role: 'ADMIN', email: 'admin' }) },
    cashAuditLog: { create: async ({ data }) => { audit = data; }, findUnique: async () => audit },
    cashShift: { findFirst: async () => null },
    booking: { findUnique: async () => booking, findMany: async () => [booking], update: async ({ data }) => { calls.push(data); Object.assign(booking, data); } },
    lesson: { findUnique: async () => ({ status: 'COMPLETED', _count: { bookings: 1 } }), update: async ({ data }) => { lessonData = data; } },
    payment: { findUnique: async () => receipt, findFirst: async () => ({ id: 'pending' }),
      create: async ({ data }) => { receipt = { id: 'receipt', ...data }; booking.payments.push(receipt); return receipt; },
      updateMany: async args => { calls.push(args); } },
    ledgerTransaction: { create: async args => { calls.push(args); } },
  };
  const service = new CashDeskService({ $transaction: async (work, options) => { assert.equal(options.isolationLevel, 'Serializable'); return work(tx); } });
  const request = { clientId: 'c1', bookingId: 'b1', requestId: 'r1', amount: 1750.5, lessonCost: 1750.5, method };
  const result = await service.pay(request, 'u1');
  assert.equal(result.amount.toString(), '1750.5'); assert.equal(booking.costAmount.toString(), '1750.5');
  assert.equal(booking.isPaid, true); assert.equal(lessonData.paymentStatus, 'PAID'); assert.equal(lessonData.cost.toString(), '1750.5');
  assert.equal(audit.details.previousCost, '0'); assert.equal(audit.actorId, 'u1');
  assert.ok(calls.some(call => call.data?.status === 'CANCELLED'));
  const count = calls.length;
  assert.equal((await service.pay(request, 'u1')).id, 'receipt'); assert.equal(calls.length, count);
  await assert.rejects(service.pay({ ...request, lessonCost: 1800 }, 'u1'), error => error.status === 409);
});

test('price changes require a lesson and complete payment', async () => {
  await assert.rejects(fixture().service.pay({ ...dto, lessonCost: 1000 }, 'u1'), error => error.status === 400);
  await assert.rejects(fixture({ booking: { id: 'b1', clientId: 'c1', transactions: [] } }).service.pay({ ...dto, bookingId: 'b1', lessonCost: 1000 }, 'u1'), error => error.status === 400);
});

test('one-off price changes reject read-only schedule access, prepayments and partial collection', async () => {
  for (const scenario of ['read-only', 'prepaid', 'partial', 'cancelled', 'group']) {
    let writes = 0;
    const tx = {
    clubPaymentSettings: { findUnique: async () => ({ enableCash: true, enableCardTransfer: true, enableTerminal: true, enableBankAccount: true, terminalAcquiringPercent: 0 }) },
      $queryRaw: async () => [], payment: { findUnique: async () => null }, client: { findUnique: async () => ({ id: 'c1' }) },
      booking: { findUnique: async () => ({ id: 'b1', clientId: 'c1', lessonId: 'l1', membershipId: null,
        costAmount: new Prisma.Decimal(1500), prepaymentAmount: new Prisma.Decimal(scenario === 'prepaid' ? 100 : 0),
        finalPaymentAmount: new Prisma.Decimal(0), payments: [], transactions: [], status: 'completed' }), update: async () => { writes++; } },
      user: { findUniqueOrThrow: async () => ({ role: scenario === 'read-only' ? 'MANAGER' : 'ADMIN', email: 'admin' }) },
      roleModulePermission: { findUnique: async () => ({ accessLevel: 'READ_ONLY' }) },
      lesson: { findUnique: async () => ({ status: scenario === 'cancelled' ? 'CANCELLED' : 'COMPLETED', _count: { bookings: scenario === 'group' ? 2 : 1 } }) },
      cashAuditLog: { create: async () => { writes++; } },
    };
    const service = new CashDeskService({ $transaction: async work => work(tx) });
    await assert.rejects(service.pay({ clientId: 'c1', bookingId: 'b1', lessonCost: 1500, amount: scenario === 'partial' ? 1000 : 1500, method: 'BANK_ACCOUNT' }, 'u1'),
      error => [400, 403, 409].includes(error.status));
    assert.equal(writes, 0, scenario);
  }
});
