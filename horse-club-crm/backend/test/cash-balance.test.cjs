require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { FinanceService } = require('../dist/payments/finance.service');
const { DashboardService } = require('../dist/dashboard/dashboard.service');
const { CashboxService } = require('../dist/cashbox/cashbox.service');

test('dashboard and cash desk share current club balances regardless of period, cashier or shift', async () => {
  const queries = [];
  const tx = { cashAuditLog: { findFirst: async () => null }, $queryRaw: async () => [],
    payment: {
      groupBy: async ({ where }) => {
        queries.push(['payment', where]);
        assert.equal(where.archivedAt, null);
        assert.equal(where.status, 'PAID');
        if (where.OR[0].paidAt.gte) return [];
        assert.equal(where.cashierId, undefined);
        assert.equal(where.shiftId, undefined);
        assert.ok(where.OR[0].paidAt.lt instanceof Date);
        assert.deepEqual(where.OR[1], { paidAt: null, createdAt: where.OR[0].paidAt });
        return [['CASH', '55000.10'], ['CARD', '16000'], ['SBP', '850.20']].map(([method, amount]) =>
          ({ method, _sum: { amount: new Prisma.Decimal(amount) }, _count: { _all: 1 } }));
      },
      findMany: async () => [],
    },
    expense: { groupBy: async ({ where }) => {
      queries.push(['expense', where]);
      assert.equal(where.archivedAt, null);
      assert.equal(where.cancelledAt, null);
      if (where.date.gte) return [];
      assert.equal(where.createdById, undefined);
      assert.equal(where.shiftId, undefined);
      return [['CASH', '2500.10'], ['CARD', '500.20']].map(([paymentMethod, amount]) =>
        ({ paymentMethod, _sum: { amount: new Prisma.Decimal(amount) } }));
    } },
  };
  const prisma = { $transaction: async (work, options) => {
    assert.equal(options.isolationLevel, 'RepeatableRead');
    return work(tx);
  } };
  const dashboard = new DashboardService(prisma, {});
  const finance = new FinanceService(prisma);
  const now = new Date();
  const summary = await dashboard.cashboxSummary(new Date('2020-01-01'), new Date('2020-01-02'), now);
  assert.deepEqual(summary, { cash: '52500.00', card: '16350.00', bankAccount: '0.00', revenueToday: '0.00', expensesToday: '0.00' });
  const header = await new CashboxService(prisma).summary();
  assert.equal(header.balanceCash, summary.cash);
  assert.equal(header.balanceCard, summary.card);
  for (const query of [
    { from: '2020-01-01', to: '2020-01-01' },
    { from: '2021-01-01', to: '2021-02-01', shiftId: 'shift', cashierId: 'cashier' },
    { from: '2021-01-01', to: '2021-02-01', dateBasis: 'payment' },
  ]) {
    const result = await finance.summary({ ...query, page: 1, pageSize: 20 });
    assert.equal(result.balanceCash.toFixed(2), summary.cash);
    assert.equal(result.balanceCard.toFixed(2), summary.card);
    assert.equal(result.totalRevenue.toString(), '0');
    assert.equal(result.totalExpenses.toString(), '0');
    assert.equal(result.operationsCount, 0);
  }
  const currentFilters = queries.filter(([model, where]) => model === 'payment' && !where.OR[0].paidAt.gte);
  assert.equal(currentFilters.length, 5);
  assert.equal(currentFilters[0][1].OR[0].paidAt.lt, now);
  for (const [, where] of currentFilters.slice(1)) assert.ok(where.OR[0].paidAt.lt >= now);
});

test('December owner transfer reduces the real boarding cash balance but leaves turnover and operation count at zero', async t => {
  const now = new Date('2026-12-01T12:15:00+03:00');
  t.mock.timers.enable({ apis: ['Date'], now });
  const retained = new Prisma.Decimal(32500), transfer = new Prisma.Decimal(112000);
  const tx = {
    $queryRaw: async (sql, movements, ...dates) => {
      if (sql.join('').includes('SUM(amount) AS adjustment')) return [];
      const query = sql.join('');
      assert.match(movements.sql, /e\."isEncashment"/);
      if (query.includes('GROUP BY cashbox, method')) {
        const monthStart = new Date('2026-11-30T21:00:00Z');
        assert.equal(dates[0].getTime(), monthStart.getTime());
        assert.match(query, /SUM\(amount\) FILTER \(WHERE at >=\s+AND NOT encashment AND NOT prior_period AND NOT internal\) AS net/);
        assert.match(query, /COUNT\(\*\) FILTER \(WHERE at >=\s+AND NOT encashment AND NOT prior_period AND NOT internal\) AS count/);
        return [{ cashbox: 'BOARDING', method: 'CASH', net: null, count: 0n, opening: retained.plus(transfer),
          transfers: transfer, expense: transfer, closing: retained }];
      }
      return [{ cashbox: 'BOARDING', balance: retained, count: 2n }];
    },
    payment: { groupBy: async () => [{ method: 'CASH', _sum: { amount: retained.plus(transfer) }, _count: { _all: 1 } }] },
    expense: { groupBy: async () => [{ paymentMethod: 'CASH', _sum: { amount: transfer } }] },
  };
  const result = await new CashboxService({ $transaction: work => work(tx) }).summary();
  assert.deepEqual(result.monthlyActivity.boarding, { net: '0.00', operationsCount: 0,
    opening: '144500.00', income: '0.00', expense: '112000.00', closing: '32500.00' });
  assert.equal(result.monthlyActivity.cash.opening, '144500.00');
  assert.equal(result.monthlyActivity.cash.transfers, '112000.00');
  assert.equal(result.balanceCash, '32500.00');
  assert.equal(result.boardingBalance, 32500);
});
