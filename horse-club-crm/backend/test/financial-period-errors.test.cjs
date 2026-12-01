const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { Prisma } = require('@prisma/client');
const { AllExceptionsFilter } = require('../dist/common/all-exceptions.filter');
const { rethrowFinancialPeriod } = require('../dist/payments/financial-period-error');

test('known and unknown Prisma trigger failures return a safe Russian 400 with month and year', () => {
  const message = 'Период Ноябрь 2026 закрыт. Изменение операций запрещено';
  for (const error of [
    new Prisma.PrismaClientKnownRequestError('SQL private details', { code: 'P2004', clientVersion: '6.19.3', meta: { database_error: `${message}; private row` } }),
    new Prisma.PrismaClientUnknownRequestError(`SQL private details: ${message}; private row`, { clientVersion: '6.19.3' }),
  ]) {
    let status, body;
    const host = { switchToHttp: () => ({ getResponse: () => ({ status: code => { status = code; return { json: value => { body = value; } }; } }) }) };
    new AllExceptionsFilter().catch(error, host);
    assert.equal(status, 400); assert.equal(body.message, message);
    assert.ok(!JSON.stringify(body).includes('private'));
    assert.throws(() => rethrowFinancialPeriod(error), { status: 400, message });
  }
});
