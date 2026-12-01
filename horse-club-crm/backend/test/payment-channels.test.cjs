require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { receiptAmounts, acquiringAmounts, paymentSettingsDefaults } = require('../dist/payments/payment-channels');
const { aggregatePaymentMethods } = require('../dist/payments/cash-desk.math');
const { closingChannels } = require('../dist/payments/closing-channels');
const { SettingsService } = require('../dist/settings/settings.service');

test('terminal settlement rounds half up and leaves the full client amount intact', async () => {
  const tx = { clubPaymentSettings: { findUnique: async () => ({
    ...paymentSettingsDefaults, enableTerminal: true, terminalAcquiringPercent: new Prisma.Decimal('1.80'),
  }) } };
  const amount = new Prisma.Decimal(2000);
  const terminal = await receiptAmounts(tx, 'TERMINAL', amount);
  assert.equal(terminal.acquiringFee.toFixed(2), '36.00');
  assert.equal(terminal.netAmount.toFixed(2), '1964.00');
  assert.equal(terminal.netAmount.plus(terminal.acquiringFee).toFixed(2), amount.toFixed(2));
  assert.equal(acquiringAmounts('0.25', 2).acquiringFee.toFixed(2), '0.01');
});

test('only enabled canonical methods can receive money; one method must remain enabled', async () => {
  const tx = { clubPaymentSettings: { findUnique: async () => null } };
  for (const method of ['CASH', 'CARD']) assert.equal((await receiptAmounts(tx, method, 100)).netAmount.toString(), '100');
  for (const method of ['TERMINAL', 'BANK_ACCOUNT', 'CARD_TERMINAL', 'SBP', 'TRANSFER', 'UNSPECIFIED']) {
    await assert.rejects(receiptAmounts(tx, method, 100), { status: 400 });
  }
  const settings = { enableCash: false, enableCardTransfer: false, enableTerminal: false, enableBankAccount: false, terminalAcquiringPercent: 0 };
  const service = new SettingsService(tx);
  assert.throws(() => service.updatePaymentMethods(settings), { status: 400 });
  tx.clubPaymentSettings.findUnique = async () => ({ ...settings, enableBankAccount: true });
  assert.equal((await receiptAmounts(tx, 'BANK_ACCOUNT', 100)).acquiringFee.toString(), '0');
  await assert.rejects(receiptAmounts(tx, 'CASH', 100), { status: 400 });
});

test('turnover uses net terminal money and keeps separate cash, card and account totals', () => {
  const group = (method, amount, fee = 0) => ({ method,
    _sum: { amount: new Prisma.Decimal(amount), acquiringFee: new Prisma.Decimal(fee) }, _count: { _all: 1 } });
  const actual = aggregatePaymentMethods([
    group('CASH', 50), group('CARD', 75), group('TRANSFER', 25), group('TERMINAL', 2000, 36), group('BANK_ACCOUNT', 500),
  ]);
  assert.deepEqual([actual.totalCash, actual.totalCard, actual.totalBankAccount, actual.totalRevenue].map(value => value.toFixed(2)),
    ['50.00', '100.00', '2464.00', '2614.00']);
});

test('closed November cash/nonCash totals are read without mutating the snapshot', () => {
  const november = { cashboxes: [{ cashbox: 'MAIN', cash: '3550.50', nonCash: { opening: '40.00', closing: '4200.25' } }] };
  const frozen = structuredClone(november);
  assert.deepEqual(closingChannels(november).map(({ cashbox, method, closing }) => [cashbox, method, closing]),
    [['MAIN', 'CASH', '3550.50'], ['MAIN', 'CARD', '4200.25']]);
  assert.deepEqual(november, frozen);
  assert.equal(closingChannels({ ...november, cashboxes: [...november.cashboxes, { cashbox: 'MAIN', method: 'CARD', closing: '12.00' }] })
    .find(row => row.method === 'CARD').closing, '12.00');
});
