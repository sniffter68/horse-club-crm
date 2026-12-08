CREATE OR REPLACE FUNCTION guard_membership_valuation_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cancellation_fields constant text[] := ARRAY['cancelledAt', 'deletedAt', 'status', 'remainedLessons', 'remainingUnits', 'updatedAt'];
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND (NEW."totalPrice",NEW."pricePerLesson",NEW."totalLessons",NEW."cancelledAt",NEW."deletedAt",NEW."createdAt",NEW."clientId")
    IS NOT DISTINCT FROM (OLD."totalPrice",OLD."pricePerLesson",OLD."totalLessons",OLD."cancelledAt",OLD."deletedAt",OLD."createdAt",OLD."clientId") THEN RETURN NEW; END IF;

  -- A first full cancellation is dated separately from the original sale.
  IF TG_OP='UPDATE' AND OLD."cancelledAt" IS NULL AND OLD."deletedAt" IS NULL
    AND OLD.status='active' AND NEW.status='exhausted'
    AND NEW."remainedLessons"=0 AND NEW."remainingUnits"=0
    AND NEW."cancelledAt"=NEW."deletedAt" AND NEW."cancelledAt">=OLD."createdAt"
    AND to_jsonb(OLD)-cancellation_fields = to_jsonb(NEW)-cancellation_fields THEN
    PERFORM assert_financial_period_open(NEW."cancelledAt");
    RETURN NEW;
  END IF;

  IF TG_OP<>'INSERT' THEN PERFORM assert_financial_period_open(OLD."createdAt"); END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  PERFORM assert_financial_period_open(NEW."createdAt");
  RETURN NEW;
END $$;
