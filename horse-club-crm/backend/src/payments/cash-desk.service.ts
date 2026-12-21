import { physicalCashBalances } from './cashbox-balances';
import { isAdministrativeRole } from '../auth/administrative-role';
import { receiptAmounts } from './payment-channels';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isSerializationFailure } from '../common/serialization-failure';
import { CashDeskPaymentDto, CashSummaryQueryDto, OpenCashShiftDto } from './dto/cash-desk.dto';
import { calculateCashChange } from './cash-desk.math';
import { paymentTurnover } from './payment-turnover';
import { defaultModuleAccess } from '../settings/module-access.service';
import { money, paymentStatus } from '../lessons/lesson-finance';
import { rethrowFinancialPeriod } from './financial-period-error';
import { isAccrualPeriodClosed } from './payroll-period';

const include = {
  client: { select: { id: true, name: true, firstName: true, lastName: true, phone: true } },
  cashier: { select: { id: true, email: true } }, service: true,
  booking: { include: { lesson: { include: { service: true } } } },
  membership: { include: { pricingPlan: true } },
} satisfies Prisma.PaymentInclude;

@Injectable()
export class CashDeskService {
  constructor(private readonly prisma: PrismaService) {}

  private async atomic<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try { return await this.prisma.$transaction(work, { isolationLevel: 'Serializable' }); }
      catch (error) { if ((isSerializationFailure(error) || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) && attempt < 4) continue; rethrowFinancialPeriod(error); }
    }
  }

  async pay(dto: CashDeskPaymentDto, cashierId: string) {
    dto = { ...dto, cashGiven: dto.cashGiven ?? undefined };
    if (dto.bookingId && dto.membershipId) throw new BadRequestException('Выберите занятие или абонемент');
    if (dto.method !== 'CASH' && dto.cashGiven !== undefined) throw new BadRequestException('Внесённые наличные доступны только при оплате наличными');
    if (dto.lessonCost != null && !dto.bookingId) throw new BadRequestException('Стоимость можно изменить только для занятия');
    const requestId = dto.requestId ?? randomUUID();
    const change = calculateCashChange(dto.amount, dto.cashGiven);
    return this.atomic(async tx => {
      // Serialize retries by operation key; a lost HTTP response must not produce a second receipt.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${requestId}, 0))::text`;
      const previous = await tx.payment.findUnique({ where: { requestId }, include });
      if (previous) {
        if (previous.cashierId !== cashierId || previous.clientId !== dto.clientId || !previous.amount.equals(dto.amount)
          || previous.method !== dto.method || previous.bookingId !== (dto.bookingId ?? null)
          || previous.membershipId !== (dto.membershipId ?? null) || previous.serviceId !== (dto.serviceId ?? null)
          || previous.serviceType !== (dto.serviceType ?? null) || previous.notes !== (dto.notes?.trim() || null)
          || (previous.cashGiven?.toString() ?? null) !== (dto.cashGiven === undefined ? null : new Prisma.Decimal(dto.cashGiven).toString())) {
          throw new ConflictException('Этот ключ операции уже использован для другого платежа');
        }
        if (dto.lessonCost != null) {
          const audit = await tx.cashAuditLog.findUnique({ where: { requestId } });
          if (!audit || typeof audit.details !== 'object' || Array.isArray(audit.details) || audit.details === null
            || audit.details.lessonCost !== String(dto.lessonCost)) throw new ConflictException('Этот ключ операции уже использован с другой стоимостью');
        }
        return previous;
      }
      const paidAt = new Date();
      await tx.$queryRaw`SELECT assert_financial_period_open(${paidAt}::timestamptz)::text`;
      if (!await tx.client.findUnique({ where: { id: dto.clientId } })) throw new NotFoundException('Клиент не найден');
      if (dto.serviceId && !await tx.service.findUnique({ where: { id: dto.serviceId } })) throw new NotFoundException('Услуга не найдена');
      let pendingId: string | undefined;
      let frozenBooking = false;
      let lessonSettlement: { lessonId: string; outstanding: Prisma.Decimal; finalPaid: Prisma.Decimal } | undefined;
      if (dto.bookingId) {
        const booking = await tx.booking.findUnique({ where: { id: dto.bookingId }, include: { transactions: true, payments: { where: { status: 'PAID' } } } });
        if (!booking || booking.clientId !== dto.clientId) throw new BadRequestException('Занятие не принадлежит клиенту');
        frozenBooking = await isAccrualPeriodClosed(tx, booking.startTime, booking.startTime);
        if (frozenBooking && dto.lessonCost != null) {
          await tx.$queryRaw`SELECT assert_financial_period_open(${booking.startTime}::timestamptz)::text`;
        }
        if (dto.lessonCost != null && !booking.lessonId) throw new BadRequestException('Изменение стоимости доступно только для занятия расписания');
        if (booking.isPaid || (!booking.lessonId && await tx.payment.count({ where: { bookingId: booking.id, status: 'PAID' } }))) throw new ConflictException('Занятие уже оплачено');
        if (booking.lessonId) {
          if (booking.membershipId) throw new ConflictException('Занятие оплачивается абонементом');
          const paid = Prisma.Decimal.max(new Prisma.Decimal(booking.prepaymentAmount).plus(booking.finalPaymentAmount),
            booking.payments.reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0)));
          if (dto.lessonCost != null) {
            const user = await tx.user.findUniqueOrThrow({ where: { id: cashierId }, select: { role: true, email: true } });
            if (!isAdministrativeRole(user.role)) {
              const permission = await tx.roleModulePermission.findUnique({ where: { role_module: { role: user.role, module: 'SCHEDULE' } } });
              if ((permission?.accessLevel ?? defaultModuleAccess(user.role, 'SCHEDULE')) !== 'FULL') throw new ForbiddenException('Для изменения стоимости нужен полный доступ к расписанию');
            }
            const lesson = await tx.lesson.findUnique({ where: { id: booking.lessonId }, select: { status: true, deletedAt: true, cancelledAt: true, _count: { select: { bookings: true } } } });
            if (!lesson || lesson.deletedAt || lesson.cancelledAt || lesson.status === 'CANCELLED') throw new ConflictException('Занятие отменено');
            if (lesson._count.bookings !== 1) throw new ConflictException('Изменение стоимости доступно для занятия с одним плательщиком');
            const cost = money(dto.lessonCost);
            if (paid.gt(0) || booking.payments.length) throw new ConflictException('Стоимость можно изменить только до приёма оплаты');
            if (!cost.equals(dto.amount)) throw new BadRequestException('Разовое занятие нужно оплатить полностью на указанную стоимость');
            await tx.cashAuditLog.create({ data: { requestId, action: 'LESSON_ONE_OFF_PAYMENT', actorId: cashierId, actorName: user.email,
              details: { bookingId: booking.id, lessonId: booking.lessonId, previousCost: booking.costAmount.toString(), lessonCost: String(dto.lessonCost) } } });
            // The database trigger appends the revenue adjustment for completed lessons.
            await tx.booking.update({ where: { id: booking.id }, data: { costAmount: cost, financialActorId: cashierId } });
            booking.costAmount = cost;
          }
          const remaining = booking.costAmount.minus(paid);
          if (remaining.lte(0)) throw new ConflictException('Занятие уже оплачено');
          if (new Prisma.Decimal(dto.amount).gt(remaining)) throw new BadRequestException('Сумма превышает остаток за занятие');
          lessonSettlement = { lessonId: booking.lessonId, outstanding: remaining.minus(dto.amount), finalPaid: paid.minus(booking.prepaymentAmount).plus(dto.amount) };
        }
        if (booking.status.startsWith('cancelled') || booking.status === 'penalty_cancellation') throw new ConflictException('Занятие отменено');
        if (booking.transactions.some(row => row.membershipId && row.transactionType === 'usage')) throw new ConflictException('Занятие уже списано с абонемента');
        pendingId = (await tx.payment.findFirst({ where: { bookingId: booking.id, status: 'PENDING', archivedAt: null }, orderBy: { createdAt: 'asc' } }))?.id;
      }
      if (dto.membershipId) {
        const membership = await tx.membership.findUnique({ where: { id: dto.membershipId } });
        if (!membership || membership.clientId !== dto.clientId) throw new BadRequestException('Абонемент не принадлежит клиенту');
        if (membership.deletedAt || membership.status === 'frozen' || (membership.totalLessons > 0 ? membership.validUntil : membership.validTo) < new Date()) throw new ConflictException('Абонемент заморожен или истёк');
        pendingId = (await tx.payment.findFirst({ where: { membershipId: membership.id, status: 'PENDING', archivedAt: null }, orderBy: { createdAt: 'asc' } }))?.id;
        if (membership.type === 'fixed_lessons') {
          if (await tx.payment.count({ where: { membershipId: membership.id, status: 'PAID' } })) throw new ConflictException('Абонемент уже оплачен');
          // Issuance already credits lesson units; accepting money must not credit them a second time.
          await tx.membership.update({ where: { id: membership.id }, data: { status: 'active' } });
        } else {
          await tx.membership.update({ where: { id: membership.id }, data: {
            remainingUnits: { increment: dto.amount }, initialUnits: { increment: dto.amount }, status: 'active',
          } });
        }
      }
      const shift = await tx.cashShift.findFirst({ where: { cashierId, archivedAt: null, closedAt: null } });
      const settlement = await receiptAmounts(tx, dto.method, dto.amount);
      const data = {
        clientId: dto.clientId, bookingId: dto.bookingId ?? null, membershipId: dto.membershipId ?? null,
        amount: new Prisma.Decimal(dto.amount), method: dto.method, ...settlement,
        cashGiven: dto.cashGiven === undefined ? null : new Prisma.Decimal(dto.cashGiven),
        cashChange: change, cashierId, shiftId: shift?.id ?? null, serviceId: dto.serviceId ?? null, serviceType: dto.serviceType ?? null,
        notes: dto.notes?.trim() || null, description: dto.notes?.trim() || null, requestId,
        status: 'PAID' as const, paidAt,
      };
      const payment = pendingId && !lessonSettlement && !frozenBooking
        ? await tx.payment.update({ where: { id: pendingId }, data, include })
        : await tx.payment.create({ data, include });
      await tx.ledgerTransaction.create({ data: {
        clientId: dto.clientId, bookingId: dto.bookingId, membershipId: dto.membershipId,
        cashDeskPaymentId: payment.id, transactionType: 'purchase', amount: data.amount,
        description: dto.notes?.trim() || 'Приём оплаты в кассе',
      } });
      // The new receipt settles the carried debt. Historical service and invoice
      // fields stay frozen; paid receipts remain the source of the live balance.
      if (dto.bookingId && !frozenBooking) {
        await tx.booking.update({ where: { id: dto.bookingId }, data: { isPaid: !lessonSettlement || lessonSettlement.outstanding.isZero(),
          ...(lessonSettlement ? { finalPaymentAmount: lessonSettlement.finalPaid, finalPaymentMethod: dto.method } : {}) } });
        await tx.payment.updateMany({ where: { bookingId: dto.bookingId, status: 'PENDING' }, data: lessonSettlement?.outstanding.gt(0)
          ? { amount: lessonSettlement.outstanding } : { status: 'CANCELLED' } });
        if (lessonSettlement) {
          const bookings = await tx.booking.findMany({ where: { lessonId: lessonSettlement.lessonId, membershipId: null }, include: { payments: { where: { status: 'PAID' } } } });
          const cost = bookings.reduce((sum, b) => sum.plus(b.costAmount), new Prisma.Decimal(0));
          const prepaid = bookings.reduce((sum, b) => sum.plus(b.prepaymentAmount), new Prisma.Decimal(0));
          const paid = bookings.reduce((sum, b) => sum.plus(Prisma.Decimal.max(b.prepaymentAmount.plus(b.finalPaymentAmount),
            b.isPaid ? b.costAmount : b.payments.reduce((v, p) => v.plus(p.amount), new Prisma.Decimal(0)))), new Prisma.Decimal(0));
          await tx.lesson.update({ where: { id: lessonSettlement.lessonId }, data: {
            cost, prepaymentAmount: prepaid, finalPaymentAmount: paid.minus(prepaid), finalPaymentMethod: dto.method, paymentStatus: paymentStatus(cost, paid),
          } });
        }
      }
      if (dto.lessonCost == null) await tx.cashAuditLog.create({ data: { requestId, action: 'PAYMENT_RECEIVED', actorId: cashierId,
        actorName: payment.cashier?.email ?? cashierId, details: { paymentId: payment.id } } });
      return payment;
    });
  }

  async summary(query: CashSummaryQueryDto) {
    const from = new Date(query.from), to = new Date(query.to);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) throw new BadRequestException('Укажите корректный период: начало раньше конца');
    return this.prisma.$transaction(async tx => {
      return { ...await paymentTurnover(tx, query, { gte: from, lt: to }), page: query.page, pageSize: query.pageSize };
    }, { isolationLevel: 'RepeatableRead' });
  }

  currentShift(cashierId: string) { return this.prisma.cashShift.findFirst({ where: { cashierId, archivedAt: null, closedAt: null } }); }
  listShifts(cashierId?: string) {
    return this.prisma.cashShift.findMany({ where: { archivedAt: null, ...(cashierId ? { cashierId } : {}) },
      include: { cashier: { select: { email: true } } }, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: 100 });
  }
  openShift(dto: OpenCashShiftDto, cashierId: string) {
    return this.atomic(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${cashierId}, 0))::text`;
      if (await tx.cashShift.findFirst({ where: { cashierId, archivedAt: null, closedAt: null } })) throw new ConflictException('Смена уже открыта');
      const balances = await physicalCashBalances(tx, new Date());
      const startingCash = new Prisma.Decimal(dto.startingCash).plus(dto.startingBoardingCash ?? 0);
      if (startingCash.gt(9999999999.99)) throw new BadRequestException('Слишком большая сумма наличных');
      const shift = await tx.cashShift.create({ data: { cashierId, startingCash, notes: dto.notes?.trim() } });
      await tx.cashAuditLog.create({ data: { requestId: randomUUID(), action: 'SHIFT_OPENED', actorId: cashierId, actorName: cashierId,
        details: { shiftId: shift.id, startingCash: startingCash.toFixed(2), countedMain: dto.startingBoardingCash === undefined ? null : new Prisma.Decimal(dto.startingCash).toFixed(2),
          countedBoarding: dto.startingBoardingCash === undefined ? null : new Prisma.Decimal(dto.startingBoardingCash).toFixed(2),
          mainCash: balances.main.toFixed(2), boardingCash: balances.boarding.toFixed(2) } } });
      return shift;
    });
  }
  closeShift(id: string, cashierId: string) {
    return this.atomic(async tx => {
      const shift = await tx.cashShift.findFirst({ where: { id, cashierId, archivedAt: null, closedAt: null } });
      if (!shift) throw new ConflictException('Открытая смена не найдена');
      const closedAt = new Date();
      const balances = await physicalCashBalances(tx, closedAt);
      const closed = await tx.cashShift.update({ where: { id }, data: { closedAt } });
      await tx.cashAuditLog.create({ data: { requestId: randomUUID(), action: 'SHIFT_CLOSED', actorId: cashierId, actorName: cashierId, details: { shiftId: id, mainCash: balances.main.toFixed(2), boardingCash: balances.boarding.toFixed(2), totalCash: balances.total.toFixed(2) } } });
      return closed;
    });
  }

  async options(clientId: string) {
    return this.prisma.$transaction(async tx => ({
      bookings: (await tx.booking.findMany({ where: { clientId, isPaid: false, membershipId: null, status: { in: ['scheduled', 'completed', 'no_show'] }, OR: [{ lessonId: { not: null } }, { payments: { none: { status: 'PAID' } } }] }, include: { payments: { where: { status: 'PAID' } }, lesson: { include: { service: true } } }, orderBy: { startTime: 'desc' }, take: 100 })).map(booking => ({ ...booking,
        remainingAmount: Prisma.Decimal.max(0, booking.costAmount.minus(Prisma.Decimal.max(new Prisma.Decimal(booking.prepaymentAmount ?? 0).plus(booking.finalPaymentAmount ?? 0), booking.payments?.reduce((sum, p) => sum.plus(p.amount), new Prisma.Decimal(0)) ?? 0))),
      })),
      memberships: await tx.membership.findMany({ where: { clientId, deletedAt: null }, include: { pricingPlan: true, payments: { select: { status: true, amount: true } } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    }));
  }
}
