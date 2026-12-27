import { Prisma } from '@prisma/client';

export async function isAccrualPeriodClosed(tx: Prisma.TransactionClient, start: Date, end: Date, scope: 'payroll' | 'booking' = 'payroll') {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(6842026)::text`;
  const rows = await tx.$queryRaw<Array<{ closed: boolean }>>`
    SELECT CASE WHEN ${scope} = 'payroll' THEN
      payroll_closed_at((${start}::timestamptz AT TIME ZONE 'Europe/Moscow')::date,
        (${end}::timestamptz AT TIME ZONE 'Europe/Moscow')::date, true) IS NOT NULL
    ELSE EXISTS (
      SELECT 1 FROM "FinancialPeriodClosing"
        WHERE type = 'SHIFT'
          AND "periodStart" < (((${end}::timestamptz AT TIME ZONE 'Europe/Moscow')::date+1)::timestamp AT TIME ZONE 'Europe/Moscow')
          AND "periodEnd" > ((${start}::timestamptz AT TIME ZONE 'Europe/Moscow')::date::timestamp AT TIME ZONE 'Europe/Moscow')
    ) END AS closed`;
  return rows[0]?.closed ?? false;
}

export async function wasSalaryRecordedInArchive(tx: Prisma.TransactionClient, source: 'unpaidPayroll' | 'unpaidTrainers',
  row: { id: string; updatedAt: Date; totalAmount: Prisma.Decimal }) {
  const rows = await tx.$queryRaw<Array<{ archived: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "MonthlyFinancialClosing" c
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(c."ledgerSnapshot"->${source}::text) = 'array'
          THEN c."ledgerSnapshot"->${source}::text ELSE '[]'::jsonb END
      ) detail
      WHERE c."closedAt" >= ${row.updatedAt} AND detail->>'id' = ${row.id}
        AND detail->>'totalAmount' = ${row.totalAmount.toFixed(2)}
    ) AS archived`;
  return rows[0]?.archived ?? false;
}
