INSERT INTO "VetProcedure" ("id", "code", "category", "name")
VALUES
  (gen_random_uuid(), 'VAC-ANTHRAX', 'Вакцинация и иммунопрофилактика', 'Вакцинация против сибирской язвы'),
  (gen_random_uuid(), 'VAC-DERM', 'Вакцинация и иммунопрофилактика', 'Вакцинация против дерматофитозов (дерматомикозов)'),
  (gen_random_uuid(), 'VAC-FLU-TET', 'Вакцинация и иммунопрофилактика', 'Вакцинация против гриппа и столбняка')
ON CONFLICT ("code") DO NOTHING;
