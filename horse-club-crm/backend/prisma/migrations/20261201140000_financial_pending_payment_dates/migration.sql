CREATE OR REPLACE FUNCTION guard_cash_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  row_data jsonb;
  rows jsonb[];
  before_row jsonb;
  after_row jsonb;
  effective_at timestamptz;
  service_at timestamptz;
  settlement_fields constant text[] := ARRAY[
    'status', 'paidAt', 'updatedAt', 'cashierId', 'shiftId', 'method',
    'acquiringFee', 'acquiringPercent', 'netAmount', 'cashGiven', 'cashChange', 'requestId'
  ];
BEGIN
  IF TG_OP='DELETE' AND audited_trainer_reset() THEN RETURN OLD; END IF;
  IF TG_OP <> 'INSERT' THEN before_row := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN after_row := to_jsonb(NEW); END IF;
  rows := CASE WHEN TG_OP='INSERT' THEN ARRAY[after_row]
    WHEN TG_OP='DELETE' THEN ARRAY[before_row] ELSE ARRAY[before_row, after_row] END;
  FOREACH row_data IN ARRAY rows LOOP
    effective_at := COALESCE((row_data->>'date')::timestamptz, (row_data->>'paidAt')::timestamptz, (row_data->>'createdAt')::timestamptz);
    IF TG_TABLE_NAME='Payment' THEN
      -- A pending invoice can settle in an open period when its origin and gross amount are unchanged.
      IF TG_OP='UPDATE' AND row_data->>'status'='PENDING' AND after_row->>'status'='PAID'
        AND after_row->>'paidAt' IS NOT NULL AND before_row-settlement_fields = after_row-settlement_fields
        THEN CONTINUE; END IF;

      -- Pending lesson charges belong to the service date, including their cancellation during settlement.
      IF row_data->>'bookingId' IS NOT NULL AND (
        row_data->>'status'='PENDING' OR
        (TG_OP='UPDATE' AND before_row->>'status'='PENDING' AND row_data->>'status'='CANCELLED')
      ) THEN
        SELECT COALESCE(l."startTime", b."startTime") INTO service_at
          FROM "Booking" b LEFT JOIN "Lesson" l ON l.id = b."lessonId"
          WHERE b.id = (row_data->>'bookingId')::uuid;
        effective_at := COALESCE(service_at, effective_at);
      END IF;
    END IF;
    PERFORM assert_financial_period_open(effective_at);
  END LOOP;
  IF TG_TABLE_NAME='Expense' AND TG_OP<>'DELETE' AND after_row->>'refundPaymentId' IS NOT NULL THEN
    PERFORM assert_financial_period_open((SELECT COALESCE("paidAt","createdAt") FROM "Payment" WHERE id=(after_row->>'refundPaymentId')::uuid));
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
