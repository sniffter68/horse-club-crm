import { paymentChannelSql } from './payment-channels';
import { Prisma } from '@prisma/client';
import type { CashJournalQueryDto } from './dto/cash-desk.dto';
import { cashAdjustments, cashInternalMovements } from './cash-adjustments';

export interface CashJournalRow {
  id: string; isPriorPeriodExpense: boolean; kind: 'INCOME' | 'EXPENSE' | 'ENCASHMENT' | 'ADJUSTMENT' | 'TRANSFER' | 'DISTRIBUTION'; at: Date; amount: string; method: string; acquiringFee: string; netAmount: string;
  cashbox: string; clientName: string | null; description: string | null; cashier: string | null;
}

export async function cashJournal(tx: Prisma.TransactionClient, query: CashJournalQueryDto, range: { gte?: Date; lt?: Date }) {
  const search = query.search ? `%${query.search.replace(/[\\%_]/g, '\\$&')}%` : null;
  const ledger = Prisma.sql`WITH movements AS (
    SELECT 'payment:' || p.id AS id, 'INCOME' AS kind, COALESCE(p."paidAt", p."createdAt") AS at,
      p.amount::text AS amount, p.method::text AS method, p."acquiringFee"::text AS "acquiringFee",
      COALESCE(p."netAmount", p.amount)::text AS "netAmount", p."shiftId", p."cashierId" AS actor,
      CASE WHEN p."boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS cashbox, p."membershipId",
      COALESCE(NULLIF(c.name, ''), concat_ws(' ', c."lastName", c."firstName")) AS "clientName",
      COALESCE(p.notes, p.description, p."serviceType", s.title, 'Оплата услуги') AS description, u.email AS cashier, false AS "isPriorPeriodExpense"
    FROM "Payment" p JOIN "Client" c ON c.id = p."clientId"
    LEFT JOIN "User" u ON u.id = p."cashierId" LEFT JOIN "Service" s ON s.id = p."serviceId"
    WHERE p.status = 'PAID' AND p."archivedAt" IS NULL
    UNION ALL
    SELECT 'expense:' || e.id, CASE WHEN e."isEncashment" THEN 'ENCASHMENT' ELSE 'EXPENSE' END, e.date, e.amount::text, e."paymentMethod"::text, '0.00', e.amount::text, e."shiftId", e."createdById",
      CASE WHEN p."boardingContractId" IS NOT NULL THEN 'BOARDING' ELSE e."cashboxType" END, NULL AS "membershipId",
      COALESCE(NULLIF(c.name, ''), concat_ws(' ', c."lastName", c."firstName")), e.description, u.email, e."isPriorPeriodExpense"
    FROM "Expense" e JOIN "User" u ON u.id = e."createdById"
    LEFT JOIN "Payment" p ON p.id = e."refundPaymentId" LEFT JOIN "Client" c ON c.id = p."clientId"
    WHERE e."archivedAt" IS NULL AND e."cancelledAt" IS NULL
    UNION ALL
    SELECT 'adjustment:' || id, 'ADJUSTMENT', at, amount::text, method, '0.00', amount::text, NULL, "actorId",
      cashbox, NULL, NULL, 'Сверка остатков · ' || reason, "actorName", false
    FROM (${cashAdjustments}) adjustments
    UNION ALL
    SELECT 'internal:' || id || ':' || cashbox, CASE WHEN action = 'CASHBOX_TRANSFER' THEN 'TRANSFER' ELSE 'DISTRIBUTION' END,
      at, amount::text, method, '0.00', amount::text, "shiftId", "actorId", cashbox, NULL, NULL, reason, "actorName", false
    FROM (${cashInternalMovements}) internal_movements
  ), filtered AS (SELECT * FROM movements WHERE at >= ${range.gte} AND at < ${range.lt}
    ${query.cashboxType ? Prisma.sql`AND cashbox = ${query.cashboxType}` : Prisma.empty}
    ${query.shiftId ? Prisma.sql`AND "shiftId" = ${query.shiftId}::uuid` : Prisma.empty}
    ${query.cashierId ? Prisma.sql`AND actor = ${query.cashierId}::uuid` : Prisma.empty}
    ${query.operationType ? Prisma.sql`AND kind = ${query.operationType}` : Prisma.empty}
    ${query.source === 'MEMBERSHIP' ? Prisma.sql`AND kind = 'INCOME' AND "membershipId" IS NOT NULL` : Prisma.empty}
    ${query.paymentMethod === 'BANK' ? Prisma.sql`AND ${paymentChannelSql(Prisma.sql`method`)} IN ('CARD', 'BANK_ACCOUNT')`
      : query.paymentMethod ? Prisma.sql`AND ${paymentChannelSql(Prisma.sql`method`)} = ${query.paymentMethod}` : Prisma.empty}
    ${search ? Prisma.sql`AND ("clientName" ILIKE ${search} OR description ILIKE ${search})` : Prisma.empty})`;
  const [rows, counts] = await Promise.all([
    tx.$queryRaw<CashJournalRow[]>(Prisma.sql`${ledger} SELECT id, kind, at, amount, method, cashbox, "acquiringFee", "netAmount", "clientName", description, cashier, "isPriorPeriodExpense" FROM filtered ORDER BY at DESC, id DESC LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`),
    tx.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`${ledger} SELECT COUNT(*) AS count FROM filtered`),
  ]);
  return { data: rows, total: Number(counts[0]?.count ?? 0), page: query.page, pageSize: query.pageSize };
}
