import { cashboxMovements, cashReceiptsByMethod } from './cashbox-balances';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';

// Persist balances, never synthetic receipts: the ledger continues into the next month.
export async function cashboxClosingChannels(tx: Prisma.TransactionClient, start: Date, end: Date) {
  const cashboxes = await tx.$queryRaw<Array<{ cashbox: string; method: string; opening: Prisma.Decimal; income: Prisma.Decimal; expense: Prisma.Decimal; internal: Prisma.Decimal }>>`
    WITH movements AS (${cashboxMovements})
    SELECT b.cashbox, c.method,
      COALESCE(SUM(m.amount) FILTER (WHERE m.at < ${start}),0) AS opening,
      COALESCE(SUM(m.amount) FILTER (WHERE m.at >= ${start} AND m.incoming AND NOT m.internal),0) AS income,
      COALESCE(SUM(-m.amount) FILTER (WHERE m.at >= ${start} AND NOT m.incoming AND NOT m.internal),0) AS expense,
      COALESCE(SUM(m.amount) FILTER (WHERE m.at >= ${start} AND m.internal),0) AS internal
    FROM (VALUES ('MAIN'),('BOARDING')) b(cashbox)
    CROSS JOIN (VALUES ('CASH'),('CARD'),('BANK_ACCOUNT'),('UNSPECIFIED')) c(method)
    LEFT JOIN movements m ON m.cashbox=b.cashbox AND m.method=c.method AND m.at < ${end}
    GROUP BY b.cashbox,c.method ORDER BY b.cashbox,c.method`;
  return cashboxes.map(r => ({ cashbox: r.cashbox, method: r.method, opening: r.opening.toFixed(2), income: r.income.toFixed(2),
      expense: r.expense.toFixed(2), internal: new Prisma.Decimal(r.internal ?? 0).toFixed(2), closing: r.opening.plus(r.income).minus(r.expense).plus(r.internal ?? 0).toFixed(2) }));
}

export async function monthlyLedgerSnapshot(tx: Prisma.TransactionClient, start: Date, end: Date) {
  const lastDay = new Date(DateTime.fromJSDate(end, { zone: 'Europe/Moscow' }).minus({ days: 1 }).toISODate()!);
  const [accounts, payroll, trainers, boardingRevenue, deposits, receiptsByMethod] = await Promise.all([
    tx.$queryRaw<Array<{ clientId: string; account: string; balance: Prisma.Decimal }>>`
      SELECT t."clientId", CASE WHEN t."boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS account, SUM(t.amount) AS balance
      FROM "LedgerTransaction" t LEFT JOIN "BoardingDailyLog" d ON d.id=t."boardingDailyLogId" LEFT JOIN "Payment" p ON p.id=COALESCE(t."sourcePaymentId",t."cashDeskPaymentId")
      LEFT JOIN "Booking" b ON b.id=t."bookingId"
      WHERE t."membershipId" IS NULL AND COALESCE(d."performedAt", (t."billingMonth" || '-01')::timestamp AT TIME ZONE 'Europe/Moscow', p."paidAt", CASE WHEN t."transactionType"<>'purchase' THEN b."startTime" END,t."createdAt") < ${end}
      GROUP BY t."clientId", account ORDER BY t."clientId", account`,
    tx.payrollCalculation.findMany({ where: { periodEnd: { lte: lastDay }, OR: [{ isPaid: false }, { paidAt: { gte: end } }] },
      select: { id: true, staffId: true, totalAmount: true } }),
    tx.trainerPayout.findMany({ where: { type: 'FINAL_SALARY', periodEnd: { lte: lastDay }, OR: [{ status: { not: 'PAID' } }, { paidAt: { gte: end } }] },
      select: { id: true, trainerId: true, totalAmount: true } }),
    tx.$queryRaw<Array<{ amount: Prisma.Decimal }>>`
      SELECT COALESCE(-SUM(t.amount),0) AS amount FROM "LedgerTransaction" t
      LEFT JOIN "BoardingDailyLog" d ON d.id=t."boardingDailyLogId"
      WHERE t."transactionType"='boarding_charge'
        AND COALESCE(d."performedAt", (t."billingMonth" || '-01')::timestamp AT TIME ZONE 'Europe/Moscow',t."createdAt") >= ${start}
        AND COALESCE(d."performedAt", (t."billingMonth" || '-01')::timestamp AT TIME ZONE 'Europe/Moscow',t."createdAt") < ${end}`,
    tx.$queryRaw<Array<{ membershipId: string; clientId: string | null; clientName: string; title: string; balance: Prisma.Decimal }>>`
      SELECT m.id AS "membershipId", m."clientId",COALESCE(c.name,NULLIF(CONCAT_WS(' ',c."lastName",c."firstName"),''),'Клиент не указан') AS "clientName",m.title,SUM(t.amount) AS balance
      FROM "Membership" m JOIN "LedgerTransaction" t ON t."membershipId"=m.id
      LEFT JOIN "Client" c ON c.id=m."clientId"
      LEFT JOIN "Payment" p ON p.id=COALESCE(t."cashDeskPaymentId",t."sourcePaymentId")
      LEFT JOIN "Booking" b ON b.id=t."bookingId"
      WHERE m.type='deposit' AND m."createdAt" < ${end}
        AND (m."cancelledAt" IS NULL OR m."cancelledAt">=${end}) AND (m."deletedAt" IS NULL OR m."deletedAt">=${end})
        AND COALESCE(p."paidAt",CASE WHEN t."transactionType"<>'purchase' THEN b."startTime" END,t."createdAt") < ${end}
      GROUP BY m.id,m."clientId",m.title,c.name,c."lastName",c."firstName" HAVING SUM(t.amount)>0 ORDER BY m.id`,
    cashReceiptsByMethod(tx, start, end),
  ]);
  return {
    cashboxes: await cashboxClosingChannels(tx, start, end),
    receiptsByMethod,
    clientBalances: accounts.map(r => ({ clientId: r.clientId, account: r.account, balance: r.balance.toFixed(2) })),
    unpaidPayroll: payroll.map(r => ({ ...r, totalAmount: r.totalAmount.toFixed(2) })),
    unpaidTrainers: trainers.map(r => ({ ...r, totalAmount: r.totalAmount.toFixed(2) })),
    boardingRecognizedRevenue: (boardingRevenue[0]?.amount ?? new Prisma.Decimal(0)).toFixed(2),
    depositAdvances: deposits.map(r => ({ ...r, balance: r.balance.toFixed(2) })),
  } satisfies Prisma.InputJsonObject;
}
