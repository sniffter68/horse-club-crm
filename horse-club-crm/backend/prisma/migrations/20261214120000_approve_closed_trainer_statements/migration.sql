BEGIN;

CREATE FUNCTION is_payroll_month_closed(end_date date) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM "MonthlyFinancialClosing"
    WHERE make_date(year, month, 1) + interval '1 month' > end_date
  );
$$;

CREATE FUNCTION is_closed_trainer_approval(before_row jsonb, after_row jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT before_row->>'status' = 'DRAFT'
    AND after_row->>'status' = 'APPROVED'
    AND is_payroll_month_closed((before_row->>'periodEnd')::date)
    AND before_row - 'status' - 'updatedAt' = after_row - 'status' - 'updatedAt';
$$;

-- A saved trainer statement may be approved without modifying its accrual.
-- Leave identity, overlap, expense and paid-row checks in place.
DO $$
DECLARE definition text;
DECLARE settlement_check text := 'is_payroll_settlement(to_jsonb(OLD),to_jsonb(NEW))';
BEGIN
  SELECT pg_get_functiondef('guard_trainer_statement()'::regprocedure) INTO definition;
  IF strpos(definition, settlement_check) = 0 THEN
    RAISE EXCEPTION 'Missing settlement checks in guard_trainer_statement';
  END IF;
  EXECUTE replace(definition, settlement_check,
    '(' || settlement_check || ' OR is_closed_trainer_approval(to_jsonb(OLD),to_jsonb(NEW)))');
END $$;

CREATE OR REPLACE FUNCTION guard_payroll_closed_period_first() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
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
