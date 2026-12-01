import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';

const movements = Prisma.sql`
  SELECT CASE WHEN "boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS cashbox,
    method::text AS method, COALESCE("paidAt", "createdAt") AS at, amount, false AS encashment
  FROM "Payment" WHERE status = 'PAID' AND "archivedAt" IS NULL
  UNION ALL
  SELECT CASE WHEN p."boardingContractId" IS NOT NULL THEN 'BOARDING' ELSE e."cashboxType" END,
    e."paymentMethod"::text, e.date, -e.amount, e."isEncashment"
  FROM "Expense" e LEFT JOIN "Payment" p ON p.id = e."refundPaymentId"
  WHERE e."archivedAt" IS NULL AND e."cancelledAt" IS NULL`;

export async function cashboxBalances(tx: Prisma.TransactionClient, asOf: Date) {
  const rows = await tx.$queryRaw<Array<{ cashbox: string; balance: Prisma.Decimal; count: bigint }>>`
    WITH movements AS (${movements})
    SELECT cashbox, SUM(amount) AS balance, COUNT(*) AS count FROM movements WHERE at < ${asOf} GROUP BY cashbox`;
  const main = rows.find(row => row.cashbox === 'MAIN'), boarding = rows.find(row => row.cashbox === 'BOARDING');
  return { mainBalance: new Prisma.Decimal(main?.balance ?? 0).toFixed(2), boardingBalance: new Prisma.Decimal(boarding?.balance ?? 0).toFixed(2),
    mainOperationsCount: Number(main?.count ?? 0), boardingOperationsCount: Number(boarding?.count ?? 0) };
}

export async function monthlyCashActivity(tx: Prisma.TransactionClient, asOf: Date) {
  const start = DateTime.fromJSDate(asOf, { zone: 'Europe/Moscow' }).startOf('month').toJSDate();
  const rows = await tx.$queryRaw<Array<{ cashbox: string; net: Prisma.Decimal | null; count: bigint;
    bankOpening: Prisma.Decimal | null; bankNet: Prisma.Decimal | null; bankTransfers: Prisma.Decimal | null }>>`
    WITH movements AS (${movements})
    SELECT cashbox, SUM(amount) FILTER (WHERE at >= ${start} AND NOT encashment) AS net,
      COUNT(*) FILTER (WHERE at >= ${start}) AS count,
      SUM(amount) FILTER (WHERE at < ${start} AND method NOT IN ('CASH', 'UNSPECIFIED')) AS "bankOpening",
      SUM(amount) FILTER (WHERE at >= ${start} AND NOT encashment AND method NOT IN ('CASH', 'UNSPECIFIED')) AS "bankNet",
      SUM(-amount) FILTER (WHERE at >= ${start} AND encashment AND method <> 'CASH') AS "bankTransfers"
    FROM movements WHERE at < ${asOf} GROUP BY cashbox`;
  const box = (cashbox: string) => {
    const row = rows.find(item => item.cashbox === cashbox);
    return { net: new Prisma.Decimal(row?.net ?? 0).toFixed(2), operationsCount: Number(row?.count ?? 0) };
  };
  const bank = (field: 'bankOpening' | 'bankNet' | 'bankTransfers') =>
    rows.reduce((sum, row) => sum.plus(row[field] ?? 0), new Prisma.Decimal(0)).toFixed(2);
  return { main: box('MAIN'), boarding: box('BOARDING'),
    bank: { opening: bank('bankOpening'), net: bank('bankNet'), transfers: bank('bankTransfers') } };
}

export async function cashboxChannelBalance(tx: Prisma.TransactionClient, cashbox: string, method: 'CASH' | 'CARD', asOf: Date) {
  const [row] = await tx.$queryRaw<Array<{ balance: Prisma.Decimal }>>`
    WITH movements AS (${movements}) SELECT COALESCE(SUM(amount), 0) AS balance FROM movements
    WHERE cashbox = ${cashbox} AND at <= ${asOf}
      AND ${method === 'CASH' ? Prisma.sql`method = 'CASH'` : Prisma.sql`method NOT IN ('CASH', 'UNSPECIFIED')`}`;
  return row?.balance ?? new Prisma.Decimal(0);
}
