import { Prisma } from '@prisma/client';
import { cashboxMovements } from './cashbox-balances';

export async function boardingCashBalances(tx: Prisma.TransactionClient, asOf = new Date()) {
  const rows = await tx.$queryRaw<Array<{ method: string; balance: Prisma.Decimal }>>`
    WITH movements AS (${cashboxMovements})
    SELECT method, SUM(amount) AS balance FROM movements
    WHERE cashbox = 'BOARDING' AND at < ${asOf} GROUP BY method`;
  const balance = (method: string) => new Prisma.Decimal(rows.find(row => row.method === method)?.balance ?? 0);
  const cash = balance('CASH'), card = balance('CARD'), bank = balance('BANK_ACCOUNT'), unspecified = balance('UNSPECIFIED');
  return { cash, card, bank, unspecified, total: cash.plus(card).plus(bank).plus(unspecified) };
}
