ALTER TYPE "ExpensePaymentMethod" ADD VALUE 'BANK_ACCOUNT';
ALTER TYPE "PaymentMethod" ADD VALUE 'TERMINAL';
ALTER TYPE "PaymentMethod" ADD VALUE 'BANK_ACCOUNT';

ALTER TABLE "Payment"
  ADD COLUMN "acquiringFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "acquiringPercent" DECIMAL(5,2),
  ADD COLUMN "netAmount" DECIMAL(12,2);

CREATE TABLE "ClubPaymentSettings" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "enableCash" BOOLEAN NOT NULL DEFAULT true,
  "enableCardTransfer" BOOLEAN NOT NULL DEFAULT true,
  "enableTerminal" BOOLEAN NOT NULL DEFAULT false,
  "terminalAcquiringPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "enableBankAccount" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "ClubPaymentSettings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClubPaymentSettings_singleton" CHECK ("id" = 1),
  CONSTRAINT "ClubPaymentSettings_method_enabled" CHECK ("enableCash" OR "enableCardTransfer" OR "enableTerminal" OR "enableBankAccount"),
  CONSTRAINT "ClubPaymentSettings_percent_range" CHECK ("terminalAcquiringPercent" BETWEEN 0 AND 100)
);

ALTER TABLE "Membership" DROP CONSTRAINT "Membership_sale_amounts_check";
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_sale_amounts_check" CHECK (
  ("pricePerLesson" IS NULL OR "pricePerLesson" >= 0) AND
  ("totalPrice" IS NULL OR "totalPrice" >= 0) AND
  ("paymentMethod" IS NULL OR "paymentMethod"::text IN ('CASH', 'CARD', 'TERMINAL', 'BANK_ACCOUNT'))
);

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_acquiring_amounts_check" CHECK (
  ("netAmount" IS NULL AND "acquiringFee" = 0 AND "acquiringPercent" IS NULL) OR
  ("netAmount" IS NOT NULL AND "acquiringFee" >= 0
    AND "netAmount" >= 0 AND "netAmount" + "acquiringFee" = "amount"
    AND ("acquiringPercent" IS NULL OR "acquiringPercent" BETWEEN 0 AND 100))
);
