const assert = require('node:assert/strict');
const { test } = require('node:test');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
require('reflect-metadata');
const { RefundCancelMembershipDto } = require('../dist/memberships/dto/refund-cancel-membership.dto');
const { MembershipsController } = require('../dist/memberships/memberships.controller');
const { ModuleAccessGuard } = require('../dist/auth/module-access.guard');
const { Reflector } = require('@nestjs/core');

test('refund amount must be positive, numeric and within ruble precision and storage limits', () => {
  const validation = input => validateSync(plainToInstance(RefundCancelMembershipDto, input, { enableImplicitConversion: true }));
  for (const amount of [undefined, 0, -1, 0.001, '20', true, null, Infinity, 10000000000]) {
    assert.ok(validation({ amount }).some(error => error.property === 'amount'));
  }
  assert.deepEqual(validation({ amount: 140.35, paymentMethod: 'BANK_ACCOUNT' }), []);
  assert.ok(validation({ amount: 4, paymentMethod: 'TRANSFER', reason: 'х'.repeat(301) }).length);
  assert.ok(validation({ amount: 4, reason: 15 }).some(error => error.property === 'reason'));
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
