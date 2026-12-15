ALTER TABLE "ClubNotificationSettings"
  ADD COLUMN "eventRules" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "leadCrmAlert" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "vetReminderTime" TEXT NOT NULL DEFAULT '09:00';

UPDATE "ClubNotificationSettings"
SET "eventRules" = jsonb_build_object('adminVet', jsonb_build_object('enabled', "adminDigest", 'channel', 'VK')),
    "vetReminderTime" = "adminDigestTime";

CREATE TABLE "ClubNotificationDispatch" (
  "key" TEXT PRIMARY KEY,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A rolling release may start the scheduler inside the same delivery window.
-- Carry current queue keys over so it cannot enqueue an already planned reminder again.
INSERT INTO "ClubNotificationDispatch" ("key")
SELECT concat('club|clientReminder', substring(n."key" from '^reminder([^:]+):'),
              '|client|', b."clientId", '|', regexp_replace(n."key", '^reminder[^:]+:(.*):[^:]+$', '\1'))
FROM "VkNotification" n
JOIN "Booking" b ON b."id"::text = split_part(n."key", ':', 2)
WHERE n."key" LIKE 'reminder24h:%' OR n."key" LIKE 'reminder2h:%'
ON CONFLICT DO NOTHING;

WITH legacy AS (
  SELECT n."key", u."id" FROM "TelegramNotification" n
  JOIN "User" u ON u."telegramUserId" = n."peerId"
  WHERE n."key" LIKE 'admin:digest:%'
  UNION ALL
  SELECT n."key", u."id" FROM "VkNotification" n
  JOIN "User" u ON u."vkUserId" = n."peerId"
  WHERE n."key" LIKE 'admin:digest:vet:%'
)
INSERT INTO "ClubNotificationDispatch" ("key")
SELECT CASE WHEN legacy."key" LIKE 'admin:digest:vet:%'
  THEN concat('club|adminVet|admin|', legacy."id", '|', regexp_replace(legacy."key", ':[^:]+$', ''))
  ELSE concat('club|adminDigest|admin|', legacy."id", '|', split_part(legacy."key", ':', 3))
END FROM legacy
ON CONFLICT DO NOTHING;
