const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
require('reflect-metadata');
const { PaymentsService } = require('../dist/payments/payments.service');
const { FinanceService } = require('../dist/payments/finance.service');
const { CashDeskService } = require('../dist/payments/cash-desk.service');
const { refundService } = require('../dist/payments/service-refund');
const { CashManagementService } = require('../dist/payments/cash-management.service');
const { cashboxClosingChannels } = require('../dist/payments/monthly-ledger-snapshot');
const { cashboxBalances, physicalCashBalances } = require('../dist/payments/cashbox-balances');
const { StallsService } = require('../dist/stalls/stalls.service');

test('PostgreSQL boarding channels, unavailable horse, concurrent expense, correction audit and closed periods',
  { skip: process.env.RUN_BOARDING_CASH_TESTS !== '1', timeout: 60000 }, async () => {
    const url = new URL(process.env.DATABASE_URL);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.match(url.searchParams.get('schema'), /^boarding_cash_check_\d+$/);
    const p = new PrismaClient();
    try {
      const actor = await p.user.create({ data: { email: `${randomUUID()}@boarding.test`, passwordHash: 'test', role: 'ADMIN' } });
      const client = await p.client.create({ data: { name: 'Олеся Попова' } });
      const horse = await p.horse.create({ data: { name: 'Шанель', ownerType: 'private', ownerId: client.id, status: 'rest', isUnavailable: true } });
      const stall = await p.stall.create({ data: { number: '9', name: 'Денник 9' } });
      const contract = await p.boardingContract.create({ data: { horseId: horse.id, stallId: stall.id, clientId: client.id, status: 'ACTIVE', startsAt: new Date('2026-01-01'), monthlyRate: 1000 } });
      assert.equal((await new StallsService(p).map()).find(row => row.id === stall.id).horse.name, 'Шанель');
      const payments = new PaymentsService(p), finance = new FinanceService(p), desk = new CashDeskService(p);
      const shift = await desk.openShift({ startingCash: 0, startingBoardingCash: 0 }, actor.id);
      assert.ok((await payments.boardingOptions()).some(row => row.id === contract.id));
      const cash = await payments.create({ boardingContractId: contract.id, amount: 1000, method: 'CASH', status: 'PAID', requestId: randomUUID() }, actor);
      await payments.create({ boardingContractId: contract.id, amount: 2000, method: 'CARD', status: 'PAID', requestId: randomUUID() }, actor);
      await finance.create({ cashboxType: 'BOARDING', amount: 200, paymentMethod: 'CARD', category: 'FEED', description: 'Корма', requestId: randomUUID() }, actor.id);
      const expenses = await Promise.allSettled([1, 2].map(() => finance.create({ cashboxType: 'BOARDING', amount: 800, paymentMethod: 'CASH', category: 'BEDDING', description: 'Опилки', requestId: randomUUID() }, actor.id)));
      assert.equal(expenses.filter(row => row.status === 'fulfilled').length, 1);
      let balances = await payments.boardingCash();
      assert.equal(String(balances.cash), '200'); assert.equal(String(balances.card), '1800');
      const boxes = await p.$transaction(tx => cashboxBalances(tx, new Date(Date.now() + 1000)));
      assert.equal(boxes.mainBalance, '0.00'); assert.equal(boxes.boardingBalance, '2000.00');
      await assert.rejects(payments.update(cash.id, { method: 'CARD', amount: 900 }, actor), /Недостаточно наличных/);
      await payments.update(cash.id, { method: 'CASH', amount: 900, description: 'Исправление' }, actor);
      balances = await payments.boardingCash();
      assert.equal(String(balances.cash), '100'); assert.equal(String(balances.card), '1800');
      const audit = await p.cashAuditLog.findFirst({ where: { action: 'PAYMENT_CORRECTED' } });
      assert.equal(audit.details.before.method, 'CASH'); assert.equal(audit.details.after.amount, '900');
      assert.equal(String((await p.client.findUnique({ where: { id: client.id } })).boardingBalance), '2900');
      const journal = await finance.journal({ from: '2020-01-01', to: '2099-01-01', cashboxType: 'BOARDING', page: 1, pageSize: 20 });
      assert.equal(journal.total, 4);
      const trainer = await p.trainer.create({ data: { name: 'QA' } });
      const arena = await p.arena.create({ data: { name: 'QA' } });
      const booking = await p.booking.create({ data: { clientId: client.id, trainerId: trainer.id, arenaId: arena.id, horseId: horse.id,
        serviceType: 'dressage', startTime: new Date('2090-01-01T09:00:00Z'), endTime: new Date('2090-01-01T10:00:00Z'), costAmount: 1000 } });
      const lessonReceipt = await desk.pay({ clientId: client.id, bookingId: booking.id, amount: 1000, method: 'CASH', requestId: randomUUID() }, actor.id);
      await payments.update(lessonReceipt.id, { amount: 900, method: 'CARD' }, actor);
      const adjusted = await p.booking.findUnique({ where: { id: booking.id } });
      assert.equal(String(adjusted.finalPaymentAmount), '900'); assert.equal(adjusted.isPaid, false);
      const membership = await p.membership.create({ data: { clientId: client.id, type: 'deposit', validTo: new Date('2090-01-01') } });
      const deposit = await desk.pay({ clientId: client.id, membershipId: membership.id, amount: 200, method: 'CASH', requestId: randomUUID() }, actor.id);
      await payments.update(deposit.id, { amount: 150 }, actor);
      const adjustedDeposit = await p.membership.findUnique({ where: { id: membership.id } });
      assert.equal(String(adjustedDeposit.remainingUnits), '150'); assert.equal(String(adjustedDeposit.initialUnits), '150');
      const management = new CashManagementService(p);
      const getCash = () => p.$transaction(tx => physicalCashBalances(tx, new Date()));
      const original = await getCash();
      const initial = { main: Number(original.total.minus(100)), boarding: 100, comment: 'Первоначальная сверка', requestId: randomUUID() };
      await assert.rejects(management.distribute({ ...initial, main: initial.main + 0.01 }, actor), e => e.status === 409);
      const initialResults = await Promise.allSettled([management.distribute(initial, actor), management.distribute({ ...initial, requestId: randomUUID() }, actor)]);
      assert.equal(initialResults.filter(row => row.status === 'fulfilled').length, 1);
      const afterDistribution = await getCash();
      assert.equal(afterDistribution.main.toFixed(2), initial.main.toFixed(2));
      assert.equal(afterDistribution.boarding.toFixed(2), '100.00');
      assert.ok(afterDistribution.total.equals(original.total));
      const expenseCount = await p.expense.count(), paymentCount = await p.payment.count();
      const transfer = { from: 'BOARDING', to: 'MAIN', amount: 75.01, comment: 'Перевод', requestId: randomUUID() };
      const competing = { ...transfer, requestId: randomUUID() };
      const results = await Promise.allSettled([management.transfer(transfer, actor), management.transfer(competing, actor)]);
      assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
      const successful = results[0].status === 'fulfilled' ? transfer : competing;
      const repeated = await management.transfer(successful, actor);
      assert.equal(repeated.requestId, successful.requestId);
      await assert.rejects(management.transfer({ ...successful, amount: 1 }, actor), e => e.status === 409);
      await assert.rejects(management.transfer({ ...transfer, requestId: randomUUID(), amount: 25 }, actor), e => e.status === 400);
      await management.transfer({ from: 'MAIN', to: 'BOARDING', amount: 25.01, requestId: randomUUID(), comment: 'Обратный перевод' }, actor);
      const final = await getCash();
      assert.equal(final.boarding.toFixed(2), '50.00');
      assert.ok(final.total.equals(original.total));
      assert.equal(await p.payment.count(), paymentCount);
      assert.equal(await p.expense.count(), expenseCount);
      const transferJournal = await finance.journal({ from: '2020-01-01', to: '2099-01-01', cashboxType: 'BOARDING', operationType: 'TRANSFER', page: 1, pageSize: 20 });
      assert.equal(transferJournal.total, 2);
      assert.equal(transferJournal.data.reduce((sum, row) => sum + Number(row.amount), 0).toFixed(2), '-50.00');
      const channels = await p.$transaction(tx => cashboxClosingChannels(tx, new Date('2020-01-01'), new Date(Date.now() + 1000)));
      assert.equal(channels.find(row => row.cashbox === 'BOARDING' && row.method === 'CASH').closing, '50.00');
      assert.equal(channels.find(row => row.cashbox === 'BOARDING' && row.method === 'CASH').expense, '800.00');
      const race = await Promise.allSettled([
        management.transfer({ from: 'BOARDING', to: 'MAIN', amount: 40, requestId: randomUUID(), comment: 'Рейс' }, actor),
        finance.create({ cashboxType: 'BOARDING', amount: 40, paymentMethod: 'CASH', category: 'FEED', description: 'Корма', requestId: randomUUID() }, actor.id),
      ]);
      assert.equal(race.filter(row => row.status === 'fulfilled').length, 1);
      assert.equal((await getCash()).boarding.toFixed(2), '10.00');
      const beforeWithdrawal = await getCash();
      await management.withdraw({ cashboxType: 'BOARDING', paymentMethod: 'CASH', amount: 5, requestId: randomUUID() }, actor);
      const afterWithdrawal = await getCash();
      assert.equal(afterWithdrawal.boarding.toFixed(2), '5.00');
      assert.ok(afterWithdrawal.main.equals(beforeWithdrawal.main));
      const refundHorse = await p.horse.create({ data: { name: 'Refund horse', ownerType: 'private' } });
      const refundContract = await p.boardingContract.create({ data: { horseId: refundHorse.id, clientId: client.id, startsAt: new Date(), monthlyRate: 20 } });
      await payments.create({ boardingContractId: refundContract.id, amount: 20, method: 'CASH', status: 'PAID', requestId: randomUUID() }, actor);
      await p.$transaction(tx => refundService(tx, 'boarding-contracts', refundContract.id, { refund: true }, actor), { isolationLevel: 'Serializable' });
      assert.equal((await getCash()).boarding.toFixed(2), '5.00');
      assert.ok((await getCash()).main.equals(afterWithdrawal.main));
      await desk.closeShift(shift.id, actor.id);
      const closingAudit = await p.cashAuditLog.findFirst({ where: { action: 'SHIFT_CLOSED' } });
      assert.equal(closingAudit.details.boardingCash, '5.00');

      await assert.rejects(payments.update(cash.id, { method: 'CASH' }, actor), /закрытой смены/);
      await assert.rejects(payments.update(cash.id, { paidAt: '2026-01-02T00:00:00Z' }, actor), /закрытой смены/);
      // Period guard is a DB invariant even without a linked cash shift.
      await p.$executeRaw`SELECT assert_financial_period_open(now())`;
      const oldPayment = await payments.create({ boardingContractId: contract.id, amount: 50, method: 'CASH', status: 'PAID', paidAt: '2025-01-02T09:00:00Z', requestId: randomUUID() }, actor);
      await p.financialPeriodClosing.create({ data: { periodStart: new Date('2025-01-01T21:00:00Z'), periodEnd: new Date('2025-01-02T21:00:00Z'), closedById: actor.id,
        type: 'SHIFT', snapshot: {} } });
      await assert.rejects(payments.update(oldPayment.id, { description: 'Нельзя' }, actor), { status: 400, message: 'Период Январь 2025 закрыт. Изменение операций запрещено' });
    } finally { await p.$disconnect(); }
  });
