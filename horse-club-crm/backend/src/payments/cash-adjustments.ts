import { Prisma } from '@prisma/client';

export const cashResetActions = ['RESET_CASH', 'RESET_ALL_OPERATIONAL_DATA', 'DEMO_RESET'];

// Each confirmed adjustment is an audited ledger movement with its business
// date kept separately from the time at which the owner recorded it.
export const cashAdjustments = Prisma.sql`
  SELECT id, "actorId", "actorName", details->>'cashbox' AS cashbox, details->>'method' AS method,
    (details->>'effectiveAt')::timestamptz AS at, (details->>'amount')::numeric AS amount, details->>'reason' AS reason
  FROM "CashAuditLog" a WHERE action = 'CASH_RECONCILIATION_ADJUSTMENT'
    AND NOT EXISTS (SELECT 1 FROM "CashAuditLog" reset WHERE reset.action IN (${Prisma.join(cashResetActions)}) AND reset."createdAt" > a."createdAt")`;
