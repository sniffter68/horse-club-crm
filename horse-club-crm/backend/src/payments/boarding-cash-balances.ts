import { aggregatePaymentMethods } from './cash-desk.math';
import { Prisma } from '@prisma/client';

export async function boardingCashBalances(tx: Prisma.TransactionClient, asOf = new Date()) {
  const [income, expenses] = await Promise.all([
    tx.payment.groupBy({ by: ['method'], where: { boardingContractId: { not: null }, archivedAt: null, status: 'PAID',
      OR: [{ paidAt: { lte: asOf } }, { paidAt: null, createdAt: { lte: asOf } }] }, _sum: { amount: true, acquiringFee: true } }),
    tx.expense.groupBy({ by: ['paymentMethod'], where: { archivedAt: null, cancelledAt: null, date: { lte: asOf },
      OR: [{ cashboxType: 'BOARDING' }, { refundPayment: { boardingContractId: { not: null } } }] }, _sum: { amount: true } }),
  ]);
  const receipts = aggregatePaymentMethods(income.map(row => ({ ...row, _count: { _all: 0 } })));
  let cash = receipts.totalCash, card = receipts.totalCard, bank = receipts.totalBankAccount;
  const unspecified = receipts.totalUnspecified;
  for (const row of expenses) {
    if (row.paymentMethod === 'CASH') cash = cash.minus(row._sum.amount ?? 0);
    else if (row.paymentMethod === 'CARD') card = card.minus(row._sum.amount ?? 0);
    else bank = bank.minus(row._sum.amount ?? 0);
  }
  return { cash, card, bank, unspecified, total: cash.plus(card).plus(bank).plus(unspecified) };
}
