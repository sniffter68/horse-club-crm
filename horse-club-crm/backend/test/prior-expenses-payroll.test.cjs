require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { FinanceService } = require('../dist/payments/finance.service');
const { CashboxService } = require('../dist/cashbox/cashbox.service');
const { StaffService } = require('../dist/staff/staff.service');
const { TrainerPayoutService } = require('../dist/staff/trainer-payout.service');

const money = amount => new Prisma.Decimal(amount);
const owner = { id: 'owner', email: 'owner@test', role: 'OWNER' };

test('late cash expense lowers the real balance without reducing monthly net turnover or increasing the count', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-01T12:15:00+03:00') });
  const posted = money(108000), income = money(150000);
  const tx = {
    cashAuditLog: { findFirst: async () => null },
    $queryRaw: async (sql, movements) => {
      if (sql.join?.('').includes('SUM(amount) AS adjustment')) return [];
      if (!movements) return [];
      assert.match(movements.sql, /-e\.amount, e\."isEncashment", false, e\."isPriorPeriodExpense"/);
      if (!sql.join('').includes('GROUP BY cashbox, method')) return [{ cashbox: 'MAIN', balance: income.minus(posted), count: 2n }];
      assert.match(sql.join(''), /SUM\(amount\).*NOT prior_period AND NOT internal\) AS net/);
      assert.match(sql.join(''), /COUNT\(\*\).*NOT prior_period AND NOT internal\) AS count/);
      return [{ cashbox: 'MAIN', method: 'CASH', net: income, count: 1n, priorExpenses: posted,
        income, expense: posted, closing: income.minus(posted) }];
    },
    payment: { groupBy: async () => [{ method: 'CASH', _sum: { amount: income }, _count: { _all: 1 } }], findMany: async () => [] },
    expense: { groupBy: async ({ where }) => where.isPriorPeriodExpense === false ? [] : [{ paymentMethod: 'CASH', _sum: { amount: posted } }] },
  };
  const db = { $transaction: work => work(tx) };
  const header = await new CashboxService(db).summary();
  assert.equal(header.balanceCash, '42000.00');
  assert.deepEqual(header.monthlyActivity.main, { net: '150000.00', operationsCount: 1,
    opening: '0.00', income: '150000.00', expense: '108000.00', closing: '42000.00' });
  assert.equal(header.monthlyActivity.cash.priorExpenses, '108000.00');
  const summary = await new FinanceService(db).summary({ from: '2026-12-01', to: '2026-12-31', dateBasis: 'payment', page: 1, pageSize: 20 });
  assert.equal(summary.totalExpenses.toFixed(2), '0.00');
  assert.equal(summary.priorPeriodExpenses.toFixed(2), '108000.00');
});

for (const linkExpense of [true, false]) test('reconciles multiple trainer statements ' + (linkExpense ? 'against one payment' : 'by confirmation'), async () => {
  const expense = { id: 'expense', amount: money(125300), date: new Date('2026-12-01T09:00:00Z') };
  let rows = [100000, 25300].map((amount, index) => ({ id: 'statement-' + index, month: '2026-11', type: 'FINAL_SALARY',
    periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'), status: 'DRAFT', trainerId: 'trainer-' + index, totalAmount: money(amount), advanceDeducted: money(0) }));
  const audit = [];
  const tx = {
    $queryRaw: async sql => sql.join('').includes('AS closed') ? [{ closed: true }] : [],
    expense: {
      findFirst: async ({ where }) => { assert.equal(where.id, expense.id); assert.deepEqual(where.trainerPayouts, { none: {} }); return expense; },
      create: async () => assert.fail('Reconciliation must never create an expense'),
    },
    trainerPayout: {
      findMany: async () => rows,
      update: async ({ where, data }) => {
        rows = rows.map(row => row.id === where.id ? { ...row, ...data } : row);
        return rows.find(row => row.id === where.id);
      },
    },
    cashAuditLog: { create: async ({ data }) => audit.push(data) },
  };
  const service = new TrainerPayoutService({ $transaction: (work, options) => {
    assert.equal(options.isolationLevel, 'Serializable');
    return work(tx);
  } });
  const dto = { statementIds: rows.map(row => row.id), ...(linkExpense ? { expenseId: expense.id } : {}) };
  const settled = await service.reconcile(dto, owner);
  assert.ok(settled.every(row => row.isPaid && row.status === 'PAID' && row.expenseId === (linkExpense ? expense.id : null)));
  if (linkExpense) assert.ok(settled.every(row => row.paidAt === expense.date));
  assert.deepEqual(await service.reconcile(dto, owner), settled);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].details.amount, '125300.00');
});

test('ADMIN can access payroll payouts while reconciliation remains OWNER-only', async () => {
  const actor = { id: 'admin', email: 'admin@test', role: 'ADMIN' };
  const db = { $transaction: () => assert.fail('payout authorization is checked before starting a transaction') };
  const staff = new StaffService(db);
  const finance = new FinanceService(db);
  const statements = new TrainerPayoutService(db);
  assert.throws(() => finance.create({ category: 'SALARY' }, actor.id, actor.role), { status: 403 });
  assert.throws(() => statements.reconcile({ statementIds: ['id'] }, actor), { status: 403 });
  await assert.rejects(statements.transition('id', true, actor), /payout authorization is checked before starting a transaction/);
  assert.throws(() => staff.payout({}, { ...actor, role: 'MANAGER' }), { status: 403 });
});
