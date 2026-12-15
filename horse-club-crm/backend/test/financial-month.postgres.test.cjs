const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
require('reflect-metadata');
const { Prisma, PrismaClient } = require('@prisma/client');
const { MonthlyClosingService } = require('../dist/payments/monthly-closing.service');
const { PeriodClosingService } = require('../dist/payments/period-closing.service');
const { closedPeriodMessage } = require('../dist/common/financial-period.filter');
const { StaffService } = require('../dist/staff/staff.service');
const { TrainerPayoutService } = require('../dist/staff/trainer-payout.service');
const { CashDeskService } = require('../dist/payments/cash-desk.service');
const { CashManagementService } = require('../dist/payments/cash-management.service');
const { refundService } = require('../dist/payments/service-refund');
const { LessonsService } = require('../dist/lessons/lessons.service');
const { CashboxService } = require('../dist/cashbox/cashbox.service');
const { boardingCashBalances } = require('../dist/payments/boarding-cash-balances');
const { FinanceService } = require('../dist/payments/finance.service');

test('PostgreSQL: immutable month, cash channels, historical rollover and later salary settlement', {
  skip: process.env.RUN_FINANCIAL_MONTH_TESTS !== '1', timeout: 60000,
}, async t => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.match(url.searchParams.get('schema'), /^financial_month_check_\d+$/);
  const p = new PrismaClient();
  try {
    const actor = await p.user.create({ data: { email: `${randomUUID()}@closing.test`, passwordHash: 'test', role: 'ADMIN' } });
    const owner = await p.user.create({ data: { email: 'owner-payroll@test.local', passwordHash: 'test', role: 'OWNER' } });
    const client = await p.client.create({ data: { name: 'Closing client' } });
    const trainer = await p.trainer.create({ data: { name: 'Closing trainer' } });
    const service = await p.service.create({ data: { name: 'Closing lesson', durationMinutes: 60, price: 100 } });
    const staff = await p.staffProfile.create({ data: { fullName: 'Closing staff', userId: actor.id, roleTitle: 'Employee' } });
    const horse = await p.horse.create({ data: { name: 'Closing horse', ownerType: 'private' } });
    const contract = await p.boardingContract.create({ data: { horseId: horse.id, clientId: client.id, startsAt: new Date('2026-10-01'), monthlyRate: 500 } });
    const at = new Date('2026-11-15T10:00:00Z');
    const prior = await p.payment.create({ data: { clientId: client.id, amount: 40, method: 'CASH', status: 'PAID', paidAt: new Date('2026-10-15T10:00:00Z') } });
    await p.payment.create({ data: { clientId: client.id, amount: 9000, method: 'CASH', status: 'PAID', paidAt: new Date('2026-12-01T10:00:00Z') } });
    const receipt = await p.payment.create({ data: { clientId: client.id, amount: 1000, method: 'CASH', status: 'PAID', paidAt: at } });
    await p.payment.create({ data: { clientId: client.id, amount: 2000, method: 'TRANSFER', status: 'PAID', paidAt: at } });
    await p.payment.create({ data: { clientId: client.id, boardingContractId: contract.id, amount: 3000, method: 'CASH', status: 'PAID', paidAt: at } });
    await p.payment.create({ data: { clientId: client.id, boardingContractId: contract.id, amount: 4000, method: 'SBP', status: 'PAID', paidAt: at } });
    const expense = await p.expense.create({ data: { amount: 100, category: 'FEED', cashboxType: 'BOARDING', paymentMethod: 'CASH', description: 'Feed', date: at, createdById: actor.id } });
    const lesson = await p.lesson.create({ data: { trainerId: trainer.id, serviceId: service.id, startTime: at, endTime: new Date(+at + 3600000), status: 'CANCELLED' } });
    const statement = await p.trainerPayout.create({ data: { trainerId: trainer.id, type: 'FINAL_SALARY', month: '2026-11',
      periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'), status: 'APPROVED', lessonsCount: 0,
      nominalBase: 0, accrued: 300, advanceDeducted: 0, totalAmount: 300, lessonBreakdown: [], createdById: actor.id, createdAt: at } });
    const payroll = await p.payrollCalculation.create({ data: { staffId: staff.id, periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'),
      shiftsCount: 1, shiftsTotal: 200, lessonsCount: 0, lessonsTotal: 0, totalAmount: 200, createdById: actor.id, createdAt: at } });
    await p.ledgerTransaction.create({ data: { clientId: client.id, boardingContractId: contract.id, billingMonth: '2026-11', transactionType: 'boarding_charge', amount: -8000 } });
    const deposit = await p.membership.create({ data: { clientId: client.id, type: 'deposit', title: 'Legacy deposit', initialUnits: 500, remainingUnits: 500,
      createdAt: at, validTo: new Date('2099-12-31') } });
    await p.ledgerTransaction.create({ data: { clientId: client.id, membershipId: deposit.id, transactionType: 'purchase', amount: 500, createdAt: at } });
    const arena = await p.arena.create({ data: { name: 'Closing arena' } });
    const debtBooking = await p.booking.create({ data: { clientId: client.id, trainerId: trainer.id, horseId: horse.id, arenaId: arena.id, serviceType: 'dressage', startTime: at,
      endTime: new Date(+at + 3600000), status: 'completed', costAmount: 100 } });
    const bookedInNovember = [];
    for (const [index, mode] of ['checkout', 'completion', 'no-show'].entries()) {
      const startTime = new Date(Date.parse('2026-12-01T11:30:00+03:00') + index * 3600000);
      const endTime = new Date(+startTime + 3600000);
      const upcoming = await p.lesson.create({ data: { trainerId: trainer.id, serviceId: service.id, startTime, endTime, cost: 2000, createdAt: at } });
      const booking = await p.booking.create({ data: { clientId: client.id, trainerId: trainer.id, horseId: horse.id, arenaId: arena.id,
        lessonId: upcoming.id, serviceType: 'dressage', startTime, endTime, costAmount: 2000, createdAt: at } });
      const pending = await p.payment.create({ data: { clientId: client.id, bookingId: booking.id, amount: 2000, method: 'UNSPECIFIED', status: 'PENDING', createdAt: at } });
      bookedInNovember.push({ mode, upcoming, booking, pending });
    }
    const reconciliationRows = [];
    for (const [index, amount] of [100000, 25300].entries()) {
      const trainer = await p.trainer.create({ data: { name: 'Manual salary trainer ' + index } });
      reconciliationRows.push(await p.trainerPayout.create({ data: { trainerId: trainer.id, type: 'FINAL_SALARY', month: '2026-11',
        periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'), status: 'DRAFT', lessonsCount: 0,
        nominalBase: 0, accrued: amount, advanceDeducted: 0, totalAmount: amount, lessonBreakdown: [], createdById: actor.id, createdAt: at } }));
    }
    const receiptsBefore = await p.payment.count();
    const monthly = new MonthlyClosingService(p), periods = new PeriodClosingService(p, monthly);
    const report = await monthly.close({ year: 2026, month: 11 }, actor.id);
    await t.test('six cash channels carry exact closing balances without creating receipts', async () => {
      const box = (cashbox, method) => report.ledgerSnapshot.cashboxes.find(r => r.cashbox === cashbox && r.method === method);
      assert.equal(box('MAIN', 'CASH').opening, '40.00');
      assert.equal(box('MAIN', 'CASH').income, '1000.00');
      assert.equal(box('MAIN', 'CASH').closing, '1040.00');
      assert.equal(box('MAIN', 'CARD').closing, '2000.00');
      assert.equal(box('BOARDING', 'CASH').closing, '2900.00');
      assert.equal(box('BOARDING', 'CARD').closing, '4000.00');
      assert.equal(report.cashBalanceCarriedOver.toFixed(2), '9940.00');
      const current = report.ledgerSnapshot.receiptsByMethod;
      assert.equal(current.length, 8);
      assert.equal(current.find(row => row.cashbox === 'MAIN' && row.method === 'CARD').gross, '2000.00');
      assert.equal(current.find(row => row.cashbox === 'BOARDING' && row.method === 'CASH').gross, '3000.00');
      const next = await p.openingBalance.findUniqueOrThrow({ where: { year_month: { year: 2026, month: 12 } } });
      for (const channel of next.ledgerSnapshot.cashboxes) {
        assert.equal(channel.opening, box(channel.cashbox, channel.method).closing);
        assert.equal(channel.income, '0.00'); assert.equal(channel.expense, '0.00');
      }
      assert.deepEqual(next.ledgerSnapshot.clientBalances, report.ledgerSnapshot.clientBalances);
      assert.deepEqual(next.ledgerSnapshot.receiptsByMethod, []);
      assert.deepEqual(next.ledgerSnapshot.unpaidPayroll, report.ledgerSnapshot.unpaidPayroll);
      assert.equal(report.ledgerSnapshot.unpaidPayroll[0].totalAmount, '200.00');
      assert.equal(report.ledgerSnapshot.unpaidTrainers.find(row => row.id === statement.id).totalAmount, '300.00');
      assert.equal(report.ledgerSnapshot.clientBalances.find(r => r.account === 'BOARDING').balance, '-1000.00');
      assert.equal(report.recognizedRevenue.toFixed(2), '8100.00');
      assert.equal(report.deferredRevenueCarriedOver.toFixed(2), '500.00');
      assert.equal(next.incomingAdvanceBalance.toFixed(2), '500.00');
      assert.equal(next.ledgerSnapshot.depositAdvances[0].balance, '500.00');
      assert.equal(await p.payment.count(), receiptsBefore);
      const { isAccrualPeriodClosed } = require('../dist/payments/payroll-period');
      await p.$executeRaw`SET TIME ZONE 'UTC'`;
      assert.equal(await p.$transaction(tx => isAccrualPeriodClosed(tx, new Date('2026-11-30T21:00:00Z'), new Date('2026-11-30T21:00:00Z'))), false);
    });
    await t.test('new-month receipt settles an old booking without editing the frozen service', async () => {
      const before = await p.booking.findUniqueOrThrow({ where: { id: debtBooking.id } });
      const cash = new CashDeskService(p);
      const dto = { clientId: client.id, bookingId: debtBooking.id, amount: 100, method: 'CASH', requestId: randomUUID() };
      const paid = await cash.pay(dto, actor.id);
      assert.ok(paid.paidAt >= new Date('2026-11-30T21:00:00Z'));
      assert.deepEqual(await p.booking.findUniqueOrThrow({ where: { id: debtBooking.id } }), before);
      await assert.rejects(() => cash.pay({ ...dto, requestId: randomUUID() }, actor.id), { status: 409 });
      assert.deepEqual((await monthly.status({ year: 2026, month: 11 })).ledgerSnapshot, report.ledgerSnapshot);
    });
    const denied = async work => assert.rejects(work, error => {
      assert.equal(closedPeriodMessage(error), 'Период Ноябрь 2026 закрыт. Изменение операций запрещено');
      return true;
    });
    await t.test('create, edit, move and delete payments and lessons; cancel/refund expense; adjust and delete payroll are denied', async () => {
      await denied(() => p.payment.create({ data: { clientId: client.id, amount: 1, method: 'CASH', status: 'PAID', paidAt: at } }));
      await denied(() => p.payment.update({ where: { id: receipt.id }, data: { amount: 99 } }));
      await denied(() => p.payment.update({ where: { id: receipt.id }, data: { paidAt: new Date() } }));
      await denied(() => p.payment.delete({ where: { id: receipt.id } }));
      await assert.rejects(() => p.payment.update({ where: { id: prior.id }, data: { amount: 1 } }), error => closedPeriodMessage(error)?.includes('Октябрь 2026'));
      await denied(() => p.expense.update({ where: { id: expense.id }, data: { cancelledAt: new Date() } }));
      await denied(() => p.expense.create({ data: { amount: 1000, category: 'OTHER', paymentMethod: 'CASH', description: 'Refund', refundPaymentId: receipt.id, createdById: actor.id } }));
      await denied(() => p.lesson.create({ data: { trainerId: trainer.id, serviceId: service.id, startTime: at, endTime: at } }));
      await denied(() => p.lesson.update({ where: { id: lesson.id }, data: { startTime: new Date() } }));
      await denied(() => p.lesson.delete({ where: { id: lesson.id } }));
      await denied(() => p.payrollCalculation.update({ where: { id: payroll.id }, data: { bonuses: 1, totalAmount: 201 } }));
      await denied(() => p.payrollCalculation.delete({ where: { id: payroll.id } }));
      await denied(() => p.trainerPayout.update({ where: { id: statement.id }, data: { accrued: 301, totalAmount: 301 } }));
      await denied(() => p.trainerPayout.delete({ where: { id: statement.id } }));
      await denied(() => p.trainerPayout.update({ where: { id: statement.id }, data: { status: 'PAID', paidAt: at, expenseId: expense.id } }));
      await denied(() => p.payrollCalculation.create({ data: { staffId: staff.id, periodStart: new Date('2026-11-05'), periodEnd: new Date('2026-11-10'),
        shiftsCount: 0, shiftsTotal: 0, lessonsCount: 0, lessonsTotal: 0, totalAmount: 0, createdById: actor.id } }));
      await denied(() => p.boardingDailyLog.create({ data: { horseId: horse.id, clientId: client.id, serviceType: 'FEED', cost: 50, performedAt: at, requestId: randomUUID() } }));
      await denied(() => p.ledgerTransaction.create({ data: { clientId: client.id, boardingContractId: contract.id, transactionType: 'boarding_charge', amount: -500, billingMonth: '2026-11' } }));
    });
    await t.test('settle frozen unpaid salary in new month without changing the report', async () => {
      await p.trainer.update({ where: { id: trainer.id }, data: { commissionPercent: 99 } });
      await p.staffProfile.update({ where: { id: staff.id }, data: { shiftRate: 999 } });
      const trainerPaid = await new TrainerPayoutService(p).transition(statement.id, true, owner);
      const staffPaid = await new StaffService(p).payout({ calculationId: payroll.id, paymentMethod: 'CASH', expectedTotal: 200 }, owner);
      assert.equal(trainerPaid.totalAmount.toFixed(2), '300.00');
      assert.equal(staffPaid.totalAmount.toFixed(2), '200.00');
      await denied(() => p.trainerPayout.delete({ where: { id: statement.id } }));
      const saved = await monthly.status({ year: 2026, month: 11 });
      assert.deepEqual(saved.ledgerSnapshot, report.ledgerSnapshot);
      assert.deepEqual((await periods.preview({ type: 'MONTH', month: '2026-11' })).ledgerSnapshot, report.ledgerSnapshot);
      await assert.rejects(monthly.close({ year: 2026, month: 11 }, actor.id), { status: 409 });
      assert.equal(await p.openingBalance.count(), 1);
    });
    await t.test('concurrent monthly transfers produce one pair of open-month entries outside operating expenses', async () => {
      const management = new CashManagementService(p);
      const dto = { year: 2026, month: 11, cashboxType: 'BOARDING', changeToKeep: 1000, cashAmount: 1900, transferBank: true, bankAmount: 4000, requestId: randomUUID() };
      const attempts = await Promise.allSettled([management.transferMonthlyRevenue(dto, actor),
        management.transferMonthlyRevenue({ ...dto, requestId: randomUUID() }, actor)]);
      assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
      assert.equal(attempts.find(result => result.status === 'rejected').reason.status, 409);
      const expenses = await p.expense.findMany({ where: { isEncashment: true }, orderBy: { paymentMethod: 'asc' } });
      assert.deepEqual(expenses.map(row => [row.cashboxType, row.paymentMethod, row.amount.toString(), row.date.toISOString()]), [
        ['BOARDING', 'CASH', '1900', '2026-11-30T21:00:00.000Z'],
        ['BOARDING', 'CARD', '4000', '2026-11-30T21:00:00.000Z'],
      ]);
      assert.ok(expenses.every(row => row.description.includes('2026-11')));
      const finance = new FinanceService(p);
      const range = { from: '2026-12-01', to: '2026-12-01', page: 1, pageSize: 20 };
      const transfers = await finance.journal({ ...range, operationType: 'ENCASHMENT' });
      assert.equal(transfers.total, 2);
      const header = await new CashboxService(p).summary();
      assert.deepEqual(header.monthlyActivity.boarding, { net: '0.00', operationsCount: 0,
        opening: '6900.00', income: '0.00', expense: '5900.00', closing: '1000.00' });
      assert.equal(header.boardingBalance, 1000);
      assert.equal((await boardingCashBalances(p)).total.toFixed(2), '1000.00');
      const operating = await finance.journal({ ...range, operationType: 'EXPENSE' });
      assert.equal((await finance.summary(range)).totalExpenses.toString(),
        String(operating.data.reduce((sum, expense) => sum + Number(expense.amount), 0)));
      const plan = await management.monthlyTransferStatus(dto);
      assert.deepEqual(plan.channels.filter(row => row.cashboxType === 'BOARDING').map(row => [row.transferred, row.remaining]), [['1900.00', '1000.00'], ['4000.00', '0.00'], [null, '0.00']]);
      assert.deepEqual((await monthly.status(dto)).ledgerSnapshot, report.ledgerSnapshot);
    });
    await t.test('December checkout and attendance accept a pending charge created in closed November', async () => {
      const desk = new CashDeskService(p);
      const lessons = new LessonsService(p, {});
      for (const { mode, upcoming, booking, pending } of bookedInNovember) {
        if (mode === 'checkout') {
          const receipt = await desk.pay({ clientId: client.id, bookingId: booking.id, amount: 2000, method: 'CASH', requestId: randomUUID() }, actor.id);
          assert.equal(receipt.amount.toFixed(2), '2000.00');
          assert.ok(receipt.paidAt >= new Date('2026-11-30T21:00:00Z'));
        } else {
          const status = mode === 'completion' ? 'COMPLETED' : 'NO_SHOW';
          const changed = await lessons.updateLessonStatus(upcoming.id, status,
            mode === 'completion' ? { payRemaining: true, paymentMethod: 'CASH' } : {}, actor);
          assert.equal(changed.status, status);
        }
        const original = await p.payment.findUniqueOrThrow({ where: { id: pending.id } });
        assert.deepEqual(original.createdAt, at);
        assert.equal(original.status, mode === 'no-show' ? 'PENDING' : 'CANCELLED');
      }
      assert.deepEqual((await monthly.status({ year: 2026, month: 11 })).ledgerSnapshot, report.ledgerSnapshot);
    });
    await t.test('terminal deposit credits the client gross, journals net and refunds the gross from bank', async () => {
      const currentDeposit = await p.membership.create({ data: { clientId: client.id, type: 'deposit', title: 'Terminal deposit',
        initialUnits: 0, remainingUnits: 0, validTo: new Date('2099-12-31') } });
      const desk = new CashDeskService(p);
      const dto = { clientId: client.id, membershipId: currentDeposit.id, amount: 2000, method: 'TERMINAL', requestId: randomUUID() };
      await assert.rejects(desk.pay(dto, actor.id), { status: 400 });
      assert.equal((await p.membership.findUniqueOrThrow({ where: { id: currentDeposit.id } })).remainingUnits.toFixed(2), '0.00');
      await p.clubPaymentSettings.create({ data: { enableTerminal: true, terminalAcquiringPercent: 1.8, enableBankAccount: true } });
      const paid = await desk.pay(dto, actor.id);
      assert.equal(paid.amount.toFixed(2), '2000.00');
      assert.equal(paid.acquiringFee.toFixed(2), '36.00');
      assert.equal(paid.netAmount.toFixed(2), '1964.00');
      assert.equal((await p.membership.findUniqueOrThrow({ where: { id: currentDeposit.id } })).remainingUnits.toFixed(2), '2000.00');
      await desk.pay({ clientId: client.id, amount: 500, method: 'BANK_ACCOUNT', requestId: randomUUID() }, actor.id);
      const finance = new FinanceService(p);
      const range = { from: '2026-12-01', to: new Date(Date.now() + 1000).toISOString(), dateBasis: 'payment', page: 1, pageSize: 20 };
      const bank = await finance.journal({ ...range, paymentMethod: 'BANK_ACCOUNT' });
      assert.deepEqual(bank.data.map(row => [row.method, row.netAmount]).sort((a, b) => a[0].localeCompare(b[0])), [['BANK_ACCOUNT', '500.00'], ['TERMINAL', '1964.00']]);
      assert.equal((await finance.summary(range)).balanceBankAccount.toFixed(2), '2464.00');
      const { cashReceiptsByMethod } = require('../dist/payments/cashbox-balances');
      const receipts = await cashReceiptsByMethod(p, new Date('2026-11-30T21:00:00Z'), new Date(Date.now() + 1000));
      assert.deepEqual(receipts.find(row => row.cashbox === 'MAIN' && row.method === 'TERMINAL'),
        { cashbox: 'MAIN', method: 'TERMINAL', gross: '2000.00', net: '1964.00', fee: '36.00', count: 1 });
      assert.equal(receipts.find(row => row.cashbox === 'MAIN' && row.method === 'BANK_ACCOUNT').net, '500.00');
      await p.$transaction(tx => refundService(tx, 'memberships', currentDeposit.id, { refund: true }, actor));
      const expense = await p.expense.findUniqueOrThrow({ where: { refundPaymentId: paid.id } });
      assert.equal(expense.paymentMethod, 'BANK_ACCOUNT');
      assert.equal(expense.amount.toFixed(2), '2000.00');
      assert.equal((await finance.summary(range)).balanceBankAccount.toFixed(2), '464.00');
      assert.deepEqual((await monthly.status({ year: 2026, month: 11 })).ledgerSnapshot, report.ledgerSnapshot);
    });
    await t.test('reclassify an actual December expense and reconcile two frozen statements against a shared payment', async () => {
      const finance = new FinanceService(p);
      const header = new CashboxService(p);
      const before = await header.summary();
      const december = { year: 2026, month: 12 };
      const beforeReport = await monthly.status(december);
      const lateExpense = await finance.create({ category: 'OTHER', paymentMethod: 'CASH', amount: 108000,
        description: 'November operating expense', date: '2026-12-01T16:38:00+03:00' }, actor.id, actor.role);
      const afterPosting = await header.summary();
      assert.equal(Number(before.balanceCash) - Number(afterPosting.balanceCash), 108000);
      assert.equal(afterPosting.monthlyActivity.main.operationsCount, before.monthlyActivity.main.operationsCount + 1);
      await finance.update(lateExpense.id, { isPriorPeriodExpense: true }, actor);
      assert.equal((await p.expense.findUniqueOrThrow({ where: { id: lateExpense.id } })).isPriorPeriodExpense, true);
      const afterClassification = await header.summary();
      assert.equal(afterClassification.balanceCash, afterPosting.balanceCash);
      assert.deepEqual(afterClassification.monthlyActivity.main, { ...before.monthlyActivity.main,
        expense: new Prisma.Decimal(before.monthlyActivity.main.expense).plus(108000).toFixed(2),
        closing: new Prisma.Decimal(before.monthlyActivity.main.closing).minus(108000).toFixed(2) });
      const afterReport = await monthly.status(december);
      assert.equal(afterReport.cashFlowExpense.toFixed(2), beforeReport.cashFlowExpense.toFixed(2));
      assert.equal(Number(afterReport.priorPeriodExpenses) - Number(beforeReport.priorPeriodExpenses), 108000);
      assert.equal((await finance.journal({ from: '2026-12-01', to: '2026-12-01', page: 1, pageSize: 20 })).data
        .find(row => row.id === 'expense:' + lateExpense.id).isPriorPeriodExpense, true);

      const statements = new TrainerPayoutService(p);
      const manual = await finance.create({ category: 'OTHER', paymentMethod: 'CASH', amount: 125300,
        description: 'November trainer payroll', date: '2026-12-01T16:40:00+03:00' }, actor.id, actor.role);
      assert.ok((await statements.eligibleExpenses({ month: '2026-12' }, owner)).some(row => row.id === manual.id));
      const dto = { statementIds: reconciliationRows.map(row => row.id), expenseId: manual.id };
      const count = await p.expense.count();
      const balanceBeforeReconciliation = (await header.summary()).balanceCash;
      await assert.rejects(() => statements.reconcile({ ...dto, statementIds: [dto.statementIds[0]] }, owner), { status: 409 });
      const results = await Promise.all([statements.reconcile(dto, owner), statements.reconcile(dto, owner)]);
      for (const rows of results) assert.ok(rows.every(row => row.isPaid && row.expenseId === manual.id && +row.paidAt === +manual.date));
      assert.equal(await p.expense.count(), count);
      assert.equal((await header.summary()).balanceCash, balanceBeforeReconciliation);
      assert.equal(await p.cashAuditLog.count({ where: { action: 'TRAINER_STATEMENTS_RECONCILED' } }), 1);
      await assert.rejects(() => finance.cancel(manual.id, actor), { status: 409 });
      assert.deepEqual((await monthly.status({ year: 2026, month: 11 })).ledgerSnapshot, report.ledgerSnapshot);
    });
    await t.test('archive reconciliation reads both cashboxes without adding archived movements to the balance', async () => {
      const management = new CashManagementService(p);
      const header = new CashboxService(p);
      const before = await header.summary();
      const date = new Date('2026-12-01T10:00:00Z');
      const archivedAt = new Date('2026-12-02T10:00:00Z');
      await p.payment.createMany({ data: [
        { clientId: client.id, amount: 800, method: 'CASH', status: 'PAID', paidAt: date, archivedAt },
        { clientId: client.id, boardingContractId: contract.id, amount: 600, method: 'CARD', status: 'PAID', paidAt: date, archivedAt },
      ] });
      await p.expense.create({ data: { category: 'OTHER', amount: 100, cashboxType: 'MAIN', paymentMethod: 'CASH',
        description: 'Archived expense', date, archivedAt, createdById: actor.id } });
      await p.cashAuditLog.create({ data: { requestId: randomUUID(), action: 'RESET_CASH', actorId: actor.id,
        actorName: actor.email, createdAt: archivedAt, details: {} } });
      const archive = await management.reconciliation(owner);
      assert.equal(archive.lastReset.actorName, actor.email);
      assert.deepEqual(archive.archived, [
        { cashbox: 'BOARDING', method: 'CARD', income: '600.00', expense: '0.00', balance: '600.00' },
        { cashbox: 'MAIN', method: 'CASH', income: '800.00', expense: '100.00', balance: '700.00' },
      ]);
      assert.deepEqual(await header.summary(), before);
    });
  } finally { await p.$disconnect(); }
});
