import { cashInternalMovements } from './cash-adjustments';
import { closingChannels } from './closing-channels';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { isSerializationFailure } from '../common/serialization-failure';
import { PeriodClosingDto } from './dto/period-closing.dto';
import { MonthlyClosingService } from './monthly-closing.service';
import { cashboxClosingChannels, monthlyLedgerSnapshot } from './monthly-ledger-snapshot';
import { recognizedLessonDelta } from './recognized-lessons';

const zone = 'Europe/Moscow';
export function closingRange(dto: PeriodClosingDto) {
  const value = dto.type === 'MONTH' ? `${dto.month}-01` : dto.date;
  const start = value ? DateTime.fromISO(value, { zone }).startOf('day') : DateTime.invalid('missing');
  if (!start.isValid || start.year < 2000) throw new BadRequestException('Укажите корректную дату периода');
  return { start, end: dto.type === 'MONTH' ? start.plus({ months: 1 }) : start.plus({ days: 1 }) };
}
type CashMovement = { cashbox: 'MAIN' | 'BOARDING'; opening: Prisma.Decimal; income: Prisma.Decimal; expense: Prisma.Decimal; oneOff: Prisma.Decimal; memberships: Prisma.Decimal; other: Prisma.Decimal; internal: Prisma.Decimal };

@Injectable()
export class PeriodClosingService {
  constructor(private readonly prisma: PrismaService, private readonly monthly: MonthlyClosingService) {}
  private async calculate(tx: Prisma.TransactionClient, dto: PeriodClosingDto) {
    const { start, end } = closingRange(dto);
    const saved = await tx.financialPeriodClosing.findUnique({ where: { type_periodStart: { type: dto.type, periodStart: start.toJSDate() } } });
    if (saved) {
      const snapshot = saved.snapshot as Prisma.JsonObject;
      const channels = closingChannels(snapshot?.ledgerSnapshot ?? null);
      const month = dto.type === 'MONTH' && snapshot.recognizedRevenue === undefined
        ? await tx.monthlyFinancialClosing.findUnique({ where: { year_month: { year: start.year, month: start.month } } }) : null;
      return { ...snapshot, ...(month ? { recognizedRevenue: month.recognizedRevenue.toFixed(2) } : {}),
        cashChannels: channels.length ? channels : closingChannels(snapshot),
        isClosed: true, closedAt: saved.closedAt.toISOString(), closedById: saved.closedById };
    }
    const monthlyClosed = await tx.monthlyFinancialClosing.findUnique({ where: { year_month: { year: start.year, month: start.month } } });
    if (monthlyClosed && dto.type === 'MONTH') {
      const channels = closingChannels(monthlyClosed.ledgerSnapshot);
      const advanceRows = Array.isArray(monthlyClosed.membershipsAdvanceRows)
        ? monthlyClosed.membershipsAdvanceRows.map(row => row as Prisma.JsonObject) : [];
      return { type: dto.type, periodStart: start.toISO()!, periodEnd: end.toISO()!, isClosed: true,
        closedAt: monthlyClosed.closedAt.toISOString(), closedById: monthlyClosed.closedById,
        ledgerSnapshot: monthlyClosed.ledgerSnapshot, cashChannels: channels,
        cashboxes: ['MAIN', 'BOARDING'].map(cashbox => {
          const sum = (field: 'opening' | 'income' | 'expense' | 'internal' | 'closing') => channels.filter(r => r.cashbox === cashbox).reduce((n, r) => n.plus(String(r[field] ?? 0)), new Prisma.Decimal(0)).toFixed(2);
          return { cashbox, opening: sum('opening'), income: sum('income'), expense: sum('expense'), internal: sum('internal'), closing: sum('closing'), oneOff: '0.00', memberships: '0.00', other: '0.00' };
        }),
        recognizedRevenue: monthlyClosed.recognizedRevenue.toFixed(2),
        memberships: { remainingMemberships: monthlyClosed.activeMembershipsCarriedOver,
          remainingLessons: advanceRows.reduce((n, row) => n + Number(row.remainingLessons ?? 0), 0),
          deferred: monthlyClosed.deferredRevenueCarriedOver.toFixed(2) },
        warnings: channels.length ? [] : ['Старый отчёт не содержит разбивки по счетам. Используйте сохранённый месячный отчёт.'], pendingLessons: 0 };
    }
    const boxes = await tx.$queryRaw<CashMovement[]>`
      WITH movements AS (
        SELECT CASE WHEN p."boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS cashbox,
          COALESCE(p."paidAt", p."createdAt") AS at, COALESCE(p."netAmount", p.amount) AS income, 0::numeric AS expense,
          CASE WHEN p."membershipId" IS NOT NULL THEN 'memberships' WHEN p."serviceId" IS NOT NULL OR p."bookingId" IS NOT NULL THEN 'oneOff' ELSE 'other' END AS kind, 0::numeric AS internal
        FROM "Payment" p WHERE p.status = 'PAID' AND p."archivedAt" IS NULL
        UNION ALL
        SELECT CASE WHEN p."boardingContractId" IS NULL THEN e."cashboxType"::text ELSE 'BOARDING' END, e.date, 0, e.amount, 'other', 0::numeric
        FROM "Expense" e LEFT JOIN "Payment" p ON p.id = e."refundPaymentId"
        WHERE e."archivedAt" IS NULL AND e."cancelledAt" IS NULL
        UNION ALL SELECT cashbox, at, 0, 0, 'internal', amount FROM (${cashInternalMovements}) internal_movements
      ) SELECT b.cashbox,
        COALESCE(SUM(m.income-m.expense+m.internal) FILTER (WHERE m.at < ${start.toJSDate()}),0) AS opening,
        COALESCE(SUM(m.income) FILTER (WHERE m.at >= ${start.toJSDate()}),0) AS income,
        COALESCE(SUM(m.expense) FILTER (WHERE m.at >= ${start.toJSDate()}),0) AS expense,
        COALESCE(SUM(m.income) FILTER (WHERE m.at >= ${start.toJSDate()} AND kind='oneOff'),0) AS "oneOff",
        COALESCE(SUM(m.income) FILTER (WHERE m.at >= ${start.toJSDate()} AND kind='memberships'),0) AS memberships,
        COALESCE(SUM(m.income) FILTER (WHERE m.at >= ${start.toJSDate()} AND kind='other'),0) AS other,
        COALESCE(SUM(m.internal) FILTER (WHERE m.at >= ${start.toJSDate()}),0) AS internal
      FROM (VALUES ('MAIN'),('BOARDING')) b(cashbox) LEFT JOIN movements m ON m.cashbox=b.cashbox AND m.at < ${end.toJSDate()}
      GROUP BY b.cashbox ORDER BY b.cashbox DESC`;
    const [revenue, memberships, pending, totalRevenue, ledger] = await Promise.all([
      tx.revenueRecognition.aggregate({ where: { membershipId: { not: null }, recognizedAt: { gte: start.toJSDate(), lt: end.toJSDate() } }, _sum: { amount: true } }),
      // Historical carry: reconstruct from sales and immutable recognition up to the period boundary.
      tx.membership.findMany({ where: { type: 'fixed_lessons', createdAt: { lt: end.toJSDate() },
        AND: [{ OR: [{ cancelledAt: null }, { cancelledAt: { gte: end.toJSDate() } }] }, { OR: [{ deletedAt: null }, { deletedAt: { gte: end.toJSDate() } }] }],
        payments: { some: { status: 'PAID', OR: [{ paidAt: { lt: end.toJSDate() } }, { paidAt: null, createdAt: { lt: end.toJSDate() } }] } } },
        select: { id: true, totalPrice: true, totalLessons: true, revenueRecognitions: { where: { recognizedAt: { lt: end.toJSDate() } }, select: { type: true, amount: true } } } }),
      tx.lesson.count({ where: { status: 'SCHEDULED', startTime: { gte: start.toJSDate(), lt: end.toJSDate() } } }),
      dto.type === 'MONTH' ? tx.revenueRecognition.aggregate({ where: { recognizedAt: { gte: start.toJSDate(), lt: end.toJSDate() } }, _sum: { amount: true } }) : null,
      dto.type === 'MONTH' ? monthlyLedgerSnapshot(tx, start.toJSDate(), end.toJSDate()) : null,
    ]);
    let remainingLessons = 0, remainingMemberships = 0, deferred = new Prisma.Decimal(0);
    for (const m of memberships) {
      if (m.totalPrice == null) throw new ConflictException('Есть абонементы без стоимости. Заполните стоимость перед закрытием');
      const used = m.revenueRecognitions.reduce((n, row) => n + recognizedLessonDelta(row.type), 0);
      const remaining = Math.max(0, m.totalLessons - used);
      if (remaining === 0) continue;
      remainingLessons += remaining;
      remainingMemberships++;
      const recognized = m.revenueRecognitions.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0));
      deferred = deferred.plus(Prisma.Decimal.max(0, m.totalPrice.minus(recognized)));
    }
    if (ledger) {
      remainingMemberships += ledger.depositAdvances.length;
      deferred = ledger.depositAdvances.reduce((sum, deposit) => sum.plus(deposit.balance), deferred);
    }
    return { type: dto.type, periodStart: start.toISO()!, periodEnd: end.toISO()!, isClosed: !!monthlyClosed,
      ledgerSnapshot: ledger ?? { cashboxes: await cashboxClosingChannels(tx, start.toJSDate(), end.toJSDate()) },
      ...(ledger ? { recognizedRevenue: (totalRevenue?._sum.amount ?? new Prisma.Decimal(0)).plus(ledger.boardingRecognizedRevenue).toFixed(2) } : {}),
      cashboxes: boxes.map(row => ({ cashbox: row.cashbox, opening: row.opening.toFixed(2), income: row.income.toFixed(2), expense: row.expense.toFixed(2),
        internal: new Prisma.Decimal(row.internal ?? 0).toFixed(2), closing: row.opening.plus(row.income).minus(row.expense).plus(row.internal ?? 0).toFixed(2), oneOff: row.oneOff.toFixed(2), memberships: row.memberships.toFixed(2), other: row.other.toFixed(2) })),
      memberships: { recognizedRevenue: (revenue._sum.amount ?? new Prisma.Decimal(0)).toFixed(2), remainingMemberships, remainingLessons, deferred: deferred.toFixed(2) },
      warnings: pending ? [`Не отмечены занятия: ${pending} шт. Проверьте их перед закрытием.`] : [], pendingLessons: pending };
  }
  preview(dto: PeriodClosingDto) {
    const { start, end } = closingRange(dto);
    return this.prisma.$transaction(async tx => {
      const snapshot = await this.calculate(tx, dto);
      if (snapshot.isClosed) return snapshot;

      const now = DateTime.now().setZone(zone);
      if (end > now) {
        const lastMonth = now.minus({ months: 1 }).setLocale('ru').toFormat('LLLL yyyy');
        return { ...snapshot, blockingReason: dto.type === 'MONTH'
          ? `Выберите завершённый месяц — ${lastMonth}`
          : 'Выберите завершённый день по Москве' };
      }

      if (dto.type === 'MONTH' && !snapshot.pendingLessons) {
        try {
          await this.monthly.prepareClosing(tx, { year: start.year, month: start.month }, snapshot.ledgerSnapshot as Awaited<ReturnType<typeof monthlyLedgerSnapshot>>);
        } catch (error) {
          if (!(error instanceof ConflictException)) throw error;
          return { ...snapshot, blockingReason: error.message };
        }
      }
      return snapshot;
    }, { isolationLevel: 'RepeatableRead' });
  }
  async close(dto: PeriodClosingDto, actor: { id: string; email: string }) {
    const { start, end } = closingRange(dto);
    if (end > DateTime.now().setZone(zone)) throw new BadRequestException('Закрыть можно только завершённый день или месяц по Москве');
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(async tx => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(6842026)::text`;
          const snapshot = await this.calculate(tx, dto);
          if (snapshot.isClosed) throw new ConflictException('Период уже закрыт');
          if (Number(snapshot.pendingLessons) > 0) throw new ConflictException('Отметьте все занятия перед закрытием периода');
          if (dto.type === 'MONTH') await this.monthly.closeInTransaction(tx, { year: start.year, month: start.month }, actor.id);
          else await tx.cashShift.updateMany({ where: { archivedAt: null, closedAt: null, openedAt: { lt: end.toJSDate() } }, data: { closedAt: end.toJSDate() } });
          const json = JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonObject;
          const row = await tx.financialPeriodClosing.create({ data: { type: dto.type, periodStart: start.toJSDate(), periodEnd: end.toJSDate(), snapshot: json, closedById: actor.id } });
          await tx.cashAuditLog.create({ data: { requestId: randomUUID(), action: 'FINANCIAL_PERIOD_CLOSED', actorId: actor.id, actorName: actor.email,
            details: { closingId: row.id, type: dto.type, periodStart: start.toISO(), periodEnd: end.toISO(), snapshot: json } } });
          return { ...snapshot, isClosed: true, closedAt: row.closedAt.toISOString(), closedById: actor.id };
        }, { isolationLevel: 'Serializable', timeout: 20000 });
      } catch (error) {
        if (isSerializationFailure(error) && attempt < 4) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Период уже закрыт');
        throw error;
      }
    }
  }
}
