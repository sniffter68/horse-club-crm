INSERT INTO "VetProcedure" ("id", "code", "category", "name")
VALUES (gen_random_uuid(), 'VAC-LEP', 'Вакцинация и иммунопрофилактика', 'Вакцинация против лептоспироза')
ON CONFLICT ("code") DO NOTHING;
