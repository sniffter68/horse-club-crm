-- Apply the agreed price only to new recognitions. Keep existing postings and
-- the fixed-visit rounding allocation intact.
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('post_booking_revenue(uuid,timestamptz,uuid,numeric,uuid)'::regprocedure) INTO definition;
  IF position('COALESCE(s.price, one_off_cost, 0)' in definition) = 0 THEN
    RAISE EXCEPTION 'Unexpected post_booking_revenue definition';
  END IF;
  definition := replace(definition, 'COALESCE(s.price, one_off_cost, 0)', 'COALESCE(one_off_cost, s.price, 0)');
  definition := replace(definition, 'INSERT INTO "RevenueRecognition" ("bookingId", "membershipId", "amount", "recognizedAt", "createdById")',
    'INSERT INTO "RevenueRecognition" ("bookingId", "membershipId", "amount", "recognizedAt", "createdById", type)');
  definition := replace(definition, 'COALESCE(earned, 0), at_time, actor_id)',
    'COALESCE(earned, 0), at_time, actor_id, CASE WHEN EXISTS (SELECT 1 FROM "Booking" WHERE id = booking_id AND status = ''no_show'') THEN ''NO_SHOW_VISIT'' ELSE ''REVENUE_RECOGNITION'' END)');
  definition := replace(definition, 'type IN (''REVENUE_RECOGNITION'',', 'type IN (''NO_SHOW_VISIT'', ''REVENUE_RECOGNITION'',');
  definition := replace(definition, 'type IN (''REVENUE_REVERSAL'',', 'type IN (''NO_SHOW_VISIT_REVERSAL'', ''REVENUE_REVERSAL'',');
  EXECUTE definition;
END $$;

CREATE OR REPLACE FUNCTION lesson_accrual() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b "Booking";
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW."startTime" IS NOT DISTINCT FROM OLD."startTime" THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    PERFORM assert_financial_period_open(OLD."startTime");
    IF NEW."startTime" <> OLD."startTime" AND EXISTS (
      SELECT 1 FROM "MonthlyFinancialClosing" c WHERE c.status = 'CLOSED'
        AND c.year = EXTRACT(YEAR FROM OLD."startTime" AT TIME ZONE 'Europe/Moscow')
        AND c.month = EXTRACT(MONTH FROM OLD."startTime" AT TIME ZONE 'Europe/Moscow')
    ) THEN
      RAISE EXCEPTION 'Нельзя перенести занятие из закрытого месяца' USING ERRCODE = '23514';
    END IF;
    IF OLD.status = 'COMPLETED' AND NEW.status <> 'CANCELLED' AND (NEW.status <> OLD.status OR NEW."startTime" <> OLD."startTime") THEN
      RAISE EXCEPTION 'Проведённое занятие можно только отменить' USING ERRCODE = '23514';
    END IF;
  END IF;
  PERFORM assert_financial_period_open(NEW."startTime");
  -- Existing payroll imports can insert historical, already-final lesson rows.
  IF (TG_OP = 'UPDATE' OR NEW.status = 'SCHEDULED') AND (EXISTS (
    SELECT 1 FROM "MonthlyFinancialClosing" c
      WHERE c.status = 'CLOSED'
        AND c.year = EXTRACT(YEAR FROM NEW."startTime" AT TIME ZONE 'Europe/Moscow')
        AND c.month = EXTRACT(MONTH FROM NEW."startTime" AT TIME ZONE 'Europe/Moscow')
  ) OR EXISTS (
    SELECT 1 FROM "FinancialPeriodClosing" c
      WHERE c."periodStart" <= NEW."startTime" AND c."periodEnd" > NEW."startTime"
  )) THEN
    RAISE EXCEPTION 'Финансовый период закрыт. Изменение занятия запрещено' USING ERRCODE = '23514';
  END IF;
  FOR b IN SELECT * FROM "Booking" WHERE "lessonId" = NEW.id ORDER BY id LOOP
    IF NEW.status = 'COMPLETED' AND b.status NOT IN ('cancelled_club','cancelled_client','penalty_cancellation','no_show') AND b."attendanceStatus" <> 'NO_SHOW' THEN
      PERFORM post_booking_revenue(b.id, NEW."startTime", b."membershipId", b."costAmount", NEW."financialActorId");
    ELSIF NEW.status = 'NO_SHOW' AND b.status = 'no_show' THEN
      -- A no-show earns a penalty only for an actual debit or retained receipt.
      IF b."membershipId" IS NOT NULL AND EXISTS (
        SELECT 1 FROM "MembershipOp" op WHERE op."lessonId" = NEW.id AND op."membershipId" = b."membershipId"
          AND op.type = 'DEBIT' AND (op."attendeeClientId" = b."clientId" OR op."attendeeClientId" IS NULL)
      ) THEN
        PERFORM post_booking_revenue(b.id, CURRENT_TIMESTAMP, b."membershipId", b."costAmount", NEW."financialActorId");
      ELSE
        INSERT INTO "RevenueRecognition" ("bookingId", type, amount, "recognizedAt", "createdById")
        SELECT b.id, 'NO_SHOW_RETENTION', SUM(p.amount), CURRENT_TIMESTAMP, NEW."financialActorId"
        FROM "Payment" p LEFT JOIN "Expense" e ON e."refundPaymentId" = p.id
        WHERE p."bookingId" = b.id AND p.status = 'PAID' AND p."archivedAt" IS NULL AND e.id IS NULL
        HAVING SUM(p.amount) > 0
        ON CONFLICT ("bookingId", type) DO NOTHING;
      END IF;
    ELSIF NEW.status = 'CANCELLED' THEN
      PERFORM reverse_booking_revenue(b.id);
      INSERT INTO "RevenueRecognition" ("bookingId", "membershipId", type, amount, "recognizedAt", "createdById")
      SELECT b.id, "membershipId", 'NO_SHOW_VISIT_REVERSAL', -amount, "recognizedAt", NEW."financialActorId"
        FROM "RevenueRecognition" WHERE "bookingId" = b.id AND type = 'NO_SHOW_VISIT'
        ON CONFLICT ("bookingId", type) DO NOTHING;
      INSERT INTO "RevenueRecognition" ("bookingId", type, amount, "recognizedAt", "createdById")
      SELECT b.id, 'NO_SHOW_RETENTION_REVERSAL', -amount, "recognizedAt", NEW."financialActorId"
        FROM "RevenueRecognition" WHERE "bookingId" = b.id AND type = 'NO_SHOW_RETENTION'
        ON CONFLICT ("bookingId", type) DO NOTHING;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
