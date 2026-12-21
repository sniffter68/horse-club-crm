import { isAdministrativeRole } from '../auth/administrative-role';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { DateTime } from 'luxon';
import { PrismaService } from '../prisma/prisma.service';
import { isSerializationFailure } from '../common/serialization-failure';
import { CreateExpenseDto, ExpenseQueryDto, UpdateExpenseDto } from './dto/expense.dto';
import { CashJournalQueryDto, CashSummaryQueryDto } from './dto/cash-desk.dto';
import { cashJournal } from './cash-journal';
import { randomUUID } from 'node:crypto';
import { rethrowFinancialPeriod } from './financial-period-error';
import { cashShiftAt } from './cash-shift-boundary';
import { aggregatePaymentMethods } from './cash-desk.math';
import { cashboxBalances, cashboxChannelBalance, monthlyCashActivity, assertCashFunds } from './cashbox-balances';
import { paymentTurnover } from './payment-turnover';
import { boardingCashBalances } from './boarding-cash-balances';
import { cashAdjustments } from './cash-adjustments';

// Date-only values are Moscow business days; timestamps must carry an explicit offset.
export function financeDate(value: string, endOfDay = false): Date {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!dateOnly && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) throw new BadRequestException('Укажите часовой пояс даты');
  let parsed = DateTime.fromISO(value, { zone: 'Europe/Moscow' });
  if (!parsed.isValid) throw new BadRequestException('Некорректная дата');
  if (dateOnly && endOfDay) parsed = parsed.plus({ days: 1 });
  return parsed.toJSDate();
}
const author = { createdBy: { select: { id: true, email: true } } } satisfies Prisma.ExpenseInclude;
export function expenseTotals(groups: Array<{ paymentMethod: string; _sum: { amount: Prisma.Decimal | null } }>) {
  let cash = new Prisma.Decimal(0), card = new Prisma.Decimal(0), bank = new Prisma.Decimal(0);
  for (const row of groups) {
    if (row.paymentMethod === 'CASH') cash = cash.plus(row._sum.amount ?? 0);
    else if (row.paymentMethod === 'BANK_ACCOUNT') bank = bank.plus(row._sum.amount ?? 0);
    else card = card.plus(row._sum.amount ?? 0);
  }
  return { cash, card, bank, total: cash.plus(card).plus(bank) };
}

// Club-wide funds at the current instant. Period, cashier and shift filters
// belong to turnover only; both dashboard and cash desk use this ledger snapshot.
export async function currentCashBalance(tx: Prisma.TransactionClient, asOf = new Date()) {
  const [incomeGroups, expenseGroups, adjustments] = await Promise.all([
    tx.payment.groupBy({ by: ['method'], where: { archivedAt: null, status: 'PAID',
      OR: [{ paidAt: { lt: asOf } }, { paidAt: null, createdAt: { lt: asOf } }] }, _sum: { amount: true, acquiringFee: true }, _count: { _all: true } }),
    tx.expense.groupBy({ by: ['paymentMethod'], where: { archivedAt: null, cancelledAt: null, date: { lt: asOf } }, _sum: { amount: true } }),
    tx.$queryRaw<Array<{ method: string; adjustment: Prisma.Decimal }>>`
      SELECT method, SUM(amount) AS adjustment FROM (${cashAdjustments}) adjustments WHERE at < ${asOf} GROUP BY method`,
  ]);
  const income = aggregatePaymentMethods(incomeGroups), expenses = expenseTotals(expenseGroups);
  const adjustment = (method: string) => adjustments.find(row => row.method === method)?.adjustment ?? 0;
  const cash = income.totalCash.minus(expenses.cash).plus(adjustment('CASH'));
  const card = income.totalCard.minus(expenses.card).plus(adjustment('CARD'));
  const bank = income.totalBankAccount.minus(expenses.bank).plus(adjustment('BANK_ACCOUNT'));
  return { balanceCash: cash, balanceCard: card, balanceBankAccount: bank, balanceUnspecified: income.totalUnspecified,
    balanceTotal: cash.plus(card).plus(bank).plus(income.totalUnspecified) };
}

@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}
  private async atomic<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try { return await this.prisma.$transaction(work, { isolationLevel: 'Serializable' }); }
      catch (error) { if (isSerializationFailure(error) && attempt < 4) continue; rethrowFinancialPeriod(error); }
    }
  }
  create(dto: CreateExpenseDto, createdById: string, role?: Role) {
    if (dto.category === 'SALARY' && role !== Role.OWNER) throw new ForbiddenException('Выплата зарплаты доступна только владельцу');
    const now = DateTime.now().setZone('Europe/Moscow');
    const date = dto.date ? financeDate(dto.date) : now.toJSDate();
    if (date > now.endOf('day').toJSDate()) throw new BadRequestException('Дата расхода не может быть в будущем');
    return this.atomic(async tx => {
      if (dto.requestId) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${dto.requestId}, 0))::text`;
        const existing = await tx.expense.findUnique({ where: { requestId: dto.requestId }, include: author });
        if (existing) {
          if (existing.createdById !== createdById || !existing.amount.equals(dto.amount) || existing.paymentMethod !== dto.paymentMethod
            || (existing.cashboxType ?? 'MAIN') !== (dto.cashboxType ?? 'MAIN') || existing.category !== dto.category || existing.description !== dto.description.trim()
            || Boolean(existing.isPriorPeriodExpense) !== Boolean(dto.isPriorPeriodExpense)
            || existing.receiptUrl !== (dto.receiptUrl ?? null) || (dto.date && existing.date.getTime() !== date.getTime())) {
            throw new ConflictException('Ключ операции уже использован для другого расхода');
          }
          return existing;
        }
      }
      const shift = await cashShiftAt(tx, createdById, date);
      if (dto.paymentMethod === 'CASH' && (dto.cashboxType ?? 'MAIN') === 'MAIN') {
        if (date > new Date()) throw new BadRequestException('Дата наличного расхода не может быть в будущем');
        await assertCashFunds(tx, 'MAIN', dto.amount);
      }
      if (dto.cashboxType === 'BOARDING') {
        if (date > new Date()) throw new BadRequestException('Расход постоя не может быть в будущем');
        if (dto.category === 'SALARY') throw new BadRequestException('Зарплата проводится через ведомость персонала');
        const balances = await boardingCashBalances(tx);
        const available = dto.paymentMethod === 'CASH' ? balances.cash : dto.paymentMethod === 'CARD' ? balances.card : balances.bank;
        if (available.lt(dto.amount)) throw new BadRequestException('Недостаточно средств на выбранном счёте постоя');
      }
      const expense = await tx.expense.create({ data: { ...dto, date, description: dto.description.trim(), createdById, shiftId: shift?.id }, include: author });
      await tx.cashAuditLog.create({ data: { requestId: randomUUID(), action: 'EXPENSE_CREATED', actorId: createdById,
        actorName: expense.createdBy?.email ?? createdById, details: { expenseId: expense.id, amount: String(dto.amount), date: date.toISOString(), isPriorPeriodExpense: expense.isPriorPeriodExpense ?? false } } });
      return expense;
    });
  }
  update(id: string, dto: UpdateExpenseDto, user: { id: string; role: Role; email: string }) {
    return this.atomic(async tx => {
      const row = await tx.expense.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Расход не найден');
      if (row.archivedAt || row.cancelledAt || row.isEncashment || row.refundPaymentId || row.operationType !== 'EXPENSE')
        throw new ConflictException('Этот расход нельзя отредактировать');
      if (row.category === 'SALARY' && user.role !== Role.OWNER)
        throw new ForbiddenException('Редактирование зарплатного расхода доступно только владельцу');
      if (dto.category === 'SALARY' && row.category !== 'SALARY') throw new BadRequestException('Проводите зарплату через ведомость');
      const { date: requestedDate, isPriorPeriodExpense, ...correction } = dto;
      const correctedDate = requestedDate === undefined ? undefined : financeDate(requestedDate);
      const updates = {
        amount: correction.amount === undefined || row.amount.equals(correction.amount) ? undefined : correction.amount,
        cashboxType: correction.cashboxType === row.cashboxType ? undefined : correction.cashboxType,
        paymentMethod: correction.paymentMethod === row.paymentMethod ? undefined : correction.paymentMethod,
        category: correction.category === row.category ? undefined : correction.category,
        description: correction.description === row.description ? undefined : correction.description,
        date: correctedDate && +correctedDate !== +row.date ? correctedDate : undefined,
      };
      const changed = Object.values(updates).some(value => value !== undefined);
      if (!changed && (isPriorPeriodExpense === undefined || row.isPriorPeriodExpense === isPriorPeriodExpense)) return row;
      let shiftId: string | null | undefined;
      if (changed) {
        if (row.category === 'SALARY' || await tx.payrollCalculation.findUnique({ where: { expenseId: id } })
          || await tx.trainerPayout.findFirst({ where: { expenseId: id, status: 'PAID' } })) {
          throw new ConflictException('Расход связан с выплатой зарплаты. Измените ведомость');
        }
        const now = new Date();
        if (updates.date && updates.date > now) throw new BadRequestException('Дата расхода не может быть в будущем');
        if (row.shiftId) await cashShiftAt(tx, row.createdById, row.date);
        if (updates.date) shiftId = (await cashShiftAt(tx, row.createdById, updates.date))?.id ?? null;
        const cashbox = updates.cashboxType ?? row.cashboxType;
        const method = updates.paymentMethod ?? row.paymentMethod;
        const amount = new Prisma.Decimal(updates.amount ?? row.amount);
        const extra = cashbox === row.cashboxType && method === row.paymentMethod ? amount.minus(row.amount) : amount;
        if ((cashbox === 'BOARDING' || method === 'CASH') && extra.gt(0) && (await cashboxChannelBalance(tx, cashbox, method, now)).lt(extra)) {
          throw new BadRequestException('Недостаточно средств на выбранном счёте постоя');
        }
      }
      const updated = await tx.expense.update({ where: { id }, data: changed ? { ...updates, isPriorPeriodExpense, shiftId } : { isPriorPeriodExpense } });
      const snapshot = (expense: typeof row) => ({ amount: expense.amount.toFixed(2), date: expense.date.toISOString(),
        category: expense.category, paymentMethod: expense.paymentMethod, cashboxType: expense.cashboxType,
        description: expense.description, isPriorPeriodExpense: expense.isPriorPeriodExpense });
      await tx.cashAuditLog.create({ data: { requestId: randomUUID(), action: changed ? 'EXPENSE_CORRECTED' : 'EXPENSE_PRIOR_PERIOD_CHANGED',
        actorId: user.id, actorName: user.email, details: { expenseId: id,
          before: changed ? snapshot(row) : row.isPriorPeriodExpense, after: changed ? snapshot(updated) : updated.isPriorPeriodExpense } } });
      return updated;
    });
  }
  private range(from?: string, to?: string) {
    const gte = from ? financeDate(from) : undefined, lt = to ? financeDate(to, true) : undefined;
    if (gte && lt && gte >= lt) throw new BadRequestException('Начало периода должно быть раньше конца');
    return { gte, lt };
  }
  list(query: ExpenseQueryDto) {
    const where: Prisma.ExpenseWhereInput = { archivedAt: null, cancelledAt: null, date: this.range(query.from, query.to), paymentMethod: query.paymentMethod, category: query.category, shiftId: query.shiftId };
    return this.prisma.$transaction(async tx => ({
      data: await tx.expense.findMany({ where, include: author, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      total: await tx.expense.count({ where }), page: query.page, pageSize: query.pageSize,
    }), { isolationLevel: 'RepeatableRead' });
  }
  cancel(id: string, user: { id: string; role: Role }) {
    if (!isAdministrativeRole(user.role)) throw new ForbiddenException('Отмена расхода доступна только администратору');
    return this.atomic(async tx => {
      const existing = await tx.expense.findUnique({ where: { id }, include: { trainerSalaryAllocations: { take: 1, select: { statementId: true } } } });
      if (!existing) throw new NotFoundException('Расход не найден');
      await tx.$queryRaw`SELECT assert_financial_period_open(${existing.date}::timestamptz)::text`;
      if (existing.operationType === 'REFUND' || existing.refundPaymentId) throw new ConflictException('Возврат по услуге нельзя отменить отдельно');
      if (existing.archivedAt || existing.isEncashment) throw new ConflictException('Архивные расходы и инкассацию нельзя отменить');
      if (existing.cancelledAt) return existing;
      if (existing.shiftId && await tx.cashShift.findFirst({ where: { id: existing.shiftId, closedAt: { not: null } } })) {
        throw new ConflictException('Нельзя отменить расход закрытой смены');
      }
      if (existing.trainerSalaryAllocations?.length || await tx.payrollCalculation.findUnique({ where: { expenseId: id } })
        || await tx.trainerPayout.findFirst({ where: { expenseId: id, status: 'PAID' } })) {
        throw new ConflictException('Расход связан с выплаченной ведомостью. Отмена зарплаты через кассу недоступна');
      }
      const expense = await tx.expense.update({ where: { id }, data: { cancelledAt: new Date(), cancelledById: user.id } });
      await tx.cashAuditLog.create({ data: { requestId: randomUUID(), action: 'EXPENSE_CANCELLED', actorId: user.id, actorName: user.id,
        details: { expenseId: id, amount: String(existing.amount) } } });
      return expense;
    });
  }
  journal(query: CashJournalQueryDto) {
    const range = this.range(query.from, query.to);
    return this.prisma.$transaction(tx => cashJournal(tx, query, range), { isolationLevel: 'RepeatableRead' });
  }
  summary(query: CashSummaryQueryDto) {
    const { gte, lt } = this.range(query.from, query.to);
    const expenseWhere = (start?: Date): Prisma.ExpenseWhereInput => ({ archivedAt: null, cancelledAt: null, isEncashment: false, date: { gte: start, lt },
      ...(query.cashierId ? { createdById: query.cashierId } : {}), ...(query.shiftId ? { shiftId: query.shiftId } : {}),
    });
    return this.prisma.$transaction(async tx => {
      const { operations, ...income } = await paymentTurnover(tx, query, { gte, lt });
      const expenseGroups = await tx.expense.groupBy({ by: ['paymentMethod'], where: { ...expenseWhere(gte), isPriorPeriodExpense: false }, _sum: { amount: true } });
      const priorExpenses = await tx.expense.groupBy({ by: ['paymentMethod'], where: { ...expenseWhere(gte), isPriorPeriodExpense: true }, _sum: { amount: true } });
      const asOf = new Date();
      const balance = await currentCashBalance(tx, asOf);
      const cashboxes = await cashboxBalances(tx, asOf);
      const monthlyActivity = await monthlyCashActivity(tx, asOf);
      const distributionCompleted = Boolean(await tx.cashAuditLog.findFirst({ where: { action: 'CASHBOX_INITIAL_DISTRIBUTION' }, select: { id: true } }));
      const expenses = expenseTotals(expenseGroups);
      return { ...income, priorPeriodExpenses: expenseTotals(priorExpenses).total, totalExpensesCash: expenses.cash, totalExpensesCard: expenses.card, totalExpensesBankAccount: expenses.bank, totalExpenses: expenses.total,
        netCash: income.totalCash.minus(expenses.cash), netCard: income.totalCard.minus(expenses.card), netBankAccount: income.totalBankAccount.minus(expenses.bank), netTotal: income.totalRevenue.minus(expenses.total),
        ...balance, cashboxes, monthlyActivity, distributionCompleted,
        operations, page: query.page, pageSize: query.pageSize };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
