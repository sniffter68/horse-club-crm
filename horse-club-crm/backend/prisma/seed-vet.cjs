const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parseCatalog } = require('./parse-vet-md.cjs');

function readCatalogs() {
  const read = file => readFileSync(join(__dirname, 'data', file), 'utf8');
  return {
    procedures: parseCatalog(read('veterinary-procedures.md'), 'procedure'),
    medications: parseCatalog(read('veterinary-medications.md'), 'medication'),
  };
}

async function seedVet(prisma, { procedures, medications } = readCatalogs()) {
  await prisma.$transaction([
    ...procedures.map(entry => prisma.vetProcedure.upsert({
      where: { code: entry.code }, create: entry, update: entry,
    })),
    ...medications.map(entry => prisma.vetMedication.upsert({
      where: { category_name: { category: entry.category, name: entry.name } }, create: entry, update: entry,
    })),
  ]);
}

async function main() {
  const catalogs = readCatalogs();
  console.log(`Процедуры: ${catalogs.procedures.length}, препараты: ${catalogs.medications.length}`);
  if (process.argv.includes('--dry')) return;
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  try { await seedVet(prisma, catalogs); }
  finally { await prisma.$disconnect(); }
}

if (require.main === module) main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

module.exports = { seedVet };
