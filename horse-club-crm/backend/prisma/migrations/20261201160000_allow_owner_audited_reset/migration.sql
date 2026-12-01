CREATE OR REPLACE FUNCTION audited_trainer_reset() RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM "CashAuditLog" a JOIN "User" u ON u.id = a."actorId"
    WHERE a."requestId"::text = current_setting('horsecrm.operational_reset_id', true)
      AND a.action = 'RESET_ALL_OPERATIONAL_DATA' AND u.role IN ('ADMIN', 'OWNER')
      AND a.xmin::text = pg_current_xact_id()::text
      AND a.details->'snapshot' ? 'trainerPayouts'
      AND a.details->'snapshot' ? 'periodClosings');
$$;
