import { isAdministrativeRole } from '../auth/administrative-role';
import { closingChannels } from './closing-channels';
import { cashChannels, type CashChannel } from './payment-channels';
import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { DateTime } from 'luxon';
import type { AuthUser } from '../auth/auth.types';
import { isSerializationFailure } from '../common/serialization-failure';
import { PrismaService } from '../prisma/prisma.service';
import { CashboxDistributionDto, CashboxTransferDto, ResetCashDto, TransferMonthlyRevenueDto, WithdrawCashDto } from './dto/cash-management.dto';
import { MonthlyClosingDto } from './dto/monthly-closing.dto';
import { archivedCashboxBalances, cashboxBalances, cashboxChannelBalance, physicalCashBalances } from './cashbox-balances';
import { membershipReserve } from './membership-reserve';
import { cashShiftAt } from './cash-shift-boundary';
import { rethrowFinancialPeriod } from './financial-period-error';

const zone = 'Europe/Moscow';
const cashboxes = ['MAIN', 'BOARDING'] as const;
const methods = cashChannels;

async function withdrawalAmounts(tx: Prisma.TransactionClient, date: Date) {
  const [cash, reserve] = await Promise.all([cashboxBalances(tx, date), membershipReserve(tx, date)]);
  const balance = new Prisma.Decimal(cash.mainBalance).plus(cash.boardingBalance);
  return { balance, reserve, available: Prisma.Decimal.max(0, balance.minus(reserve)) };
}

function monthlyTransferKey(closingId: string, cashbox: string, method: string) {
  // The expense request ID reserves one transfer per closing and channel.
  const hash = createHash('sha256').update(`monthly-transfer:${closingId}:${cashbox}:${method}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

@Injectable()
export class CashManagementService {
  constructor(private readonly prisma: PrismaService) {}

  private authorize(user: AuthUser) {
    if (!isAdministrativeRole(user.role)) throw new ForbiddenException('Управление кассой доступно владельцу и администратору');
  }

  private async atomic<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try { return await this.prisma.$transaction(work, { isolationLevel: 'Serializable' }); }
      catch (error) { if (isSerializationFailure(error) && attempt < 4) continue; rethrowFinancialPeriod(error); }
    }
  }

  transfer(dto: CashboxTransferDto, user: AuthUser) {
    if (!isAdministrativeRole(user.role) && user.role !== Role.MANAGER) throw new ForbiddenException('Для перевода требуется доступ к кассе');
    if (dto.from === dto.to) throw new BadRequestException('Выберите разные кассы');
    const amount = new Prisma.Decimal(dto.amount);
    if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2 || amount.gt('9999999999.99'))
      throw new BadRequestException('Введите положительную сумму с точностью до копеек');
    const fingerprint = JSON.stringify([dto.from, dto.to, amount.toFixed(2), dto.comment.trim()]);
    return this.internalMovement(user, dto.requestId, 'CASHBOX_TRANSFER', fingerprint, async (tx, asOf) => {
      const balances = await physicalCashBalances(tx, asOf);
      if ((dto.from === 'MAIN' ? balances.main : balances.boarding).lt(amount))
        throw new BadRequestException('Недостаточно наличных в кассе отправителя');
      const boardingDelta = dto.to === 'BOARDING' ? amount : amount.negated();
      return { from: dto.from, to: dto.to, amount: amount.toFixed(2), boardingDelta: boardingDelta.toFixed(2), comment: dto.comment.trim() };
    });
  }

  distribute(dto: CashboxDistributionDto, user: AuthUser) {
    this.authorize(user);
    const main = new Prisma.Decimal(dto.main), boarding = new Prisma.Decimal(dto.boarding);
    if ([main, boarding].some(value => !value.isFinite() || value.lt(0) || value.decimalPlaces() > 2 || value.gt('9999999999.99')))
      throw new BadRequestException('Введите неотрицательные суммы с точностью до копеек');
    const fingerprint = JSON.stringify([main.toFixed(2), boarding.toFixed(2), dto.comment.trim()]);
    return this.internalMovement(user, dto.requestId, 'CASHBOX_INITIAL_DISTRIBUTION', fingerprint, async (tx, asOf) => {
      if (await tx.cashAuditLog.findFirst({ where: { action: 'CASHBOX_INITIAL_DISTRIBUTION' } }))
        throw new ConflictException('Первоначальное распределение уже проведено');
      const previous = await physicalCashBalances(tx, asOf);
      if (!main.plus(boarding).equals(previous.total)) throw new ConflictException('????? ?????Выберите разные кассы???? ? ??????? ????? ???????? ????????');
      return { beforeMain: previous.main.toFixed(2), beforeBoarding: previous.boarding.toFixed(2),
        main: main.toFixed(2), boarding: boarding.toFixed(2), boardingDelta: boarding.minus(previous.boarding).toFixed(2), comment: dto.comment.trim() };
    });
  }

  private internalMovement(user: AuthUser, requestId: string, action: string, fingerprint: string,
    movement: (tx: Prisma.TransactionClient, at: Date) => Promise<Prisma.InputJsonObject>) {
    return this.atomic(async tx => {
      // Serialize new internal movements with receipts, expenses and the audit ledger.
      await tx.$executeRaw`LOCK TABLE "Payment", "Expense", "CashAuditLog" IN EXCLUSIVE MODE`;
      const previous = await tx.cashAuditLog.findUnique({ where: { requestId } });
      if (previous) {
        if (previous.action !== action || previous.actorId !== user.id || (previous.details as Prisma.JsonObject).fingerprint !== fingerprint)
          throw new ConflictException('Ключ операции уже использован');
        return previous;
      }
      const at = new Date();
      await tx.$queryRaw`SELECT assert_financial_period_open(${at}::timestamptz)::text`;
      const details = await movement(tx, at);
      const shift = await cashShiftAt(tx, user.id, at);
      return tx.cashAuditLog.create({ data: { requestId, action, actorId: user.id, actorName: user.email,
        details: { ...details, fingerprint, effectiveAt: at.toISOString(), shiftId: shift?.id ?? null } } });
    });
  }

  reset(dto: ResetCashDto, user: AuthUser) {
    this.authorize(user);
    if (dto.confirmation !== 'RESET_CASH') throw new BadRequestException('Требуется подтверждение RESET_CASH');
    if (process.env.DEMO_MODE !== 'true') throw new ConflictException('Сброс рабочей кассы отключён. Для выручки за месяц используйте финансовый отчёт.');
    const requestId = dto.requestId ?? randomUUID();
    return this.atomic(async tx => {
      // Blocks concurrent writers for a consistent reset boundary, including legacy APIs.
      await tx.$executeRaw`LOCK TABLE "Payment", "Expense", "CashShift" IN EXCLUSIVE MODE`;
      const previous = await tx.cashAuditLog.findUnique({ where: { requestId } });
      if (previous && (previous.action !== 'RESET_CASH' || previous.actorId !== user.id)) throw new ConflictException('Ключ операции уже использован');
      if (!previous) {
        const now = new Date();
        // Archive rather than delete: preserve ledger, lesson, membership and payroll FKs/statuses.
        const payments = await tx.payment.updateMany({ where: { archivedAt: null }, data: { archivedAt: now } });
        const expenses = await tx.expense.updateMany({ where: { archivedAt: null }, data: { archivedAt: now } });
        await tx.cashShift.updateMany({ where: { archivedAt: null, closedAt: null }, data: { closedAt: now } });
        const shifts = await tx.cashShift.updateMany({ where: { archivedAt: null }, data: { archivedAt: now } });
        const actor = await tx.user.findUniqueOrThrow({ where: { id: user.id }, include: { staffProfile: true } });
        await tx.cashAuditLog.create({ data: { requestId, action: 'RESET_CASH', actorId: user.id,
          actorName: actor.staffProfile?.fullName || actor.email,
          details: { message: `Касса обнулена пользователем ${user.id}, ${actor.staffProfile?.fullName || actor.email}`,
            payments: payments.count, expenses: expenses.count, shifts: shifts.count },
        } });
      }
      return { success: true, message: 'Касса и история операций успешно обнулены', currentBalance: 0 };
    });
  }

  reconciliation(user: AuthUser) {
    this.authorize(user);
    return this.prisma.$transaction(async tx => {
      const lastReset = await tx.cashAuditLog.findFirst({ where: { action: 'RESET_CASH' }, orderBy: { createdAt: 'desc' },
        select: { createdAt: true, actorName: true } });
      return { lastReset, archived: lastReset ? await archivedCashboxBalances(tx) : [] };
    }, { isolationLevel: 'RepeatableRead' });
  }

  withdraw(dto: WithdrawCashDto, user: AuthUser) {
    this.authorize(user);
    if (!Number.isFinite(dto.amount) || dto.amount <= 0 || new Prisma.Decimal(dto.amount).decimalPlaces() > 2) throw new BadRequestException('Введите положительную сумму с точностью до копеек');
    const cashboxType = dto.cashboxType ?? 'MAIN';
    const paymentMethod = dto.paymentMethod === 'TRANSFER' ? 'CARD' : dto.paymentMethod ?? 'CASH';
    return this.atomic(async tx => {
      await tx.$executeRaw`LOCK TABLE "Payment", "Expense" IN EXCLUSIVE MODE`;
      const previous = await tx.expense.findUnique({ where: { requestId: dto.requestId } });
      if (previous) {
        if (!previous.isEncashment || previous.createdById !== user.id || !previous.amount.equals(dto.amount)
          || previous.cashboxType !== cashboxType || previous.paymentMethod !== paymentMethod) throw new ConflictException('Ключ операции уже использован');
        return previous;
      }
      const date = new Date();
      const balance = await cashboxChannelBalance(tx, cashboxType, paymentMethod, date);
      if (balance.lt(dto.amount)) throw new BadRequestException('Недостаточно средств на выбранном счёте кассы');
      const { available } = await withdrawalAmounts(tx, date);
      if (available.lt(dto.amount)) throw new BadRequestException(`С учётом резерва по абонементам доступно ${available.toFixed(2)} ₽`);
      const shift = await cashShiftAt(tx, user.id, date);
      const expense = await tx.expense.create({ data: { requestId: dto.requestId, amount: dto.amount, paymentMethod, cashboxType, date,
        category: 'OTHER', isEncashment: true, description: 'Передача выручки владельцу', createdById: user.id, shiftId: shift?.id } });
      await tx.cashAuditLog.create({ data: { requestId: dto.requestId, action: paymentMethod === 'CASH' ? 'WITHDRAW_CASH' : 'WITHDRAW_BANK', actorId: user.id, actorName: user.email,
        details: { expenseId: expense.id, cashboxType, paymentMethod, amount: new Prisma.Decimal(dto.amount).toFixed(2), balanceAfter: balance.minus(dto.amount).toFixed(2) } } });
      return expense;
    });
  }

  withdrawalPreview(user: AuthUser) {
    this.authorize(user);
    return this.prisma.$transaction(async tx => {
      const [amounts, trainers, staff] = await Promise.all([
        withdrawalAmounts(tx, new Date()),
        tx.trainerPayout.findMany({ where: { status: 'APPROVED', type: 'FINAL_SALARY' },
          select: { totalAmount: true, salaryAllocations: { select: { amount: true } } } }),
        tx.payrollCalculation.aggregate({ where: { isPaid: false, staff: { user: { trainerId: null } } }, _sum: { totalAmount: true } }),
      ]);
      const salaries = trainers.reduce((total, row) => {
        const paid = row.salaryAllocations.reduce((sum, allocation) => sum.plus(allocation.amount), new Prisma.Decimal(0));
        return total.plus(Prisma.Decimal.max(0, row.totalAmount.minus(paid)));
      }, new Prisma.Decimal(staff._sum.totalAmount ?? 0));
      return { ...amounts, salaries };
    }, { isolationLevel: 'RepeatableRead' });
  }

  private async monthlyTransferPlan(tx: Prisma.TransactionClient, { year, month }: MonthlyClosingDto, now: DateTime) {
    const next = DateTime.fromObject({ year, month, day: 1 }, { zone }).plus({ months: 1 });
    const closing = await tx.monthlyFinancialClosing.findUnique({ where: { year_month: { year, month } } });
    if (!closing) throw new ConflictException('Сначала закройте финансовый месяц');
    const boundary = next.toJSDate();
    const [laterClosing, lockedDays, transfers, recorded] = await Promise.all([
      tx.monthlyFinancialClosing.findFirst({ where: { OR: [{ year: { gt: year } }, { year, month: { gt: month } }] },
        orderBy: [{ year: 'desc' }, { month: 'desc' }], select: { year: true, month: true } }),
      tx.financialPeriodClosing.findMany({ where: { OR: [boundary, now.toJSDate()].map(at => ({ periodStart: { lte: at }, periodEnd: { gt: at } })) },
        select: { periodStart: true, periodEnd: true } }),
      tx.expense.groupBy({ by: ['cashboxType', 'paymentMethod'], where: { isEncashment: true, archivedAt: null, cancelledAt: null, date: { gte: boundary } }, _sum: { amount: true } }),
      tx.expense.findMany({ where: { requestId: { in: cashboxes.flatMap(box => methods.map(method => monthlyTransferKey(closing.id, box, method))) } },
        select: { requestId: true, amount: true } }),
    ]);
    // A later monthly report also locks every earlier opening balance.
    const lockedUntil = laterClosing && DateTime.fromObject({ ...laterClosing, day: 1 }, { zone }).plus({ months: 1 });
    const canPost = (at: DateTime) => at >= next && at <= now && (!lockedUntil || at >= lockedUntil)
      && !lockedDays.some(day => day.periodStart <= at.toJSDate() && at.toJSDate() < day.periodEnd);
    const date = canPost(next) ? next.toJSDate() : canPost(now) ? now.toJSDate() : null;
    const frozen = closingChannels(closing.ledgerSnapshot);
    const channels = cashboxes.flatMap(cashboxType => methods.map(paymentMethod => {
      const value = frozen.find(row => row.cashbox === cashboxType && row.method === paymentMethod)?.closing;
      const balance = value == null ? null : new Prisma.Decimal(value);
      // Some of the frozen balance may already have reached the owner through another transfer.
      const alreadyTransferred = transfers.find(row => row.cashboxType === cashboxType && row.paymentMethod === paymentMethod)?._sum.amount ?? 0;
      const key = monthlyTransferKey(closing.id, cashboxType, paymentMethod);
      return { cashboxType, paymentMethod, closing: balance?.toFixed(2) ?? null,
        remaining: balance === null ? null : Prisma.Decimal.max(0, balance.minus(alreadyTransferred)).toFixed(2),
        transferred: recorded.find(row => row.requestId === key)?.amount.toFixed(2) ?? null };
    }));
    return { closingId: closing.id, date, channels };
  }

  monthlyTransferStatus(dto: MonthlyClosingDto) {
    return this.prisma.$transaction(tx => this.monthlyTransferPlan(tx, dto, DateTime.now().setZone(zone)), { isolationLevel: 'RepeatableRead' });
  }

  transferMonthlyRevenue(dto: TransferMonthlyRevenueDto, user: AuthUser) {
    if (!isAdministrativeRole(user.role) && user.role !== Role.MANAGER) throw new ForbiddenException('Требуется доступ к управлению кассой');
    const fingerprint = JSON.stringify([dto.year, dto.month, dto.cashboxType, dto.changeToKeep ?? null, dto.transferBank, dto.cashAmount, dto.bankAmount,
      ...(dto.transferBankAccount === undefined && dto.bankAccountAmount === undefined ? [] : [dto.transferBankAccount, dto.bankAccountAmount])]);
    return this.atomic(async tx => {
      await tx.$executeRaw`LOCK TABLE "Payment", "Expense" IN EXCLUSIVE MODE`;
      const previous = await tx.cashAuditLog.findUnique({ where: { requestId: dto.requestId } });
      if (previous) {
        const details = previous.details;
        if (previous.action !== 'MONTHLY_REVENUE_TRANSFER' || previous.actorId !== user.id || !details
          || typeof details !== 'object' || Array.isArray(details) || details.fingerprint !== fingerprint) throw new ConflictException('Ключ операции уже использован');
        return details;
      }
      const now = DateTime.now().setZone(zone);
      const { closingId, date, channels } = await this.monthlyTransferPlan(tx, dto, now);
      if (!date) throw new ConflictException('Нет открытой даты для передачи выручки');
      const period = `${dto.year}-${String(dto.month).padStart(2, '0')}`;
      const entries: Array<{ expenseId: string; paymentMethod: CashChannel; amount: string }> = [];
      for (const channel of channels.filter(row => row.cashboxType === dto.cashboxType)) {
        const { cashboxType, paymentMethod, transferred, remaining } = channel;
        const keep = paymentMethod === 'CASH' ? dto.changeToKeep : (paymentMethod === 'CARD' ? dto.transferBank : dto.transferBankAccount) ? 0 : undefined;
        if (keep == null) continue;
        if (transferred !== null) throw new ConflictException('Передача по выбранному счёту уже оформлена');
        if (remaining === null) throw new ConflictException('В снимке закрытия нет разбивки по выбранному счёту');
        const amount = new Prisma.Decimal(remaining).minus(keep);
        if (amount.lte(0)) throw new BadRequestException('Сумма к передаче должна быть больше нуля с учётом размена');
        const confirmed = paymentMethod === 'CASH' ? dto.cashAmount : paymentMethod === 'CARD' ? dto.bankAmount : dto.bankAccountAmount;
        if (confirmed === undefined || !amount.equals(confirmed)) throw new ConflictException('Сумма к передаче изменилась. Обновите сверку и проверьте остатки');
        if ((await cashboxChannelBalance(tx, cashboxType, paymentMethod, now.toJSDate())).lt(amount))
          throw new BadRequestException('Текущий остаток на выбранном счёте меньше суммы к передаче');
        const expense = await tx.expense.create({ data: { requestId: monthlyTransferKey(closingId, cashboxType, paymentMethod),
          cashboxType, paymentMethod, amount, date, category: 'OTHER', isEncashment: true,
          description: `Передача выручки владельцу за ${period}`, createdById: user.id } });
        entries.push({ expenseId: expense.id, paymentMethod, amount: amount.toFixed(2) });
      }
      if (!entries.length) throw new BadRequestException('Выберите канал для передачи');
      const details = { closingId, period, date: date.toISOString(), cashboxType: dto.cashboxType, fingerprint, entries };
      await tx.cashAuditLog.create({ data: { requestId: dto.requestId, action: 'MONTHLY_REVENUE_TRANSFER', actorId: user.id, actorName: user.email, details } });
      return details;
    });
  }
}
