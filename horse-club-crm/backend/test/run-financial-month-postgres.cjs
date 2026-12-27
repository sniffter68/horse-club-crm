const { spawnSync } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const source = new URL(process.env.DATABASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(source.hostname));
const schema = `financial_month_check_${Date.now()}`;
const target = new URL(source); target.searchParams.set('schema', schema);
const admin = new PrismaClient({ datasources: { db: { url: source.href } } });
const run = args => {
  const result = spawnSync(process.execPath, args, { cwd: path.resolve(__dirname, '..'), env: { ...process.env, DATABASE_URL: target.href, RUN_FINANCIAL_MONTH_TESTS: '1' }, encoding: 'utf8', windowsHide: true });
  process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || '');
  if (result.status !== 0) throw new Error(`Verification exited ${result.status}`);
};
(async () => {
  let created = false;
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); created = true;
    run(['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
    run(['--test', process.argv.includes('--lessons') ? 'test/lesson-settlement.postgres.test.cjs' : 'test/financial-month.postgres.test.cjs']);
  } finally {
    if (created) await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.$disconnect();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
