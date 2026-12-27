BEGIN;

-- Only new money movements and membership valuation use the monthly guard.
-- Reconciliation is an audit event and cannot close a period.
CREATE FUNCTION assert_cash_operation_open(at_time timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d timestamp;
BEGIN
  PERFORM assert_financial_period_open(at_time);
  d := at_time AT TIME ZONE 'Europe/Moscow';
  IF EXISTS (
    SELECT 1 FROM "MonthlyFinancialClosing"
    WHERE status = 'CLOSED' AND year = EXTRACT(YEAR FROM d) AND month = EXTRACT(MONTH FROM d)
  ) OR EXISTS (
    SELECT 1 FROM "FinancialPeriodClosing"
    WHERE type = 'MONTH' AND "periodStart" <= at_time AND at_time < "periodEnd"
  ) THEN
    RAISE EXCEPTION 'Период % % закрыт. Изменение операций запрещено',
      (ARRAY['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'])[EXTRACT(MONTH FROM d)::int],
      EXTRACT(YEAR FROM d)::int USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION guard_cash_operation_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Payment' THEN
    IF NEW.status <> 'PAID' THEN RETURN NEW; END IF;
    -- Audited corrections of an existing receipt with the same effective date
    -- remain possible. A pending charge is checked on settlement, not issuance.
    IF TG_OP = 'UPDATE' AND OLD.status = 'PAID'
      AND COALESCE(OLD."paidAt", OLD."createdAt") = COALESCE(NEW."paidAt", NEW."createdAt") THEN
      RETURN NEW;
    END IF;
    PERFORM assert_cash_operation_open(COALESCE(NEW."paidAt", NEW."createdAt"));
  ELSE
    IF NEW."operationType" = 'REFUND' THEN
      PERFORM assert_cash_operation_open(NEW.date);
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "Payment_operation_date" BEFORE INSERT OR UPDATE OF status, "paidAt", "createdAt"
  ON "Payment" FOR EACH ROW EXECUTE FUNCTION guard_cash_operation_date();
CREATE TRIGGER "Expense_refund_date" BEFORE INSERT OR UPDATE OF date, "operationType"
  ON "Expense" FOR EACH ROW EXECUTE FUNCTION guard_cash_operation_date();

CREATE OR REPLACE FUNCTION guard_membership_valuation_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cancellation_fields constant text[] := ARRAY['cancelledAt', 'deletedAt', 'status', 'remainedLessons', 'remainingUnits', 'updatedAt'];
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND (NEW."totalPrice",NEW."pricePerLesson",NEW."totalLessons",NEW."cancelledAt",NEW."deletedAt",NEW."createdAt",NEW."clientId")
    IS NOT DISTINCT FROM (OLD."totalPrice",OLD."pricePerLesson",OLD."totalLessons",OLD."cancelledAt",OLD."deletedAt",OLD."createdAt",OLD."clientId") THEN RETURN NEW; END IF;

  -- A first full cancellation is a new operation, not a change to the sale.
  IF TG_OP='UPDATE' AND OLD."cancelledAt" IS NULL AND OLD."deletedAt" IS NULL
    AND OLD.status='active' AND NEW.status='exhausted'
    AND NEW."remainedLessons"=0 AND NEW."remainingUnits"=0
    AND NEW."cancelledAt"=NEW."deletedAt" AND NEW."cancelledAt">=OLD."createdAt"
    AND to_jsonb(OLD)-cancellation_fields = to_jsonb(NEW)-cancellation_fields THEN
    PERFORM assert_cash_operation_open(NEW."cancelledAt");
    RETURN NEW;
  END IF;

  IF TG_OP<>'INSERT' THEN PERFORM assert_cash_operation_open(OLD."createdAt"); END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  PERFORM assert_cash_operation_open(NEW."createdAt");
  RETURN NEW;
END $$;

COMMIT;
