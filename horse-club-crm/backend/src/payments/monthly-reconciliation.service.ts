import { assertCashFunds } from './cashbox-balances';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { isSerializationFailure } from '../common/serialization-failure';
import { PrismaService } from '../prisma/prisma.service';
import { cashReceiptsByMethod } from './cashbox-balances';
import { cashboxClosingChannels } from './monthly-ledger-snapshot';
import { closingChannels } from './closing-channels';
import { ConfirmCashAdjustmentDto, MonthlyClosingDto, MonthlyExpenseDetailsDto, SaveMonthlyReconciliationDto } from './dto/monthly-closing.dto';
import { membershipReserve } from './membership-reserve';
import { cashResetActions } from './cash-adjustments';

const action = 'MONTHLY_CASH_RECONCILED';
const sum = (values: string[]) => values.reduce((total, value) => total.plus(value), new Prisma.Decimal(0)).toFixed(2);
const balanceKey = ({ cashbox, method }: { cashbox: string; method: string }) => `${cashbox}:${method}`;
type SavedDetails = { period: string; balances: { cashbox: string; method: string; actual: string }[] };

@Injectable()
export class MonthlyReconciliationService {
  constructor(private readonly prisma: PrismaService) {}

  private period({ year, month }: MonthlyClosingDto) {
    const start = DateTime.fromObject({ year, month, day: 1 }, { zone: 'Europe/Moscow' });
    const now = DateTime.now().setZone('Europe/Moscow');
    if (!start.isValid || start > now) throw new BadRequestException('Укажите текущий или прошедший месяц');
    const end = start.plus({ months: 1 });
    return { start: start.toJSDate(), end: DateTime.min(end, now).toJSDate(), complete: end <= now, period: start.toFormat('yyyy-MM') };
  }

  report(dto: MonthlyClosingDto) {
    const { start, end, complete, period } = this.period(dto);
    return this.prisma.$transaction(async tx => {
      const [balances, receipts, expenses, reserve, reconciliation, oldClosing, reset] = await Promise.all([
        cashboxClosingChannels(tx, start, end),
        cashReceiptsByMethod(tx, start, end),
        tx.expense.groupBy({ by: ['category', 'operationType'], where: { date: { gte: start, lt: end },
          cancelledAt: null, archivedAt: null, isEncashment: false }, orderBy: { category: 'asc' }, _sum: { amount: true } }),
        membershipReserve(tx, end),
        tx.cashAuditLog.findFirst({ where: { action, details: { path: ['period'], equals: period } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, actorName: true, createdAt: true, details: true } }),
        tx.monthlyFinancialClosing.findUnique({ where: { year_month: { year: dto.year, month: dto.month } },
          select: { closedAt: true, ledgerSnapshot: true } }),
        tx.cashAuditLog.findFirst({ where: { action: { in: cashResetActions } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      ]);
      const revenue = (cashbox: string) => sum(receipts.filter(row => row.cashbox === cashbox).map(row => row.gross));
      const fees = sum(receipts.map(row => row.fee));
      const byCategory = new Map<string, Prisma.Decimal>();
      for (const row of expenses) {
        const category = row.operationType === 'REFUND' ? 'REFUND' : row.category;
        const current = byCategory.get(category) ?? new Prisma.Decimal(0);
        byCategory.set(category, current.plus(row._sum.amount ?? 0));
      }
      return { complete, balances, revenue: { main: revenue('MAIN'), boarding: revenue('BOARDING') },
        expenses: [...Array.from(byCategory, ([category, amount]) => ({ category, amount: amount.toFixed(2) })),
        ...(fees === '0.00' ? [] : [{ category: 'ACQUIRING', amount: fees }])],
        membershipReserve: reserve.toFixed(2), reconciliation: reconciliation && (!reset || reconciliation.createdAt >= reset.createdAt) ? reconciliation : null,
        historical: oldClosing && { at: oldClosing.closedAt, balances: closingChannels(oldClosing.ledgerSnapshot) } };
    }, { isolationLevel: 'RepeatableRead' });
  }

  expenseDetails(dto: MonthlyExpenseDetailsDto) {
    const { start, end } = this.period(dto);
    const pagination = { skip: (dto.page - 1) * 10, take: 10 };
    return this.prisma.$transaction(async tx => {
      if (dto.category === 'ACQUIRING') {
        const where = { archivedAt: null, status: 'PAID', operationType: 'INCOME', acquiringFee: { gt: 0 },
          OR: [{ paidAt: { gte: start, lt: end } }, { paidAt: null, createdAt: { gte: start, lt: end } }] } satisfies Prisma.PaymentWhereInput;
        const [payments, total] = await Promise.all([
          tx.payment.findMany({ where, ...pagination, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
            select: { id: true, acquiringFee: true, paidAt: true, createdAt: true, boardingContractId: true, method: true } }),
          tx.payment.count({ where }),
        ]);
        return { total, data: payments.map(row => ({ id: row.id, description: 'Комиссия по оплате',
          date: row.paidAt ?? row.createdAt, amount: row.acquiringFee, cashbox: row.boardingContractId ? 'BOARDING' : 'MAIN', method: row.method })) };
      }
      const where = { archivedAt: null, cancelledAt: null, isEncashment: false, date: { gte: start, lt: end },
        ...(dto.category === 'REFUND' ? { operationType: 'REFUND' as const } : { operationType: 'EXPENSE' as const, category: dto.category }) };
      const [expenses, total] = await Promise.all([
        tx.expense.findMany({ where, ...pagination, orderBy: [{ date: 'desc' }, { id: 'desc' }], select: { id: true, description: true,
          amount: true, date: true, cashboxType: true, paymentMethod: true, refundPayment: { select: { boardingContractId: true } } } }),
        tx.expense.count({ where }),
      ]);
      return { total, data: expenses.map(row => ({ id: row.id, description: row.description, date: row.date,
        amount: row.amount, cashbox: row.refundPayment?.boardingContractId ? 'BOARDING' : row.cashboxType, method: row.paymentMethod })) };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async save(dto: SaveMonthlyReconciliationDto, actor: { id: string; email: string }) {
    const { start, end, complete, period } = this.period(dto);
    if (!complete) throw new BadRequestException('Сверку можно сохранить после окончания месяца');
    const amounts = new Map(dto.balances.map(row => [balanceKey(row), new Prisma.Decimal(row.actual).toFixed(2)]));
    if (amounts.size !== 6) throw new BadRequestException('Заполните остатки по всем счетам обеих касс');
    const notes = dto.notes?.trim() || null;
    const fingerprint = JSON.stringify([period, [...amounts].sort(), notes]);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(async tx => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(6842026)::text`;
          const previous = await tx.cashAuditLog.findUnique({ where: { requestId: dto.requestId } });
          if (previous) {
            const details = previous.details as Prisma.JsonObject | null;
            if (previous.action !== action || previous.actorId !== actor.id || details?.fingerprint !== fingerprint)
              throw new ConflictException('Ключ операции уже использован для другой сверки');
            return previous;
          }
          const balances = (await cashboxClosingChannels(tx, start, end)).filter(row => row.method !== 'UNSPECIFIED').map(row => {
            const actual = amounts.get(balanceKey(row));
            if (actual === undefined) throw new BadRequestException('Заполните остатки по всем счетам обеих касс');
            return { cashbox: row.cashbox, method: row.method, expected: row.closing, actual };
          });
          return tx.cashAuditLog.create({ data: { requestId: dto.requestId, action, actorId: actor.id, actorName: actor.email,
            details: { period, fingerprint, notes, balances } } });
        }, { isolationLevel: 'Serializable' });
      } catch (error) {
        if (isSerializationFailure(error) && attempt < 4) continue;
        throw error;
      }
    }
  }

  async adjust(dto: ConfirmCashAdjustmentDto, actor: { id: string; email: string }) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(async tx => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(6842026)::text`;
          const record = await tx.cashAuditLog.findUnique({ where: { id: dto.reconciliationId } });
          if (record?.action !== action) throw new NotFoundException('Сверка не найдена');
          const reset = await tx.cashAuditLog.findFirst({ where: { action: { in: cashResetActions }, createdAt: { gt: record.createdAt } } });
          if (reset) throw new ConflictException('Сверка относится к архиву кассы');
          const { period, balances } = record.details as unknown as SavedDetails;
          const latest = await tx.cashAuditLog.findFirst({ where: { action, details: { path: ['period'], equals: period } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
          if (latest?.id !== record.id) throw new ConflictException('Сверка обновилась. Проверьте последние остатки');
          const target = balances.find(row => balanceKey(row) === balanceKey(dto));
          if (!target) throw new NotFoundException('Счёт в сверке не найден');
          const [year, month] = period.split('-').map(Number);
          const { start, end } = this.period({ year, month });
          const current = (await cashboxClosingChannels(tx, start, end)).find(row => balanceKey(row) === balanceKey(dto));
          if (!current) throw new NotFoundException('Счёт не найден');
          const reason = dto.reason.trim();
          const amount = new Prisma.Decimal(target.actual).minus(current.closing);
          if (amount.isZero()) return { adjusted: false };
          if (current.closing !== dto.expected) throw new ConflictException('Остаток изменился. Обновите сводку перед корректировкой');
          if (dto.method === 'CASH' && amount.lt(0)) await assertCashFunds(tx, dto.cashbox, amount.negated());
          await tx.cashAuditLog.create({ data: { requestId: randomUUID(), action: 'CASH_RECONCILIATION_ADJUSTMENT',
            actorId: actor.id, actorName: actor.email, details: { period, reconciliationId: record.id,
              cashbox: dto.cashbox, method: dto.method, amount: amount.toFixed(2), reason, before: current.closing, after: target.actual,
              effectiveAt: new Date(end.getTime() - 1).toISOString() } } });
          return { adjusted: true };
        }, { isolationLevel: 'Serializable' });
      } catch (error) {
        if (isSerializationFailure(error) && attempt < 4) continue;
        throw error;
      }
    }
  }
}
