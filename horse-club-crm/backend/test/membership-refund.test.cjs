const assert = require('node:assert/strict');
const { test } = require('node:test');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
require('reflect-metadata');
const { RefundCancelMembershipDto } = require('../dist/memberships/dto/refund-cancel-membership.dto');
const { MembershipsController } = require('../dist/memberships/memberships.controller');
const { MembershipsService } = require('../dist/memberships/memberships.service');
const { ModuleAccessGuard } = require('../dist/auth/module-access.guard');
const { Reflector } = require('@nestjs/core');
const { Prisma } = require('@prisma/client');

test('refund amount must be positive, numeric and within ruble precision and storage limits', () => {
  const validation = input => validateSync(plainToInstance(RefundCancelMembershipDto, input, { enableImplicitConversion: true }));
  for (const amount of [undefined, 0, -1, 0.001, '20', true, null, Infinity, 10000000000]) {
    assert.ok(validation({ amount }).some(error => error.property === 'amount'));
  }
  assert.deepEqual(validation({ amount: 140.35, paymentMethod: 'BANK_ACCOUNT' }), []);
  assert.ok(validation({ amount: 4, paymentMethod: 'TRANSFER', reason: 'х'.repeat(301) }).length);
  assert.ok(validation({ amount: 4, reason: 15 }).some(error => error.property === 'reason'));
});

test('refund uses the same operation timestamp for cancellation and the MAIN expense', async t => {
  const refundAt = new Date('2026-12-01T00:00:00+03:00');
  t.mock.timers.enable({ apis: ['Date'], now: refundAt });
  const purchasedAt = new Date('2026-11-15T12:00:00+03:00');
  const membership = {
    id: 'membership', clientId: 'client', title: 'Membership', createdAt: purchasedAt, validFrom: purchasedAt,
    validTo: new Date('2026-12-31T23:59:59+03:00'), status: 'active', remainingUnits: new Prisma.Decimal(4),
    remainedLessons: 4, cancelledAt: null, deletedAt: null,
  };
  const tx = {
    $queryRaw: async () => {},
    membership: {
      findUnique: async () => membership,
      update: async ({ data }) => ({ ...membership, ...data }),
    },
    booking: { findMany: async () => [] },
    payment: { findMany: async () => [{ method: 'CARD', paidAt: purchasedAt }], updateMany: async () => {} },
    cashShift: { findFirst: async () => null },
    expense: { create: async ({ data }) => ({ id: 'expense', ...data }) },
    cashAuditLog: { create: async () => {} },
  };
  const service = new MembershipsService({ $transaction: operation => operation(tx) });
  const result = await service.refundCancel(membership.id, { amount: 1500 }, { id: 'actor', email: 'actor@example.test' });

  assert.deepEqual(result.membership.cancelledAt, refundAt);
  assert.deepEqual(result.membership.deletedAt, refundAt);
  assert.deepEqual(result.expense.date, refundAt);
  assert.equal(result.expense.cashboxType, 'MAIN');
  assert.equal(result.expense.operationType, 'REFUND');
});

test('refund endpoint requires write access to both schedule and cashbox', async () => {
  const permissions = ['SCHEDULE', 'CASHBOX'].map(module => ({ module, accessLevel: 'FULL', isEnabled: true }));
  const guard = new ModuleAccessGuard(new Reflector(), { forRole: async () => permissions });
  const ctx = {
    getHandler: () => MembershipsController.prototype.refundCancel,
    getClass: () => MembershipsController,
    switchToHttp: () => ({ getRequest: () => ({ method: 'POST', user: { role: 'MANAGER' } }) }),
  };
  assert.equal(await guard.canActivate(ctx), true);
  for (const permission of permissions) {
    permission.accessLevel = 'READ_ONLY';
    await assert.rejects(guard.canActivate(ctx), { status: 403 });
    permission.accessLevel = 'FULL';
  }
});
