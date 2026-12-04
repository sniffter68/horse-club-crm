BEGIN;

CREATE TABLE "VetProcedureTemplate" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "title" VARCHAR(250) NOT NULL,
  "type" "VetRecordType" NOT NULL,
  "intervalDays" INTEGER CHECK ("intervalDays" BETWEEN 1 AND 3650),
  "reminderDays" INTEGER CHECK ("reminderDays" BETWEEN 0 AND 3650),
  "autoSchedule" BOOLEAN NOT NULL DEFAULT true,
  "quarantineDays" INTEGER CHECK ("quarantineDays" BETWEEN 1 AND 3650),
  "archived" BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE "VetRecord"
  ADD COLUMN "templateId" UUID REFERENCES "VetProcedureTemplate"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "intervalDays" INTEGER,
  ADD COLUMN "reminderDays" INTEGER,
  ADD COLUMN "autoSchedule" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "quarantineDays" INTEGER;
ALTER TABLE "VetEvent"
  ADD COLUMN "templateId" UUID REFERENCES "VetProcedureTemplate"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "skipNextDate" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "procedureTitle" VARCHAR(250),
  ADD COLUMN "intervalDays" INTEGER,
  ADD COLUMN "reminderDays" INTEGER,
  ADD COLUMN "autoSchedule" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "quarantineDays" INTEGER,
  ADD COLUMN "reminderAt" TIMESTAMPTZ(6);
CREATE INDEX "VetRecord_templateId_idx" ON "VetRecord"("templateId");
CREATE INDEX "VetEvent_templateId_idx" ON "VetEvent"("templateId");
CREATE INDEX "VetEvent_reminderAt_idx" ON "VetEvent"("reminderAt");

-- Use the existing club intervals as editable catalog defaults.
INSERT INTO "VetProcedureTemplate" ("title", "type", "intervalDays", "reminderDays") VALUES
  ('Грипп + столбняк', 'VACCINATION', 365, 30),
  ('Сибирская язва', 'VACCINATION', 365, 30),
  ('Бешенство', 'VACCINATION', 365, 30),
  ('Ринопневмония', 'VACCINATION', 365, 30),
  ('Дерматомикозы', 'VACCINATION', 365, 30),
  ('Ивермектин (дегельминтизация)', 'DEWORMING', 90, 14),
  ('Исследование крови на САП / ИНАН', 'BLOOD_TEST', 180, 14),
  ('Случная болезнь', 'BLOOD_TEST', 180, 14),
  ('Бруцеллёз', 'BLOOD_TEST', 180, 14),
  ('Плановая расчистка', 'FARRIER', 45, 7),
  ('Ковка передних копыт', 'FARRIER', 45, 7),
  ('Плановый осмотр', 'EXAMINATION', NULL, NULL),
  ('Лечение по назначению', 'TREATMENT', NULL, NULL),
  ('Пилка зубов', 'DENTAL', 365, 14),
  ('Кастрация', 'CASTRATION', NULL, NULL),
  ('Подпиливание зубов', 'TEETH_FLOATING', NULL, NULL);

CREATE OR REPLACE FUNCTION refresh_vet_record_chain(horse_id uuid, kind "VetRecordType", procedure_title text)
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
    AND (record.id<>latest.id OR latest."nextDueDate" IS NULL OR NOT latest."autoSchedule");

  IF latest."nextDueDate" IS NOT NULL AND latest."autoSchedule" THEN
    INSERT INTO "VetEvent" (id,"horseId",type,"eventDate","predecessorId","templateId",
      "intervalDays","reminderDays","quarantineDays","reminderAt")
    VALUES (gen_random_uuid(),horse_id,calendar_type_for_record(kind),latest."nextDueDate",latest.id,
      latest."templateId",latest."intervalDays",latest."reminderDays",latest."quarantineDays",
      (date_trunc('day',latest."nextDueDate" AT TIME ZONE 'Europe/Moscow')
        - make_interval(days => latest."reminderDays")) AT TIME ZONE 'Europe/Moscow')
    ON CONFLICT ("predecessorId") DO UPDATE SET
      "horseId"=EXCLUDED."horseId", type=EXCLUDED.type, "eventDate"=EXCLUDED."eventDate",
      "templateId"=EXCLUDED."templateId", "intervalDays"=EXCLUDED."intervalDays",
      "reminderDays"=EXCLUDED."reminderDays", "quarantineDays"=EXCLUDED."quarantineDays", "reminderAt"=EXCLUDED."reminderAt"
    WHERE "VetEvent".status<>'completed'
      AND ("VetEvent"."horseId","VetEvent".type,"VetEvent"."eventDate","VetEvent"."templateId","VetEvent"."intervalDays",
        "VetEvent"."reminderDays","VetEvent"."quarantineDays","VetEvent"."reminderAt")
      IS DISTINCT FROM (EXCLUDED."horseId",EXCLUDED.type,EXCLUDED."eventDate",EXCLUDED."templateId",EXCLUDED."intervalDays",
        EXCLUDED."reminderDays",EXCLUDED."quarantineDays",EXCLUDED."reminderAt");
  END IF;
END $$;

COMMIT;
