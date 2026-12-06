CREATE TYPE "SpecialistRole" AS ENUM ('VET', 'FARRIER', 'CLINIC');

CREATE TABLE "VetSpecialist" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" "SpecialistRole" NOT NULL,
    "phone" TEXT,
    "contactNote" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "VetSpecialist_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "VetRecord" ADD COLUMN "specialistId" UUID;
CREATE INDEX "VetRecord_specialistId_idx" ON "VetRecord"("specialistId");
ALTER TABLE "VetRecord" ADD CONSTRAINT "VetRecord_specialistId_fkey"
    FOREIGN KEY ("specialistId") REFERENCES "VetSpecialist"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
