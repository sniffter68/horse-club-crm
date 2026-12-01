BEGIN;
ALTER TYPE "Role" ADD VALUE 'OWNER';

ALTER TABLE "Expense" ADD COLUMN "isPriorPeriodExpense" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_prior_period_check"
  CHECK (NOT "isPriorPeriodExpense" OR ("operationType" = 'EXPENSE' AND NOT "isEncashment" AND "refundPaymentId" IS NULL));

ALTER TABLE "TrainerPayout" ADD COLUMN "isReconciled" BOOLEAN NOT NULL DEFAULT false;
DROP INDEX "TrainerPayout_expenseId_key";
CREATE INDEX "TrainerPayout_expenseId_idx" ON "TrainerPayout"("expenseId");
CREATE UNIQUE INDEX "TrainerPayout_direct_expense_key" ON "TrainerPayout"("expenseId") WHERE NOT "isReconciled";
ALTER TABLE "TrainerPayout" DROP CONSTRAINT "TrainerPayout_paid_check",
  ADD CONSTRAINT "TrainerPayout_paid_check" CHECK (
    (status = 'PAID' AND "paidAt" IS NOT NULL AND (
      "isReconciled" OR ("totalAmount" > 0 AND "expenseId" IS NOT NULL)
      OR ("totalAmount" = 0 AND "expenseId" IS NULL)))
    OR (status <> 'PAID' AND "paidAt" IS NULL AND "expenseId" IS NULL AND NOT "isReconciled")
  );

CREATE OR REPLACE FUNCTION is_payroll_settlement(before_row jsonb, after_row jsonb) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE reconciled boolean := COALESCE(after_row->>'isReconciled' = 'true', false);
BEGIN
  IF ((after_row->>'status'='PAID' AND (before_row->>'status'='APPROVED' OR (reconciled AND before_row->>'status'='DRAFT')))
      OR (before_row->>'isPaid'='false' AND after_row->>'isPaid'='true'))
    AND after_row->>'paidAt' IS NOT NULL
    AND (before_row-'status'-'isPaid'-'paidAt'-'expenseId'-'updatedAt'-'isReconciled')
      = (after_row-'status'-'isPaid'-'paidAt'-'expenseId'-'updatedAt'-'isReconciled') THEN
    -- Reconciliation records a past payment without mutating its cash period.
    IF NOT reconciled THEN
      PERFORM assert_financial_period_open((after_row->>'paidAt')::timestamptz);
    END IF;
    RETURN true;
  END IF;
  RETURN false;
END $$;

DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('guard_trainer_statement()'::regprocedure) INTO definition;
  definition := replace(definition,
    'IF TG_OP = ''INSERT'' OR OLD.status <> ''APPROVED'' THEN',
    'IF TG_OP = ''INSERT'' OR (OLD.status <> ''APPROVED'' AND NOT NEW."isReconciled") THEN');
  definition := replace(definition,
    'IF NEW."totalAmount" > 0 THEN',
    $validation$
    IF NEW."isReconciled" THEN
      IF NEW."expenseId" IS NOT NULL THEN
        SELECT * INTO expense_row FROM "Expense" WHERE id = NEW."expenseId" FOR UPDATE;
        IF NOT FOUND OR expense_row."operationType" <> 'EXPENSE' OR expense_row."isEncashment"
          OR expense_row."refundPaymentId" IS NOT NULL OR expense_row."cancelledAt" IS NOT NULL
          OR expense_row."archivedAt" IS NOT NULL OR expense_row.date <> NEW."paidAt"
          OR EXISTS (SELECT 1 FROM "PayrollCalculation" WHERE "expenseId" = NEW."expenseId")
          OR NEW."totalAmount" + COALESCE((SELECT SUM("totalAmount") FROM "TrainerPayout"
            WHERE "expenseId" = NEW."expenseId" AND id <> NEW.id AND status = 'PAID'), 0) > expense_row.amount THEN
          RAISE EXCEPTION 'Invalid expense for payroll reconciliation' USING ERRCODE = '23514';
        END IF;
      END IF;
    ELSIF NEW."totalAmount" > 0 THEN
    $validation$);
  definition := replace(definition,
    'OR expense_row.date <> NEW."paidAt" THEN',
    $validation$OR expense_row.date <> NEW."paidAt"
        OR EXISTS (SELECT 1 FROM "TrainerPayout" WHERE "expenseId" = NEW."expenseId" AND id <> NEW.id) THEN$validation$);
  EXECUTE definition;

  -- Classification may change while the cash period is open, including after reconciliation.
  SELECT pg_get_functiondef('guard_trainer_expense()'::regprocedure) INTO definition;
  definition := replace(definition, $expr$to_jsonb(NEW) - 'archivedAt'$expr$, $expr$to_jsonb(NEW) - 'archivedAt' - 'isPriorPeriodExpense'$expr$);
  EXECUTE replace(definition, $expr$to_jsonb(OLD) - 'archivedAt'$expr$, $expr$to_jsonb(OLD) - 'archivedAt' - 'isPriorPeriodExpense'$expr$);
END $$;
COMMIT;
