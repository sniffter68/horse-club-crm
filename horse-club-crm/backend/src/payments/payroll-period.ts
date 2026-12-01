import { Prisma } from '@prisma/client';

export async function isAccrualPeriodClosed(tx: Prisma.TransactionClient, start: Date, end: Date) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(6842026)::text`;
  const rows = await tx.$queryRaw<Array<{ closed: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "MonthlyFinancialClosing" WHERE (make_date(year,month,1)+interval '1 month')::date > (${start}::timestamptz AT TIME ZONE 'Europe/Moscow')::date
      UNION ALL SELECT 1 FROM "FinancialPeriodClosing"
        WHERE "periodStart" < (((${end}::timestamptz AT TIME ZONE 'Europe/Moscow')::date+1)::timestamp AT TIME ZONE 'Europe/Moscow')
          AND "periodEnd" > ((${start}::timestamptz AT TIME ZONE 'Europe/Moscow')::date::timestamp AT TIME ZONE 'Europe/Moscow')
    ) AS closed`;
  return rows[0]?.closed ?? false;
}
