import { Prisma } from '@prisma/client';
import { recognizedLessonDelta } from './recognized-lessons';

export async function membershipReserve(tx: Prisma.TransactionClient, end: Date) {
  const paidBefore = {
    status: 'PAID', operationType: 'INCOME',
    OR: [{ paidAt: { lt: end } }, { paidAt: null, createdAt: { lt: end } }],
  } satisfies Prisma.PaymentWhereInput;
  const memberships = await tx.membership.findMany({
    where: { type: 'fixed_lessons', createdAt: { lt: end }, payments: { some: paidBefore },
      AND: [{ OR: [{ cancelledAt: null }, { cancelledAt: { gte: end } }] },
        { OR: [{ deletedAt: null }, { deletedAt: { gte: end } }] }] },
    select: { totalLessons: true, payments: { where: paidBefore, select: { amount: true } },
      revenueRecognitions: { where: { recognizedAt: { lt: end } }, select: { type: true } } },
  });
  return memberships.reduce((reserve, membership) => {
    if (membership.totalLessons <= 0) return reserve;
    const used = membership.revenueRecognitions.reduce((count, row) => count + recognizedLessonDelta(row.type), 0);
    const remaining = Math.min(membership.totalLessons, Math.max(0, membership.totalLessons - used));
    const paid = membership.payments.reduce((total, row) => total.plus(row.amount), new Prisma.Decimal(0));
    return reserve.plus(paid.mul(remaining).div(membership.totalLessons).toDecimalPlaces(2));
  }, new Prisma.Decimal(0));
}
