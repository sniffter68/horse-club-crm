BEGIN;

CREATE TABLE "TrainerSalaryAllocation" (
  "statementId" uuid NOT NULL REFERENCES "TrainerPayout"(id) ON DELETE CASCADE,
  "expenseId" uuid NOT NULL REFERENCES "Expense"(id) ON DELETE RESTRICT,
  amount decimal(14,2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY ("statementId", "expenseId")
);
CREATE INDEX "TrainerSalaryAllocation_expenseId_idx" ON "TrainerSalaryAllocation"("expenseId");

ALTER TABLE "TrainerPayout" DROP CONSTRAINT "TrainerPayout_paid_check",
  ADD CONSTRAINT "TrainerPayout_paid_check" CHECK (
    (status = 'PAID' AND "paidAt" IS NOT NULL AND (
      "isReconciled" OR ("totalAmount" > 0 AND ("expenseId" IS NOT NULL OR type = 'FINAL_SALARY'))
      OR ("totalAmount" = 0 AND "expenseId" IS NULL)))
    OR (status <> 'PAID' AND "paidAt" IS NULL AND "expenseId" IS NULL AND NOT "isReconciled")
  );

CREATE FUNCTION trainer_salary_fully_allocated(statement_id uuid, total numeric) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE(SUM(amount),0) = total
  FROM "TrainerSalaryAllocation" WHERE "statementId" = statement_id;
$$;

-- A split payout settles through allocation rows. Keep the existing rules
-- for status transitions, historical receipts and duplicate payroll periods.
DO $$
DECLARE definition text;
DECLARE original text := 'IF NEW."totalAmount" > 0 THEN';
BEGIN
  SELECT pg_get_functiondef('guard_trainer_statement()'::regprocedure) INTO definition;
  IF strpos(definition, original) = 0 THEN
    RAISE EXCEPTION 'Missing trainer salary expense check';
  END IF;
  EXECUTE replace(definition, original,
    'IF NEW."totalAmount" > 0 AND NOT (NEW."expenseId" IS NULL AND trainer_salary_fully_allocated(NEW.id, NEW."totalAmount")) THEN');
END $$;

CREATE FUNCTION guard_allocated_trainer_salary() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE paid numeric;
BEGIN
  IF NEW.type = 'ADVANCE' AND NEW.status = 'PAID' AND EXISTS (
    SELECT 1 FROM "TrainerSalaryAllocation" a JOIN "TrainerPayout" p ON p.id = a."statementId"
    WHERE p."trainerId" = NEW."trainerId" AND p.month = NEW.month
  ) THEN
    RAISE EXCEPTION 'Период уже оплачен' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(SUM(amount), 0) INTO paid FROM "TrainerSalaryAllocation" WHERE "statementId" = OLD.id;
  IF paid = 0 THEN RETURN NEW; END IF;
  IF NEW."totalAmount" < paid OR (NEW.status = 'PAID' AND (NEW."expenseId" IS NOT NULL OR NEW."totalAmount" <> paid)) THEN
    RAISE EXCEPTION 'Выплата уже частично проведена. Используйте выплату по остаткам ведомостей' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "TrainerPayout_A_allocated_salary" BEFORE UPDATE ON "TrainerPayout"
FOR EACH ROW EXECUTE FUNCTION guard_allocated_trainer_salary();

CREATE FUNCTION guard_allocated_legacy_payroll() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."isPaid" AND EXISTS (
    SELECT 1 FROM "TrainerSalaryAllocation" a JOIN "TrainerPayout" p ON p.id = a."statementId"
    JOIN "StaffProfile" s ON s.id = NEW."staffId" JOIN "User" u ON u.id = s."userId"
    WHERE (p."trainerId" = u."trainerId" OR p."staffId" = s.id)
      AND p."periodStart" <= NEW."periodEnd" AND p."periodEnd" >= NEW."periodStart"
  ) THEN
    RAISE EXCEPTION 'Период уже оплачен' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PayrollCalculation_A_allocated_salary" BEFORE INSERT OR UPDATE ON "PayrollCalculation"
FOR EACH ROW EXECUTE FUNCTION guard_allocated_legacy_payroll();

COMMIT;
