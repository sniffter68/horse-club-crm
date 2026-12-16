BEGIN;

-- Monthly reports remain available as historical snapshots.
CREATE OR REPLACE FUNCTION assert_financial_period_open(at_time timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d timestamp; month_name text;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(6842026);
  IF EXISTS (
    SELECT 1 FROM "FinancialPeriodClosing"
    WHERE type = 'SHIFT' AND "periodStart" <= at_time AND "periodEnd" > at_time
  ) THEN
    d := at_time AT TIME ZONE 'Europe/Moscow';
    month_name := (ARRAY['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'])[EXTRACT(MONTH FROM d)::int];
    RAISE EXCEPTION 'Период % % закрыт. Изменение операций запрещено', month_name, EXTRACT(YEAR FROM d)::int USING ERRCODE='23514';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION assert_payroll_month_open(start_date date, end_date date) RETURNS void LANGUAGE plpgsql AS $$
DECLARE closed_at timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(6842026);
  SELECT "periodStart" INTO closed_at FROM "FinancialPeriodClosing"
    WHERE type = 'SHIFT'
      AND "periodStart" < (end_date + 1)::timestamp AT TIME ZONE 'Europe/Moscow'
      AND "periodEnd" > start_date::timestamp AT TIME ZONE 'Europe/Moscow'
    ORDER BY "periodStart" LIMIT 1;
  IF closed_at IS NOT NULL THEN
    PERFORM assert_financial_period_open(closed_at);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION is_payroll_month_closed(end_date date) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT false;
$$;

COMMIT;
