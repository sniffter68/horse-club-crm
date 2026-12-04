BEGIN;

ALTER TABLE "VetEvent" ADD COLUMN "sourceVetRecordId" UUID;
CREATE UNIQUE INDEX "VetEvent_sourceVetRecordId_key" ON "VetEvent"("sourceVetRecordId");
ALTER TABLE "VetEvent" ADD CONSTRAINT "VetEvent_sourceVetRecordId_fkey"
  FOREIGN KEY ("sourceVetRecordId") REFERENCES "VetRecord"(id) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE FUNCTION calendar_type_for_record(kind "VetRecordType") RETURNS "VetEventType"
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT (CASE kind
    WHEN 'VACCINATION' THEN 'vaccination' WHEN 'DEWORMING' THEN 'deworming'
    WHEN 'FARRIER' THEN 'shoeing' WHEN 'EXAMINATION' THEN 'vet_check'
    WHEN 'DENTAL' THEN 'dentist' ELSE kind::text
  END)::"VetEventType"
$$;

CREATE FUNCTION normalize_vet_title(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  -- Case folding for Russian titles also works in databases initialized with the C locale.
  SELECT lower(translate(btrim(value),
    'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ',
    'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'))
$$;

-- A newer record supersedes the pending deadline of a named procedure.
-- Completed events are history, even if an earlier record is edited later.
CREATE FUNCTION refresh_vet_record_chain(horse_id uuid, kind "VetRecordType", procedure_title text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE latest "VetRecord"%ROWTYPE;
BEGIN
  SELECT * INTO latest FROM "VetRecord"
  WHERE "horseId"=horse_id AND type=kind AND normalize_vet_title(title)=procedure_title
  ORDER BY "performedAt" DESC, "createdAt" DESC, id DESC LIMIT 1;

  DELETE FROM "VetEvent" pending USING "VetEvent" completed, "VetRecord" record
  WHERE pending."predecessorId"=completed.id AND pending.status<>'completed'
    AND completed."sourceVetRecordId"=record.id AND record."horseId"=horse_id
    AND record.type=kind AND normalize_vet_title(record.title)=procedure_title
    AND (record.id<>latest.id OR latest."nextDueDate" IS NULL);

  IF latest."nextDueDate" IS NOT NULL THEN
    INSERT INTO "VetEvent" (id,"horseId",type,"eventDate","predecessorId")
    VALUES (gen_random_uuid(),horse_id,calendar_type_for_record(kind),latest."nextDueDate",latest.id)
    ON CONFLICT ("predecessorId") DO UPDATE SET
      "horseId"=EXCLUDED."horseId", type=EXCLUDED.type, "eventDate"=EXCLUDED."eventDate"
    WHERE "VetEvent".status<>'completed'
      AND ("VetEvent"."horseId","VetEvent".type,"VetEvent"."eventDate")
        IS DISTINCT FROM (EXCLUDED."horseId",EXCLUDED.type,EXCLUDED."eventDate");
  END IF;
END $$;

CREATE FUNCTION project_vet_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE latest_id uuid; pending_id uuid;
BEGIN
  IF TG_OP='DELETE' THEN
    PERFORM refresh_vet_record_chain(OLD."horseId",OLD.type,normalize_vet_title(OLD.title));
    RETURN NULL;
  END IF;

  IF TG_OP='INSERT' AND NOT EXISTS (SELECT 1 FROM "VetEvent" WHERE id=NEW.id) THEN
    SELECT id INTO latest_id FROM "VetRecord"
    WHERE "horseId"=NEW."horseId" AND type=NEW.type AND normalize_vet_title(title)=normalize_vet_title(NEW.title)
    ORDER BY "performedAt" DESC,"createdAt" DESC,id DESC LIMIT 1;
    IF latest_id=NEW.id THEN
      SELECT pending.id INTO pending_id
      FROM "VetRecord" previous
      JOIN "VetEvent" pending ON pending."predecessorId"=previous.id AND pending.status<>'completed'
      WHERE previous."horseId"=NEW."horseId" AND previous.type=NEW.type
        AND normalize_vet_title(previous.title)=normalize_vet_title(NEW.title)
      ORDER BY previous."performedAt" DESC,previous."createdAt" DESC,previous.id DESC LIMIT 1;
      -- A result entered in the journal fulfils the current appointment in the same chain.
      UPDATE "VetEvent" SET id=NEW.id WHERE id=pending_id;
    END IF;
  END IF;

  IF TG_OP='UPDATE' AND (OLD."horseId",OLD.type,normalize_vet_title(OLD.title))
    IS DISTINCT FROM (NEW."horseId",NEW.type,normalize_vet_title(NEW.title)) THEN
    -- Moving a record to another procedure detaches it from the previous chain.
    UPDATE "VetEvent" SET "predecessorId"=NULL WHERE id=NEW.id AND "predecessorId" IS NOT NULL;
    UPDATE "VetEvent" SET "predecessorId"=NULL WHERE "predecessorId"=NEW.id AND status='completed';
    PERFORM refresh_vet_record_chain(OLD."horseId",OLD.type,normalize_vet_title(OLD.title));
  ELSIF TG_OP='UPDATE' AND NEW."performedAt" IS DISTINCT FROM OLD."performedAt" THEN
    -- A corrected date can move an entry ahead of its successor or behind its predecessor.
    UPDATE "VetEvent" event SET "predecessorId"=NULL FROM "VetRecord" previous
    WHERE event.id=NEW.id AND event."predecessorId"=previous.id
      AND (previous."performedAt",previous."createdAt",previous.id) >= (NEW."performedAt",NEW."createdAt",NEW.id);
    UPDATE "VetEvent" event SET "predecessorId"=NULL FROM "VetRecord" successor
    WHERE event."predecessorId"=NEW.id AND event.id=successor.id
      AND (successor."performedAt",successor."createdAt",successor.id) <= (NEW."performedAt",NEW."createdAt",NEW.id);
  END IF;

  INSERT INTO "VetEvent" (id,"horseId",type,"eventDate","nextDueDate","performedBy",notes,status,"sourceVetRecordId")
  VALUES (NEW.id,NEW."horseId",calendar_type_for_record(NEW.type),NEW."performedAt",NEW."nextDueDate",NEW.specialist,NEW.notes,'completed',NEW.id)
  ON CONFLICT (id) DO UPDATE SET "horseId"=EXCLUDED."horseId",type=EXCLUDED.type,
    "eventDate"=EXCLUDED."eventDate","nextDueDate"=EXCLUDED."nextDueDate","performedBy"=EXCLUDED."performedBy",
    notes=EXCLUDED.notes,status='completed',"sourceVetRecordId"=NEW.id;
  PERFORM refresh_vet_record_chain(NEW."horseId",NEW.type,normalize_vet_title(NEW.title));
  RETURN NULL;
END $$;

CREATE TRIGGER "VetRecord_calendar_projection"
AFTER INSERT OR UPDATE ON "VetRecord" FOR EACH ROW EXECUTE FUNCTION project_vet_record();

CREATE FUNCTION delete_vet_projection(event_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "VetEvent" SET "predecessorId"=NULL WHERE "predecessorId"=event_id AND status='completed';
  DELETE FROM "VetEvent" WHERE id=event_id;
END $$;

CREATE FUNCTION remove_vet_record_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM delete_vet_projection(OLD.id);
  RETURN OLD;
END $$;

CREATE TRIGGER "VetRecord_remove_calendar_projection"
BEFORE DELETE ON "VetRecord" FOR EACH ROW EXECUTE FUNCTION remove_vet_record_projection();
CREATE TRIGGER "VetRecord_refresh_calendar_after_delete"
AFTER DELETE ON "VetRecord" FOR EACH ROW EXECUTE FUNCTION project_vet_record();

-- A legacy log has no procedure title, so its chain is scoped to horse and type.
CREATE FUNCTION refresh_health_log_chain(horse_id uuid, kind "HealthLogType")
RETURNS void LANGUAGE plpgsql AS $$
DECLARE latest "HorseHealthLog"%ROWTYPE; event_id uuid; event_type "VetEventType";
BEGIN
  SELECT * INTO latest FROM "HorseHealthLog" WHERE "horseId"=horse_id AND type=kind
  ORDER BY "occurredAt" DESC,"createdAt" DESC,id DESC LIMIT 1;
  DELETE FROM "VetEvent" pending USING "VetEvent" completed,"HorseHealthLog" log
  WHERE pending."predecessorId"=completed.id AND pending.status<>'completed'
    AND completed."sourceHealthLogId"=log.id AND log."horseId"=horse_id AND log.type=kind
    AND (log.id<>latest.id OR latest."nextDueAt" IS NULL);
  IF latest."nextDueAt" IS NOT NULL THEN
    SELECT id,type INTO event_id,event_type FROM "VetEvent" WHERE "sourceHealthLogId"=latest.id;
    IF event_id IS NOT NULL THEN
      INSERT INTO "VetEvent" (id,"horseId",type,"eventDate","predecessorId")
      VALUES (gen_random_uuid(),horse_id,event_type,latest."nextDueAt",event_id)
      ON CONFLICT ("predecessorId") DO UPDATE SET
        "horseId"=EXCLUDED."horseId", type=EXCLUDED.type, "eventDate"=EXCLUDED."eventDate"
      WHERE "VetEvent".status<>'completed'
        AND ("VetEvent"."horseId","VetEvent".type,"VetEvent"."eventDate")
          IS DISTINCT FROM (EXCLUDED."horseId",EXCLUDED.type,EXCLUDED."eventDate");
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION project_horse_health_log() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind "VetEventType"; event_id uuid;
BEGIN
  IF TG_OP='DELETE' THEN
    PERFORM refresh_health_log_chain(OLD."horseId",OLD.type);
    RETURN NULL;
  END IF;
  kind := CASE NEW.type WHEN 'VACCINATION' THEN 'vaccination' WHEN 'FARRIER' THEN 'shoeing'
    WHEN 'DEWORMING' THEN 'deworming' ELSE 'vet_check' END;
  INSERT INTO "VetEvent" (id,"horseId",type,"eventDate","nextDueDate",notes,status,"sourceHealthLogId")
  VALUES (NEW.id,NEW."horseId",kind,NEW."occurredAt",NEW."nextDueAt",NEW.notes,'completed',NEW.id)
  ON CONFLICT ("sourceHealthLogId") DO UPDATE SET "horseId"=EXCLUDED."horseId",type=EXCLUDED.type,
    "eventDate"=EXCLUDED."eventDate","nextDueDate"=EXCLUDED."nextDueDate",notes=EXCLUDED.notes
  RETURNING id INTO event_id;
  IF TG_OP='UPDATE' AND (OLD."horseId",OLD.type) IS DISTINCT FROM (NEW."horseId",NEW.type) THEN
    UPDATE "VetEvent" SET "predecessorId"=NULL WHERE "predecessorId"=event_id AND status='completed';
    PERFORM refresh_health_log_chain(OLD."horseId",OLD.type);
  END IF;
  PERFORM refresh_health_log_chain(NEW."horseId",NEW.type);
  RETURN NULL;
END $$;

CREATE FUNCTION remove_health_log_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM delete_vet_projection((SELECT id FROM "VetEvent" WHERE "sourceHealthLogId"=OLD.id));
  RETURN OLD;
END $$;
CREATE TRIGGER "HorseHealthLog_remove_vet_projection"
BEFORE DELETE ON "HorseHealthLog" FOR EACH ROW EXECUTE FUNCTION remove_health_log_projection();
CREATE TRIGGER "HorseHealthLog_refresh_calendar_after_delete"
AFTER DELETE ON "HorseHealthLog" FOR EACH ROW EXECUTE FUNCTION project_horse_health_log();

-- Remove obsolete projections left by deletions before this migration.
SELECT delete_vet_projection(event.id) FROM "VetEvent" event
WHERE event."sourceHealthLogId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "HorseHealthLog" log WHERE log.id=event."sourceHealthLogId");
ALTER TABLE "VetEvent" ADD CONSTRAINT "VetEvent_sourceHealthLogId_fkey"
  FOREIGN KEY ("sourceHealthLogId") REFERENCES "HorseHealthLog"(id) ON DELETE SET NULL ON UPDATE CASCADE;
SELECT refresh_health_log_chain(chain."horseId",chain.type)
FROM (SELECT DISTINCT "horseId",type FROM "HorseHealthLog") chain;

-- Project all completed records first, then add only the active deadlines.
INSERT INTO "VetEvent" (id,"horseId",type,"eventDate","nextDueDate","performedBy",notes,status,"sourceVetRecordId")
SELECT id,"horseId",calendar_type_for_record(type),"performedAt","nextDueDate",specialist,notes,'completed',id FROM "VetRecord";

INSERT INTO "VetEvent" (id,"horseId",type,"eventDate","predecessorId")
SELECT gen_random_uuid(),"horseId",calendar_type_for_record(type),"nextDueDate",id
FROM (
  SELECT DISTINCT ON ("horseId",type,normalize_vet_title(title)) *
  FROM "VetRecord" ORDER BY "horseId",type,normalize_vet_title(title),"performedAt" DESC,"createdAt" DESC,id DESC
) latest WHERE "nextDueDate" IS NOT NULL;

COMMIT;
