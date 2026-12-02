CREATE TYPE "HorseAnimalType" AS ENUM ('HORSE', 'PONY');

ALTER TABLE "Horse" ADD COLUMN "animalType" "HorseAnimalType" NOT NULL DEFAULT 'HORSE';
