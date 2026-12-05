BEGIN;

-- CreateEnum
CREATE TYPE "DopingStatus" AS ENUM ('PROHIBITED', 'CONTROLLED', 'UNREGULATED', 'CHECK');

-- AlterTable
ALTER TABLE "VetRecord" ADD COLUMN     "batchExpiresAt" TIMESTAMPTZ(6),
ADD COLUMN     "batchNumber" TEXT,
ADD COLUMN     "medicationId" UUID,
ADD COLUMN     "passportEntry" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "procedureId" UUID,
ADD COLUMN     "workPauseUntil" TIMESTAMPTZ(6),
ALTER COLUMN "specialist" DROP NOT NULL;

-- CreateTable
CREATE TABLE "VetProcedure" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "requiresVet" BOOLEAN NOT NULL DEFAULT true,
    "workPauseDays" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "VetProcedure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VetMedication" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "tradeNames" TEXT,
    "usage" TEXT,
    "dopingStatus" "DopingStatus" NOT NULL DEFAULT 'CHECK',
    "rxOnly" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "VetMedication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VetProcedure_code_key" ON "VetProcedure"("code");

-- CreateIndex
CREATE UNIQUE INDEX "VetMedication_category_name_key" ON "VetMedication"("category", "name");

-- CreateIndex
CREATE INDEX "VetRecord_procedureId_idx" ON "VetRecord"("procedureId");

-- CreateIndex
CREATE INDEX "VetRecord_medicationId_idx" ON "VetRecord"("medicationId");

-- CreateIndex
CREATE INDEX "VetRecord_horseId_workPauseUntil_idx" ON "VetRecord"("horseId", "workPauseUntil");

-- AddForeignKey
ALTER TABLE "VetRecord" ADD CONSTRAINT "VetRecord_procedureId_fkey" FOREIGN KEY ("procedureId") REFERENCES "VetProcedure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VetRecord" ADD CONSTRAINT "VetRecord_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "VetMedication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
