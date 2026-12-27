BEGIN;

-- A standalone monthly report permits audited corrections. An explicit MONTH
-- closing also freezes the original receipt, including its description.
CREATE FUNCTION guard_explicit_month_cash() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE at_time timestamptz;
BEGIN
  IF TG_TABLE_NAME = 'Payment' THEN
    at_time := COALESCE(OLD."paidAt", OLD."createdAt");
  ELSE
    at_time := NEW.date;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(6842026);
  IF EXISTS (SELECT 1 FROM "FinancialPeriodClosing"
    WHERE type = 'MONTH' AND "periodStart" <= at_time AND at_time < "periodEnd") THEN
    PERFORM assert_cash_operation_open(at_time);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "Payment_explicit_month_correction"
  BEFORE UPDATE OF amount, method, "paidAt", description, notes ON "Payment"
  FOR EACH ROW WHEN (OLD.status = 'PAID' AND NEW.status = 'PAID')
  EXECUTE FUNCTION guard_explicit_month_cash();
CREATE TRIGGER "Expense_explicit_month_posting"
  BEFORE INSERT OR UPDATE OF date ON "Expense"
  FOR EACH ROW EXECUTE FUNCTION guard_explicit_month_cash();

-- Use the exact accrual interval. A later closing cannot freeze earlier months.
CREATE OR REPLACE FUNCTION is_payroll_month_closed(end_date date) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM "FinancialPeriodClosing"
    WHERE type = 'MONTH'
      AND "periodStart" <= end_date::timestamp AT TIME ZONE 'Europe/Moscow'
      AND "periodEnd" > end_date::timestamp AT TIME ZONE 'Europe/Moscow');
$$;

CREATE OR REPLACE FUNCTION assert_payroll_month_open(start_date date, end_date date) RETURNS void LANGUAGE plpgsql AS $$
DECLARE closed_at timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(6842026);
  SELECT "periodStart" INTO closed_at FROM "FinancialPeriodClosing"
    WHERE type IN ('SHIFT', 'MONTH')
      AND "periodStart" < (end_date + 1)::timestamp AT TIME ZONE 'Europe/Moscow'
      AND "periodEnd" > start_date::timestamp AT TIME ZONE 'Europe/Moscow'
    ORDER BY "periodStart" LIMIT 1;
  IF closed_at IS NOT NULL THEN
    PERFORM assert_cash_operation_open(closed_at);
  END IF;
END $$;

COMMIT;
