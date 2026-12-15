import { closingChannels } from './closing-channels';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { PrismaService } from '../prisma/prisma.service';
import { isSerializationFailure } from '../common/serialization-failure';
import { ConfirmMonthlyClosingDto, MonthlyClosingDto } from './dto/monthly-closing.dto';
import { currentCashBalance } from './finance.service';
import { monthlyLedgerSnapshot } from './monthly-ledger-snapshot';
import { recognizedLessonDelta } from './recognized-lessons';

const zone = 'Europe/Moscow';


@Injectable()
export class MonthlyClosingService {
  constructor(private readonly prisma: PrismaService) {}

  async closedPeriods() {
    const [months, periods] = await Promise.all([
      this.prisma.monthlyFinancialClosing.findMany({ select: { year: true, month: true } }),
      this.prisma.financialPeriodClosing.findMany({ select: { periodStart: true, periodEnd: true } }),
    ]);
    return [...months.map(m => {
      const start = DateTime.fromObject({ ...m, day: 1 }, { zone });
      return { from: '0001-01-01', to: start.plus({ months: 1 }).toISODate()! };
    }), ...periods.map(p => ({ from: DateTime.fromJSDate(p.periodStart, { zone }).toISODate()!, to: DateTime.fromJSDate(p.periodEnd, { zone }).toISODate()! }))];
  }

  private period(dto: MonthlyClosingDto) {
    const start = DateTime.fromObject({ year: dto.year, month: dto.month, day: 1 }, { zone });
    if (!start.isValid || !Number.isInteger(dto.year) || !Number.isInteger(dto.month)) throw new BadRequestException('Некорректный месяц');
    return { start: start.toJSDate(), end: start.plus({ months: 1 }).toJSDate() };
  }

  private async calculate(tx: Prisma.TransactionClient, dto: MonthlyClosingDto, ledger?: Awaited<ReturnType<typeof monthlyLedgerSnapshot>>) {
    const { start, end } = this.period(dto);
    const [income, expenses, priorExpenses, revenue, unvaluedCompleted, memberships, cash, ledgerSnapshot] = await Promise.all([
      tx.payment.aggregate({ where: { archivedAt: null, status: 'PAID', operationType: 'INCOME', OR: [
        { paidAt: { gte: start, lt: end } }, { paidAt: null, createdAt: { gte: start, lt: end } },
      ] }, _sum: { amount: true, acquiringFee: true } }),
      tx.expense.aggregate({ where: { archivedAt: null, cancelledAt: null, isEncashment: false, isPriorPeriodExpense: false, date: { gte: start, lt: end } }, _sum: { amount: true } }),
      tx.expense.aggregate({ where: { archivedAt: null, cancelledAt: null, isPriorPeriodExpense: true, date: { gte: start, lt: end } }, _sum: { amount: true } }),
      tx.revenueRecognition.aggregate({ where: { recognizedAt: { gte: start, lt: end } }, _sum: { amount: true } }),
      tx.booking.count({ where: { membership: { type: 'fixed_lessons', OR: [{ totalPrice: null }, { pricePerLesson: null }] }, OR: [
        { lesson: { status: 'COMPLETED', startTime: { gte: start, lt: end } } },
        { lessonId: null, status: 'completed', startTime: { gte: start, lt: end } },
      ] } }),
      tx.membership.findMany({ where: { type: 'fixed_lessons', createdAt: { lt: end },
        AND: [{ OR: [{ cancelledAt: null }, { cancelledAt: { gte: end } }] },
          { OR: [{ deletedAt: null }, { deletedAt: { gte: end } }] }],
        payments: { some: { status: 'PAID', OR: [{ paidAt: { lt: end } }, { paidAt: null, createdAt: { lt: end } }] } } },
        include: { client: true, pricingPlan: true, revenueRecognitions: { where: { recognizedAt: { lt: end } } } }, orderBy: { id: 'asc' } }),
      currentCashBalance(tx, end),
      ledger ?? monthlyLedgerSnapshot(tx, start, end),
    ]);
    const carrying = memberships.map(m => {
      const used = m.revenueRecognitions.reduce((n, r) => n + recognizedLessonDelta(r.type), 0);
      const recognized = m.revenueRecognitions.reduce((sum, r) => sum.plus(r.amount), new Prisma.Decimal(0));
      return { ...m, remainedLessons: Math.max(0, m.totalLessons - used),
        advance: Prisma.Decimal.max(0, (m.totalPrice ?? new Prisma.Decimal(0)).minus(recognized)) };
    }).filter(m => m.remainedLessons > 0);
    if (unvaluedCompleted || carrying.some(m => m.totalPrice == null || m.pricePerLesson == null)) {
      throw new ConflictException('Есть абонементы без стоимости. Заполните их стоимость перед закрытием месяца');
    }
    const rows = [...carrying.map(m => ({ membershipId: m.id, clientId: m.clientId,
      clientName: m.client?.name || [m.client?.lastName, m.client?.firstName].filter(Boolean).join(' ') || 'Клиент не указан',
      membershipTitle: m.title || m.serviceTitle || m.pricingPlan?.name || 'Абонемент',
      remainingLessons: m.remainedLessons, pricePerLesson: m.pricePerLesson!.toFixed(2),
      amountToCarryOver: m.advance.toFixed(2) })), ...ledgerSnapshot.depositAdvances.map(d => ({ membershipId: d.membershipId, clientId: d.clientId,
        clientName: d.clientName, membershipTitle: `Депозит · ${d.title}`, remainingLessons: 0, pricePerLesson: '0.00', amountToCarryOver: d.balance }))];
    const deferred = rows.reduce((sum, row) => sum.plus(row.amountToCarryOver), new Prisma.Decimal(0));
    return { values: { year: dto.year, month: dto.month, cashFlowIncome: new Prisma.Decimal(income._sum.amount ?? 0).minus(income._sum.acquiringFee ?? 0),
      cashFlowExpense: expenses._sum.amount ?? new Prisma.Decimal(0), recognizedRevenue: (revenue._sum.amount ?? new Prisma.Decimal(0)).plus(ledgerSnapshot.boardingRecognizedRevenue),
      deferredRevenueCarriedOver: deferred, cashBalanceCarriedOver: cash.balanceTotal,
      ledgerSnapshot: { ...ledgerSnapshot, priorPeriodExpenses: (priorExpenses._sum.amount ?? new Prisma.Decimal(0)).toFixed(2) }, membershipsAdvanceRows: rows, activeMembershipsCarriedOver: rows.length }, carrying };
  }

  private report<T extends { cashBalanceCarriedOver: Prisma.Decimal; cashFlowExpense: Prisma.Decimal; ledgerSnapshot: Prisma.JsonValue;
    deferredRevenueCarriedOver: Prisma.Decimal; membershipsAdvanceRows: Prisma.JsonValue | Prisma.InputJsonValue }>(values: T) {
    const ledger = values.ledgerSnapshot;
    const priorPeriodExpenses = ledger && typeof ledger === 'object' && !Array.isArray(ledger) &&
      typeof ledger.priorPeriodExpenses === 'string' ? ledger.priorPeriodExpenses : '0.00';
    return { ...values, priorPeriodExpenses, currentCashBalance: values.cashBalanceCarriedOver, expenses: values.cashFlowExpense,
      membershipsAdvanceSummary: { totalAdvance: values.deferredRevenueCarriedOver, rows: values.membershipsAdvanceRows } };
  }

  status(dto: MonthlyClosingDto) {
    return this.prisma.$transaction(async tx => {
      this.period(dto);
      const period = { year: dto.year, month: dto.month };
      const openingBalance = await tx.openingBalance.findUnique({ where: { year_month: period } });
      const closed = await tx.monthlyFinancialClosing.findUnique({ where: { year_month: period } });
      if (closed) {
        const actor = closed.closedById ? await tx.user.findUnique({ where: { id: closed.closedById }, select: { email: true } }) : null;
        return { ...this.report(closed), cashChannels: closingChannels(closed.ledgerSnapshot), closedByName: actor?.email ?? closed.closedById, openingBalance, isClosed: true };
      }
      const { values } = await this.calculate(tx, dto);
      return { ...this.report(values), openingBalance, isClosed: false, closedAt: null };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async close(dto: ConfirmMonthlyClosingDto, closedById: string) {
    this.period(dto);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(async tx => {
          return this.closeInTransaction(tx, dto, closedById);
        }, { isolationLevel: 'Serializable', timeout: 20000 });
      } catch (error) {
        // A concurrent serializable snapshot can surface the month unique index
        // as P2002; retry with a fresh snapshot to return the normal 409.
        const uniqueConflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if ((isSerializationFailure(error) || uniqueConflict) && attempt < 4) continue;
        throw error;
      }
    }
  }
  async prepareClosing(tx: Prisma.TransactionClient, dto: MonthlyClosingDto, ledger?: Awaited<ReturnType<typeof monthlyLedgerSnapshot>>) {
    const { end } = this.period(dto);
    const [openShift, newer] = await Promise.all([
      tx.cashShift.findFirst({ where: { archivedAt: null, closedAt: null, openedAt: { lt: end } }, select: { id: true } }),
      tx.monthlyFinancialClosing.findFirst({ where: { OR: [
        { year: { gt: dto.year } }, { year: dto.year, month: { gt: dto.month } },
      ] }, select: { id: true } }),
    ]);
    if (openShift) throw new ConflictException('Не закрыта кассовая смена. Закройте её перед закрытием месяца');
    if (newer) throw new ConflictException('Более поздний месяц уже закрыт');
    return this.calculate(tx, dto, ledger);
  }

  async closeInTransaction(tx: Prisma.TransactionClient, dto: ConfirmMonthlyClosingDto, closedById: string) {
    const { start, end } = this.period(dto);
    if (end.getTime() > DateTime.now().toMillis()) throw new BadRequestException('Закрыть можно только завершённый месяц по Москве');
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(6842026)::text`;
    const closed = await tx.monthlyFinancialClosing.findUnique({ where: { year_month: { year: dto.year, month: dto.month } } });
    if (closed) throw new ConflictException('Месяц уже закрыт. Остатки уже перенесены');
    if (await tx.lesson.count({ where: { status: 'SCHEDULED', startTime: { gte: start, lt: end } } })) {
      throw new ConflictException('Отметьте все занятия перед закрытием периода');
    }
    const { values, carrying } = await this.prepareClosing(tx, dto);
    const nextEnd = DateTime.fromJSDate(end, { zone }).endOf('month');
    const validUntil = DateTime.max(nextEnd, DateTime.now().setZone(zone).endOf('month')).toJSDate();
    await tx.membership.updateMany({ where: { id: { in: carrying.map(m => m.id) }, remainedLessons: { gt: 0 },
      deletedAt: null, cancelledAt: null, status: 'active', validUntil: { lt: validUntil } },
      data: { validUntil, validTo: validUntil, status: 'active' } });
    const result = await tx.monthlyFinancialClosing.create({ data: { ...values, closedById, status: 'CLOSED', notes: dto.notes?.trim() } });
    const next = DateTime.fromJSDate(end, { zone });
    const incomingLedger = { ...values.ledgerSnapshot, boardingRecognizedRevenue: '0.00', priorPeriodExpenses: '0.00',
      receiptsByMethod: [],
      cashboxes: values.ledgerSnapshot.cashboxes.map(row => ({ ...row, opening: row.closing, income: '0.00', expense: '0.00' })) };
    const balances = { ledgerSnapshot: incomingLedger, incomingCashBalance: values.cashBalanceCarriedOver,
      incomingAdvanceBalance: values.deferredRevenueCarriedOver, closingId: result.id };
    await tx.openingBalance.upsert({ where: { year_month: { year: next.year, month: next.month } },
      create: { year: next.year, month: next.month, ...balances }, update: balances });
    const openingBalance = await tx.openingBalance.findUnique({ where: { year_month: { year: dto.year, month: dto.month } } });
    const actor = await tx.user.findUnique({ where: { id: closedById }, select: { email: true } });
    return { ...this.report(result), closedByName: actor?.email ?? closedById, openingBalance, isClosed: true };
  }

}
