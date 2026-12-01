BEGIN;
ALTER TABLE "MonthlyFinancialClosing" ADD COLUMN "ledgerSnapshot" jsonb NOT NULL DEFAULT '{}';
ALTER TABLE "OpeningBalance" ADD COLUMN "ledgerSnapshot" jsonb NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION assert_financial_period_open(at_time timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d timestamp; month_name text;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(6842026);
  d := at_time AT TIME ZONE 'Europe/Moscow';
  -- Earlier operations also determine the opening balance of a closed month.
  IF EXISTS (SELECT 1 FROM "MonthlyFinancialClosing" WHERE make_date(year,month,1) + interval '1 month' > d)
    OR EXISTS (SELECT 1 FROM "FinancialPeriodClosing" WHERE "periodStart"<=at_time AND "periodEnd">at_time) THEN
    month_name := (ARRAY['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'])[EXTRACT(MONTH FROM d)::int];
    RAISE EXCEPTION 'Период % % закрыт. Изменение операций запрещено', month_name, EXTRACT(YEAR FROM d)::int USING ERRCODE='23514';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION assert_payroll_month_open(start_date date, end_date date) RETURNS void LANGUAGE plpgsql AS $$
DECLARE at_time timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(6842026);
  SELECT d INTO at_time FROM (
    SELECT make_date(year,month,1)::timestamp AT TIME ZONE 'Europe/Moscow' AS d FROM "MonthlyFinancialClosing"
    UNION ALL SELECT "periodStart" FROM "FinancialPeriodClosing"
  ) periods WHERE d < (end_date + 1)::timestamp AT TIME ZONE 'Europe/Moscow'
    AND (d AT TIME ZONE 'Europe/Moscow')::date >= start_date ORDER BY d LIMIT 1;
  PERFORM assert_financial_period_open(start_date::timestamp AT TIME ZONE 'Europe/Moscow');
  IF at_time IS NOT NULL THEN PERFORM assert_financial_period_open(at_time); END IF;
END $$;

-- Guard both original and target dates, including charges posted later for an old billing month.
CREATE FUNCTION guard_dated_financial_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data jsonb; at_time timestamptz; rows jsonb[];
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  rows := CASE WHEN TG_OP='INSERT' THEN ARRAY[to_jsonb(NEW)] WHEN TG_OP='DELETE' THEN ARRAY[to_jsonb(OLD)] ELSE ARRAY[to_jsonb(OLD),to_jsonb(NEW)] END;
  FOREACH row_data IN ARRAY rows LOOP
    at_time := COALESCE((row_data->>'performedAt')::timestamptz,
      ((row_data->>'billingMonth') || '-01')::timestamp AT TIME ZONE 'Europe/Moscow',
      (row_data->>'recognizedAt')::timestamptz, (row_data->>'openedAt')::timestamptz,
      (row_data->>'createdAt')::timestamptz);
    IF row_data->>'boardingDailyLogId' IS NOT NULL THEN
      SELECT "performedAt" INTO at_time FROM "BoardingDailyLog" WHERE id=(row_data->>'boardingDailyLogId')::uuid;
    END IF;
    IF row_data->>'lessonId' IS NOT NULL THEN
      SELECT "startTime" INTO at_time FROM "Lesson" WHERE id=(row_data->>'lessonId')::uuid;
    END IF;
    IF row_data->>'bookingId' IS NOT NULL AND COALESCE(row_data->>'transactionType','') <> 'purchase' THEN
      SELECT COALESCE(l."startTime",b."startTime") INTO at_time FROM "Booking" b LEFT JOIN "Lesson" l ON l.id=b."lessonId" WHERE b.id=(row_data->>'bookingId')::uuid;
    END IF;
    PERFORM assert_financial_period_open(at_time);
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "BoardingDailyLog_period" BEFORE INSERT OR UPDATE OR DELETE ON "BoardingDailyLog" FOR EACH ROW EXECUTE FUNCTION guard_dated_financial_row();
CREATE TRIGGER "LedgerTransaction_period_all" BEFORE INSERT OR UPDATE OR DELETE ON "LedgerTransaction" FOR EACH ROW EXECUTE FUNCTION guard_dated_financial_row();
CREATE TRIGGER "MembershipOp_period_all" BEFORE INSERT OR UPDATE OR DELETE ON "MembershipOp" FOR EACH ROW EXECUTE FUNCTION guard_dated_financial_row();
CREATE TRIGGER "RevenueRecognition_period_insert" BEFORE INSERT ON "RevenueRecognition" FOR EACH ROW EXECUTE FUNCTION guard_dated_financial_row();
CREATE TRIGGER "CashShift_period_all" BEFORE INSERT OR UPDATE OR DELETE ON "CashShift" FOR EACH ROW EXECUTE FUNCTION guard_dated_financial_row();

CREATE FUNCTION guard_membership_valuation_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND (NEW."totalPrice",NEW."pricePerLesson",NEW."totalLessons",NEW."cancelledAt",NEW."deletedAt",NEW."createdAt",NEW."clientId")
    IS NOT DISTINCT FROM (OLD."totalPrice",OLD."pricePerLesson",OLD."totalLessons",OLD."cancelledAt",OLD."deletedAt",OLD."createdAt",OLD."clientId") THEN RETURN NEW; END IF;
  IF TG_OP<>'INSERT' THEN PERFORM assert_financial_period_open(OLD."createdAt"); END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  PERFORM assert_financial_period_open(NEW."createdAt");
  RETURN NEW;
END $$;
CREATE TRIGGER "Membership_valuation_period" BEFORE INSERT OR UPDATE OR DELETE ON "Membership" FOR EACH ROW EXECUTE FUNCTION guard_membership_valuation_period();

-- Archiving changes balance calculations and must obey exactly the same boundary.
CREATE OR REPLACE FUNCTION guard_cash_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data jsonb; rows jsonb[];
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  rows := CASE WHEN TG_OP='INSERT' THEN ARRAY[to_jsonb(NEW)] WHEN TG_OP='DELETE' THEN ARRAY[to_jsonb(OLD)] ELSE ARRAY[to_jsonb(OLD),to_jsonb(NEW)] END;
  FOREACH row_data IN ARRAY rows LOOP
    -- Collecting a debt in a new month is allowed; the original invoice is retained.
    IF TG_TABLE_NAME='Payment' AND TG_OP='UPDATE' AND to_jsonb(OLD)->>'status'='PENDING' AND to_jsonb(NEW)->>'status'='PAID'
      AND (to_jsonb(OLD)-'status'-'paidAt'-'updatedAt'-'cashierId'-'shiftId'-'method') = (to_jsonb(NEW)-'status'-'paidAt'-'updatedAt'-'cashierId'-'shiftId'-'method')
      AND row_data->>'status'='PENDING' THEN CONTINUE; END IF;
    PERFORM assert_financial_period_open(COALESCE((row_data->>'date')::timestamptz,(row_data->>'paidAt')::timestamptz,(row_data->>'createdAt')::timestamptz));
  END LOOP;
  IF TG_TABLE_NAME='Expense' AND TG_OP<>'DELETE' AND to_jsonb(NEW)->>'refundPaymentId' IS NOT NULL THEN
    PERFORM assert_financial_period_open((SELECT COALESCE("paidAt","createdAt") FROM "Payment" WHERE id=(to_jsonb(NEW)->>'refundPaymentId')::uuid));
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

-- Settlement may happen after closing, but cannot rewrite the frozen accrual.
CREATE FUNCTION is_payroll_settlement(before_row jsonb, after_row jsonb) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  IF ((before_row->>'status'='APPROVED' AND after_row->>'status'='PAID')
      OR (before_row->>'isPaid'='false' AND after_row->>'isPaid'='true'))
    AND after_row->>'paidAt' IS NOT NULL
    AND (before_row-'status'-'isPaid'-'paidAt'-'expenseId'-'updatedAt') = (after_row-'status'-'isPaid'-'paidAt'-'expenseId'-'updatedAt') THEN
    PERFORM assert_financial_period_open((after_row->>'paidAt')::timestamptz);
    RETURN true;
  END IF;
  RETURN false;
END $$;

-- Preserve all existing identity, overlap and expense checks in both payroll guards.
DO $$
DECLARE name text; definition text;
BEGIN
  FOREACH name IN ARRAY ARRAY['guard_trainer_statement','guard_legacy_payroll_period'] LOOP
    SELECT pg_get_functiondef((name || '()')::regprocedure) INTO definition;
    definition := replace(definition,
      'PERFORM assert_payroll_month_open(OLD."periodStart", OLD."periodEnd");',
      'IF TG_OP <> ''UPDATE'' OR NOT is_payroll_settlement(to_jsonb(OLD),to_jsonb(NEW)) THEN PERFORM assert_payroll_month_open(OLD."periodStart", OLD."periodEnd"); END IF;');
    definition := replace(definition,
      'PERFORM assert_payroll_month_open(NEW."periodStart", NEW."periodEnd");',
      'IF TG_OP <> ''UPDATE'' OR NOT is_payroll_settlement(to_jsonb(OLD),to_jsonb(NEW)) THEN PERFORM assert_payroll_month_open(NEW."periodStart", NEW."periodEnd"); END IF;');
    EXECUTE definition;
  END LOOP;
END $$;

-- Run the period check before the existing paid/overlap guards, so closed
-- periods report the month-specific error even for an already paid statement.
CREATE FUNCTION guard_payroll_closed_period_first() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND is_payroll_settlement(to_jsonb(OLD),to_jsonb(NEW)) THEN RETURN NEW; END IF;
  IF TG_OP<>'INSERT' THEN PERFORM assert_payroll_month_open(OLD."periodStart",OLD."periodEnd"); END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  PERFORM assert_payroll_month_open(NEW."periodStart",NEW."periodEnd");
  RETURN NEW;
END $$;
CREATE TRIGGER "TrainerPayout_A_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "TrainerPayout" FOR EACH ROW EXECUTE FUNCTION guard_payroll_closed_period_first();
CREATE TRIGGER "PayrollCalculation_A_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "PayrollCalculation" FOR EACH ROW EXECUTE FUNCTION guard_payroll_closed_period_first();

-- Standalone resource bookings have no Lesson/Service join: use their agreed price.
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('post_booking_revenue(uuid,timestamptz,uuid,numeric,uuid)'::regprocedure) INTO definition;
  EXECUTE replace(definition,'COALESCE(s.price, 0) INTO nominal_price','COALESCE(s.price, one_off_cost, 0) INTO nominal_price');
END $$;
COMMIT;
