import { Prisma } from '@prisma/client';

export const cashResetActions = ['RESET_CASH', 'RESET_ALL_OPERATIONAL_DATA', 'DEMO_RESET'];

// Each confirmed adjustment is an audited ledger movement with its business
// date kept separately from the time at which the owner recorded it.
export const cashAdjustments = Prisma.sql`
  SELECT id, "actorId", "actorName", details->>'cashbox' AS cashbox, details->>'method' AS method,
    (details->>'effectiveAt')::timestamptz AS at, (details->>'amount')::numeric AS amount, details->>'reason' AS reason
  FROM "CashAuditLog" a WHERE action = 'CASH_RECONCILIATION_ADJUSTMENT'
    AND NOT EXISTS (SELECT 1 FROM "CashAuditLog" reset WHERE reset.action IN (${Prisma.join(cashResetActions)}) AND reset."createdAt" > a."createdAt")`;

// One audit entry represents both sides of an internal movement. The signed
// delta is always expressed relative to the boarding cashbox.
export const cashInternalMovements = Prisma.sql`
  SELECT a.id, a."actorId", a."actorName", a.action, b.cashbox, 'CASH' AS method,
    (a.details->>'effectiveAt')::timestamptz AS at,
    (a.details->>'boardingDelta')::numeric * b.sign AS amount,
    a.details->>'comment' AS reason, (a.details->>'shiftId')::uuid AS "shiftId"
  FROM "CashAuditLog" a CROSS JOIN (VALUES ('MAIN', -1), ('BOARDING', 1)) b(cashbox, sign)
  WHERE a.action IN ('CASHBOX_TRANSFER', 'CASHBOX_INITIAL_DISTRIBUTION')
    AND NOT EXISTS (SELECT 1 FROM "CashAuditLog" reset WHERE reset.action IN (${Prisma.join(cashResetActions)}) AND reset."createdAt" > a."createdAt")`;
