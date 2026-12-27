BEGIN;

-- Payroll ranges are inclusive Moscow calendar dates. Either closing record
-- can exist independently. Only the overlapping month freezes the accrual.
CREATE FUNCTION payroll_closed_at(start_date date, end_date date, include_shifts boolean)
RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT min(closed_start) FROM (
    SELECT "periodStart" AS closed_start FROM "FinancialPeriodClosing"
    WHERE (type = 'MONTH' OR (include_shifts AND type = 'SHIFT'))
      AND "periodStart" < (end_date + 1)::timestamp AT TIME ZONE 'Europe/Moscow'
      AND "periodEnd" > start_date::timestamp AT TIME ZONE 'Europe/Moscow'
    UNION ALL
    SELECT make_date(year, month, 1)::timestamp AT TIME ZONE 'Europe/Moscow'
    FROM "MonthlyFinancialClosing"
    WHERE status = 'CLOSED'
      AND make_date(year, month, 1) <= end_date
      AND make_date(year, month, 1) + interval '1 month' > start_date
  ) periods;
$$;

CREATE OR REPLACE FUNCTION is_payroll_month_closed(end_date date) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT payroll_closed_at(end_date, end_date, false) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION assert_payroll_month_open(start_date date, end_date date) RETURNS void LANGUAGE plpgsql AS $$
DECLARE closed_at timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(6842026);
  closed_at := payroll_closed_at(start_date, end_date, true);
  IF closed_at IS NOT NULL THEN
    PERFORM assert_cash_operation_open(closed_at);
  END IF;
END $$;

-- Keep the existing settlement and expense checks first. A reconciliation
-- links an existing expense and does not post another payment.
CREATE FUNCTION check_payroll_payment_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM assert_cash_operation_open(NEW."paidAt");
  RETURN NEW;
END $$;

CREATE TRIGGER "TrainerPayout_payment_date" AFTER UPDATE OF "paidAt" ON "TrainerPayout"
  FOR EACH ROW WHEN (NEW."paidAt" IS NOT NULL AND NOT NEW."isReconciled")
  EXECUTE FUNCTION check_payroll_payment_date();
CREATE TRIGGER "PayrollCalculation_payment_date" AFTER UPDATE OF "paidAt" ON "PayrollCalculation"
  FOR EACH ROW WHEN (NEW."paidAt" IS NOT NULL)
  EXECUTE FUNCTION check_payroll_payment_date();

-- Preserve the paid statement's immutability error before the period check.
CREATE OR REPLACE FUNCTION guard_payroll_closed_period_first() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  IF TG_OP='DELETE' AND TG_TABLE_NAME='TrainerPayout' AND to_jsonb(OLD)->>'status'='PAID' THEN
    RAISE EXCEPTION 'Выплаченная ведомость неизменяема' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND (
    is_payroll_settlement(to_jsonb(OLD),to_jsonb(NEW))
    OR (TG_TABLE_NAME = 'TrainerPayout' AND is_closed_trainer_approval(to_jsonb(OLD),to_jsonb(NEW)))
  ) THEN RETURN NEW; END IF;
  IF TG_OP<>'INSERT' THEN PERFORM assert_payroll_month_open(OLD."periodStart",OLD."periodEnd"); END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  PERFORM assert_payroll_month_open(NEW."periodStart",NEW."periodEnd");
  RETURN NEW;
END $$;

COMMIT;
