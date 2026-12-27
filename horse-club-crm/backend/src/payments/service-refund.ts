import { cashboxChannelBalance, assertCashFunds } from './cashbox-balances';
import { isAdministrativeRole } from '../auth/administrative-role';
import { paymentChannel } from './payment-channels';
import { randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { defaultModuleAccess } from '../settings/module-access.service';
import type { CancelServiceDto } from './dto/cancel-service.dto';

export type RefundSource = 'lessons' | 'memberships' | 'boarding-contracts';

// Both preview and commit use the same database calculation. Never trust a UI amount.
export async function serviceRefundQuote(tx: Prisma.TransactionClient, source: RefundSource, id: string, bookingId?: string) {
  let where: Prisma.PaymentWhereInput;
  let cap: Prisma.Decimal | undefined;
  let paidFraction: Prisma.Decimal | undefined;
  let cancelled = false;
  let label: string;
  let lessonCost: Prisma.Decimal | undefined;
  let participants: { id: string; name: string; cost: string }[] = [];
  if (source === 'lessons') {
    const lesson = await tx.lesson.findUnique({ where: { id }, include: { bookings: { include: { client: true } } } });
    if (!lesson) throw new NotFoundException('Занятие не найдено');
    cancelled = Boolean(lesson.cancelledAt);
    const selected = lesson.bookings.filter(b => bookingId ? b.id === bookingId : !b.status?.startsWith('cancelled') && b.status !== 'penalty_cancellation');
    if (bookingId && !selected.length) throw new NotFoundException('Участник не найден');
    participants = selected.map(b => ({ id: b.id, name: b.client.name, cost: String(b.costAmount) }));
    lessonCost = selected.reduce((total, b) => total.plus(b.costAmount ?? 0), new Prisma.Decimal(0));
    where = { booking: { lessonId: id }, ...(bookingId ? { bookingId } : {}) };
    if (!cancelled && selected.length !== lesson.bookings.length && !bookingId) where.bookingId = { in: selected.map(b => b.id) };
    label = `Возврат за отмену тренировки ${lesson.startTime.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} / ${lesson.bookings.map(b => b.client.name).join(', ')}`;
  } else if (source === 'memberships') {
    const membership = await tx.membership.findUnique({ where: { id }, include: { client: true, pricingPlan: true } });
    if (!membership) throw new NotFoundException('Абонемент не найден');
    cancelled = Boolean(membership.cancelledAt || membership.deletedAt);
    where = { membershipId: id };
    // Fixed visits are priced against the full sale price, capped by actual receipts.
    // Deposit units already represent money; unused deposits are returned at face value.
    if (membership.type === 'fixed_lessons') {
      const price = membership.totalPrice ?? (membership.pricePerLesson ? membership.pricePerLesson.mul(membership.totalLessons) : membership.pricingPlan?.price);
      paidFraction = membership.totalLessons > 0 ? Prisma.Decimal.min(1, new Prisma.Decimal(Math.max(0, membership.remainedLessons)).div(membership.totalLessons)) : new Prisma.Decimal(0);
      if (price) cap = price.mul(paidFraction).toDecimalPlaces(2);
    } else cap = Prisma.Decimal.max(0, membership.remainingUnits);
    label = `Возврат за аннулирование абонемента / ${membership.client?.name ?? id}`;
  } else {
    const contract = await tx.boardingContract.findUnique({ where: { id }, include: { client: true } });
    if (!contract) throw new NotFoundException('Договор постоя не найден');
    cancelled = Boolean(contract.cancelledAt || contract.status === 'TERMINATED');
    where = { boardingContractId: id };
    // Receipts have no paid service period: refund the actual payment, not invented days.
    label = `Возврат за отмену постоя / ${contract.client?.name ?? id}`;
  }
  const payments = await tx.payment.findMany({ where: { ...where, status: 'PAID', refundExpense: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const paid = payments.reduce((sum, p) => sum.plus(p.amount), new Prisma.Decimal(0));
  const amount = cancelled ? new Prisma.Decimal(0) : Prisma.Decimal.min(paid, cap ?? paid.mul(paidFraction ?? 1).toDecimalPlaces(2));
  const methods = new Set(payments.map(p => paymentChannel(p.method)));
  const [channel] = methods;
  const refundMethod = methods.size === 1 && channel !== 'UNSPECIFIED' ? channel : undefined;
  return { amount, paid, refundMethod, cancelled, label, payments, where, participants, lessonCost };
}

export async function refundService(tx: Prisma.TransactionClient, source: RefundSource, id: string,
  dto: Partial<CancelServiceDto> | undefined, actor: AuthUser | undefined, reversesSettlement = false) {
  const quote = await serviceRefundQuote(tx, source, id, dto?.bookingId);
  if (quote.cancelled) return false;
  if (!actor) throw new ForbiddenException('Для отмены требуется пользователь');
  if (source === 'lessons' && quote.paid.gt(0)) {
    if ((await tx.clubModuleSettings.findUnique({ where: { module: 'CASHBOX' } }))?.isEnabled === false)
      throw new ForbiddenException('Касса отключена');
    if (!isAdministrativeRole(actor.role)) {
      const permission = await tx.roleModulePermission.findUnique({ where: { role_module: { role: actor.role, module: 'CASHBOX' } } });
      if ((permission?.accessLevel ?? defaultModuleAccess(actor.role, 'CASHBOX')) !== 'FULL')
        throw new ForbiddenException('Для отмены оплаты требуется полный доступ к кассе');
    }
  }
  if (source === 'lessons' && (quote.paid.gt(0) || reversesSettlement)) {
    if (!isUUID(dto?.requestId)) throw new BadRequestException('Для финансовой отмены требуется requestId');
    if (!dto?.reason?.trim()) throw new BadRequestException('Укажите причину отмены или удержания');
  }
  if (quote.paid.gt(0) && typeof dto?.refund !== 'boolean') throw new BadRequestException('Укажите, требуется ли возврат оплаченной услуги');
  const requested = dto?.refund ? new Prisma.Decimal(dto.refundAmount ?? quote.amount) : new Prisma.Decimal(0);
  if (requested.lt(0) || requested.gt(quote.amount)) throw new BadRequestException('Сумма превышает доступный возврат');
  if (source === 'lessons' && dto) {
    if (dto.expectedAvailable != null && !quote.amount.eq(dto.expectedAvailable))
      throw new ConflictException('Платежи изменились. Проверьте журнал и заново откройте расчёт возврата');
    if (requested.gt(0) && dto.confirmed !== true) throw new BadRequestException('Подтвердите фактический возврат');
    if (dto.refundAmount != null && !dto.refund && dto.refundAmount > 0) throw new BadRequestException('Проверьте сумму возврата');
  }
  if (requested.gt(0) && source !== 'lessons') {
    if (!isAdministrativeRole(actor.role)) {
      const permission = await tx.roleModulePermission.findUnique({ where: { role_module: { role: actor.role, module: 'CASHBOX' } } });
      if ((permission?.accessLevel ?? defaultModuleAccess(actor.role, 'CASHBOX')) !== 'FULL') throw new ForbiddenException('Для возврата требуется полный доступ к кассе');
    }
  }
  if (requested.gt(0)) {
    const method = dto?.refundMethod ?? quote.refundMethod;
    if (!method) throw new BadRequestException('Выберите способ возврата для смешанной или неизвестной оплаты');
    const shift = await tx.cashShift.findFirst({ where: { cashierId: actor.id, closedAt: null, archivedAt: null } });
    const channel = method === 'BANK' ? 'CARD' : method;
    const target = source === 'lessons' ? dto?.refundCashbox ?? 'MAIN' : undefined;
    const refundedAt = new Date();
    if (target && channel !== 'CASH' && (await cashboxChannelBalance(tx, target, channel, refundedAt)).lt(requested))
      throw new BadRequestException('Недостаточно средств в выбранной кассе и канале');
    let remaining = requested;
    for (const payment of quote.payments) {
      const amount = Prisma.Decimal.min(remaining, payment.amount);
      if (amount.lte(0)) break;
      // The client receives the gross refund. The original bank fee remains a cost.
      const cashboxType = target ?? (payment.boardingContractId ? 'BOARDING' : 'MAIN');
      if (method === 'CASH') await assertCashFunds(tx, cashboxType, amount, refundedAt);
      await tx.expense.create({ data: { cashboxType, amount, date: refundedAt, operationType: 'REFUND', paymentMethod: channel, category: 'OTHER',
        description: `${quote.label}${dto?.reason?.trim() ? `: ${dto.reason.trim()}` : ''}`.slice(0, 500),
        refundPaymentId: payment.id, createdById: actor.id, shiftId: shift?.id } });
      if (source === 'lessons' && payment.bookingId) {
        await tx.ledgerTransaction.create({ data: { bookingId: payment.bookingId, clientId: payment.clientId,
          sourcePaymentId: payment.id, transactionType: 'refund', amount: amount.negated(), description: quote.label } });
      }
      remaining = remaining.minus(amount);
    }
  }
  if (source === 'lessons' && quote.paid.gt(requested)) {
    const bookingId = quote.payments[0].bookingId;
    await tx.revenueRecognition.create({ data: { bookingId, type: 'CANCELLATION_RETENTION',
      amount: quote.paid.minus(requested), recognizedAt: new Date(), createdById: actor.id } });
  }
  await tx.payment.updateMany({ where: { ...quote.where, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  await tx.cashAuditLog.create({ data: { requestId: dto?.requestId ?? randomUUID(), action: 'SERVICE_CANCELLED', actorId: actor.id, actorName: actor.email,
    details: { source, id, ...(dto?.requestId ? { request: JSON.stringify(dto) } : {}), refund: Boolean(dto?.refund), bookingId: dto?.bookingId ?? null, cashbox: dto?.refundCashbox ?? null, amount: requested.toFixed(2),
      retained: quote.paid.minus(requested).toFixed(2),
      reason: dto?.reason?.trim() || 'Причина не указана', refundMethod: dto?.refundMethod ?? quote.refundMethod ?? null } } });
  return true;
}
