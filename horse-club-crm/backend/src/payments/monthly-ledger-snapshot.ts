import { paymentChannelSql } from './payment-channels';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';

// Persist balances, never synthetic receipts: the ledger continues into the next month.
export async function cashboxClosingChannels(tx: Prisma.TransactionClient, start: Date, end: Date) {
  const cashboxes = await tx.$queryRaw<Array<{ cashbox: string; method: string; opening: Prisma.Decimal; income: Prisma.Decimal; expense: Prisma.Decimal }>>`
    WITH movements AS (
      SELECT CASE WHEN "boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS cashbox,
        ${paymentChannelSql(Prisma.sql`method::text`)} AS method,
        COALESCE("paidAt", "createdAt") AS at, COALESCE("netAmount", amount) AS income, 0::numeric AS expense
      FROM "Payment" WHERE status = 'PAID' AND "archivedAt" IS NULL
      UNION ALL
      SELECT CASE WHEN p."boardingContractId" IS NOT NULL THEN 'BOARDING' ELSE e."cashboxType"::text END,
        e."paymentMethod"::text, e.date, 0, e.amount
      FROM "Expense" e LEFT JOIN "Payment" p ON p.id = e."refundPaymentId"
      WHERE e."cancelledAt" IS NULL AND e."archivedAt" IS NULL
    ) SELECT b.cashbox, c.method,
      COALESCE(SUM(m.income-m.expense) FILTER (WHERE m.at < ${start}),0) AS opening,
      COALESCE(SUM(m.income) FILTER (WHERE m.at >= ${start}),0) AS income,
      COALESCE(SUM(m.expense) FILTER (WHERE m.at >= ${start}),0) AS expense
    FROM (VALUES ('MAIN'),('BOARDING')) b(cashbox)
    CROSS JOIN (VALUES ('CASH'),('CARD'),('BANK_ACCOUNT'),('UNSPECIFIED')) c(method)
    LEFT JOIN movements m ON m.cashbox=b.cashbox AND m.method=c.method AND m.at < ${end}
    GROUP BY b.cashbox,c.method ORDER BY b.cashbox,c.method`;
  return cashboxes.map(r => ({ cashbox: r.cashbox, method: r.method, opening: r.opening.toFixed(2), income: r.income.toFixed(2),
      expense: r.expense.toFixed(2), closing: r.opening.plus(r.income).minus(r.expense).toFixed(2) }));
}

export async function monthlyLedgerSnapshot(tx: Prisma.TransactionClient, start: Date, end: Date) {
  const lastDay = new Date(DateTime.fromJSDate(end, { zone: 'Europe/Moscow' }).minus({ days: 1 }).toISODate()!);
  const [accounts, payroll, trainers, boardingRevenue, deposits] = await Promise.all([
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
  ]);
  return {
    cashboxes: await cashboxClosingChannels(tx, start, end),
    clientBalances: accounts.map(r => ({ clientId: r.clientId, account: r.account, balance: r.balance.toFixed(2) })),
    unpaidPayroll: payroll.map(r => ({ ...r, totalAmount: r.totalAmount.toFixed(2) })),
    unpaidTrainers: trainers.map(r => ({ ...r, totalAmount: r.totalAmount.toFixed(2) })),
    boardingRecognizedRevenue: (boardingRevenue[0]?.amount ?? new Prisma.Decimal(0)).toFixed(2),
    depositAdvances: deposits.map(r => ({ ...r, balance: r.balance.toFixed(2) })),
  } satisfies Prisma.InputJsonObject;
}
