import { paymentChannelSql, type CashChannel } from './payment-channels';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';

export const cashboxMovements = Prisma.sql`
  SELECT CASE WHEN "boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS cashbox,
    ${paymentChannelSql(Prisma.sql`method::text`)} AS method, COALESCE("paidAt", "createdAt") AS at, COALESCE("netAmount", amount) AS amount, false AS encashment, true AS incoming, false AS prior_period
  FROM "Payment" WHERE status = 'PAID' AND "archivedAt" IS NULL
  UNION ALL
  SELECT CASE WHEN p."boardingContractId" IS NOT NULL THEN 'BOARDING' ELSE e."cashboxType" END,
    e."paymentMethod"::text, e.date, -e.amount, e."isEncashment", false, e."isPriorPeriodExpense"
  FROM "Expense" e LEFT JOIN "Payment" p ON p.id = e."refundPaymentId"
  WHERE e."archivedAt" IS NULL AND e."cancelledAt" IS NULL`;

export async function cashboxBalances(tx: Prisma.TransactionClient, asOf: Date) {
  const rows = await tx.$queryRaw<Array<{ cashbox: string; balance: Prisma.Decimal; count: bigint }>>`
    WITH movements AS (${cashboxMovements})
    SELECT cashbox, SUM(amount) AS balance, COUNT(*) AS count FROM movements WHERE at < ${asOf} GROUP BY cashbox`;
  const main = rows.find(row => row.cashbox === 'MAIN'), boarding = rows.find(row => row.cashbox === 'BOARDING');
  return { mainBalance: new Prisma.Decimal(main?.balance ?? 0).toFixed(2), boardingBalance: new Prisma.Decimal(boarding?.balance ?? 0).toFixed(2),
    mainOperationsCount: Number(main?.count ?? 0), boardingOperationsCount: Number(boarding?.count ?? 0) };
}

export async function monthlyCashActivity(tx: Prisma.TransactionClient, asOf: Date) {
  const start = DateTime.fromJSDate(asOf, { zone: 'Europe/Moscow' }).startOf('month').toJSDate();
  const rows = await tx.$queryRaw<Array<{ cashbox: string; method: string; net: Prisma.Decimal | null; count: bigint;
    opening: Prisma.Decimal | null; transfers: Prisma.Decimal | null; priorExpenses: Prisma.Decimal | null }>>`
    WITH movements AS (${cashboxMovements})
    SELECT cashbox, method, SUM(amount) FILTER (WHERE at >= ${start} AND NOT encashment AND NOT prior_period) AS net,
      COUNT(*) FILTER (WHERE at >= ${start} AND NOT encashment AND NOT prior_period) AS count,
      SUM(amount) FILTER (WHERE at < ${start}) AS opening,
      SUM(-amount) FILTER (WHERE at >= ${start} AND encashment) AS transfers,
      SUM(-amount) FILTER (WHERE at >= ${start} AND prior_period) AS "priorExpenses"
    FROM movements WHERE at < ${asOf} GROUP BY cashbox, method`;
  const sum = (selected: typeof rows, field: 'opening' | 'net' | 'transfers' | 'priorExpenses') =>
    selected.reduce((total, row) => total.plus(row[field] ?? 0), new Prisma.Decimal(0)).toFixed(2);
  const box = (cashbox: string) => {
    const selected = rows.filter(row => row.cashbox === cashbox);
    return { net: sum(selected, 'net'), operationsCount: selected.reduce((count, row) => count + Number(row.count ?? 0), 0) };
  };
  const channel = (method: CashChannel) => {
    const selected = rows.filter(row => row.method === method);
    return { opening: sum(selected, 'opening'), net: sum(selected, 'net'), transfers: sum(selected, 'transfers'), priorExpenses: sum(selected, 'priorExpenses') };
  };
  return { main: box('MAIN'), boarding: box('BOARDING'), cash: channel('CASH'), card: channel('CARD'), bank: channel('BANK_ACCOUNT') };
}

export async function cashboxChannelBalance(tx: Prisma.TransactionClient, cashbox: string, method: CashChannel, asOf: Date) {
  const [row] = await tx.$queryRaw<Array<{ balance: Prisma.Decimal }>>`
    WITH movements AS (${cashboxMovements}) SELECT COALESCE(SUM(amount), 0) AS balance FROM movements
    WHERE cashbox = ${cashbox} AND at <= ${asOf}
      AND method = ${method}`;
  return row?.balance ?? new Prisma.Decimal(0);
}
