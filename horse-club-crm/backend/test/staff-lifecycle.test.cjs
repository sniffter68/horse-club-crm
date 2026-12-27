require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { compare } = require('bcrypt');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const request = require('supertest');
const { StaffService } = require('../dist/staff/staff.service');
const { StaffController, ShiftsController } = require('../dist/staff/staff.controller');
const { StaffProfileDto, StaffQueryDto } = require('../dist/staff/staff.dto');
const { JwtAuthGuard } = require('../dist/auth/guards/jwt-auth.guard');
const { ModuleAccessGuard } = require('../dist/auth/module-access.guard');
const { ModuleAccessService } = require('../dist/settings/module-access.service');
const { RolesGuard } = require('../dist/auth/guards/roles.guard');
const { AuthService } = require('../dist/auth/auth.service');
const { JwtStrategy } = require('../dist/auth/strategies/jwt.strategy');
const { JwtService } = require('@nestjs/jwt');
const admin = { id: randomUUID(), role: 'ADMIN' };

function store() {
  const state = { account: null, profile: null, trainer: null, shift: null, trainerCreates: 0, transactions: 0 };
  const tx = {
    cashAuditLog: { create: async ({ data }) => { if (state.failAudit) throw new Error('audit unavailable'); state.audit = data; return data; } },
    user: { count: async args => { state.adminQuery = args; return state.remainingAdmins ?? 0; }, findUnique: async () => state.account, create: async ({ data }) => state.account = { id: randomUUID(), trainerId: null, ...data }, update: async ({ data }) => state.account = { ...state.account, ...data } },
    trainer: { findMany: async () => state.candidates ?? [], create: async ({ data }) => { state.trainerCreates++; return state.trainer = { id: randomUUID(), ...data }; }, update: async ({ data }) => state.trainer = { ...state.trainer, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) } },
    staffProfile: { findUnique: async ({ where }) => where.userId && where.userId !== state.account?.id ? null : state.profile, create: async ({ data }) => state.profile = { id: randomUUID(), isActive: true, ...data }, update: async ({ data }) => state.profile = { ...state.profile, ...data }, findMany: async args => { state.query = args; return []; }, count: async () => 0 },
    workShift: { findUnique: async () => state.shift, create: async ({ data }) => state.shift = { id: randomUUID(), status: 'SCHEDULED', endedAt: null, ...data }, update: async ({ data }) => state.shift = { ...state.shift, ...data }, updateMany: async args => { state.archiveShifts = args; return { count: 0 }; }, findMany: async args => { state.dutyQuery = args; return []; } },
    payrollCalculation: { findMany: async () => state.paid ? [{}] : [] },
  };
  const prisma = { $transaction: async (work, options) => { state.transactions++; state.isolation = options?.isolationLevel; const before = { ...state }; try { return await work(tx); } catch (error) { const adminQuery = state.adminQuery; for (const key of Object.keys(state)) delete state[key]; Object.assign(state, before); if (adminQuery) state.adminQuery = adminQuery; throw error; } } };
  const identity = { normalize: async input => ({ vkId: input.replace(/\D/g, '') }), applyStaff: async (_tx, id, vkId) => { state.vk = { id, vkId }; } };
  prisma.user = { findMany: async ({ where }) => {
    state.candidateFilter = where;
    return [];
  } };
  return { state, service: new StaffService(prisma, identity) };
}

test('employee creation atomically creates linked trainer, normalizes VK and hashes password', async () => {
  const { service, state } = store();
  const row = await service.saveProfile({ fullName: 'Анна Иванова', role: 'TRAINER', position: 'Тренер по выездке', phone: '+79991234567', email: 'TRAINER@example.com', temporaryPassword: 'temporary-123', createCrmAccess: true, vkId: 'id12345' }, admin);
  assert.equal(state.isolation, 'Serializable'); assert.equal(state.transactions, 1);
  assert.equal(state.account.email, 'trainer@example.com'); assert.equal(state.account.trainerId, state.trainer.id);
  assert.equal(state.trainer.name, row.fullName); assert.equal(state.trainer.isActive, true);
  assert.equal(row.roleTitle, 'Тренер по выездке'); assert.equal(row.userId, state.account.id);
  assert.equal(await compare('temporary-123', state.account.passwordHash), true);
  assert.equal(row.passwordHash, undefined); assert.equal(row.temporaryPassword, undefined);
  assert.deepEqual(state.vk, { id: state.account.id, vkId: '12345' });
  await service.saveProfile({ fullName: 'Анна Петрова' }, admin, row.id);
  assert.equal(state.trainerCreates, 1); assert.equal(state.trainer.fullName, 'Анна Петрова');
});

test('specializations persist on the linked trainer and access toggles preserve staff, shifts and trainer activity', async () => {
  const { service, state } = store();
  const directions = { allowIndividual: false, allowGroup: true, allowWalk: false, allowSpecial: true };
  const row = await service.saveProfile({ fullName: 'Trainer', role: 'TRAINER', email: 'trainer@test.local', temporaryPassword: 'temporary-123', createCrmAccess: true, ...directions }, admin);
  for (const [key, value] of Object.entries(directions)) { assert.equal(state.trainer[key], value); assert.equal(state.profile[key], undefined); }
  state.shift = { id: randomUUID(), status: 'COMPLETED' };
  const shift = state.shift, trainerId = state.trainer.id, profileId = row.id;
  await service.saveProfile({ createCrmAccess: false, allowWalk: true }, admin, row.id);
  assert.equal(state.account.crmAccess, false); assert.deepEqual(state.account.tokenVersion, { increment: 1 });
  assert.equal(state.trainer.allowWalk, true); assert.equal(state.trainer.allowIndividual, false);
  assert.equal(state.trainer.isActive, true); assert.equal(state.profile.isActive, true);
  assert.equal(state.shift, shift); assert.equal(state.archiveShifts, undefined);
  assert.equal(state.profile.id, profileId); assert.equal(state.account.trainerId, trainerId);
  await service.saveProfile({ createCrmAccess: true }, admin, row.id);
  assert.equal(state.account.crmAccess, true);
  await assert.rejects(service.saveProfile({ createCrmAccess: false }, { id: state.account.id, role: 'MANAGER' }, row.id), e => e.status === 400);
});

test('last active administrator cannot lose access, be archived or demoted', async () => {
  const { service, state } = store();
  const row = await service.saveProfile({ fullName: 'Admin', role: 'ADMIN', email: 'admin@test.local', temporaryPassword: 'temporary-123', createCrmAccess: true }, admin);
  for (const change of [{ createCrmAccess: false }, { isActive: false }, { role: 'MANAGER' }]) {
    await assert.rejects(service.saveProfile(change, admin, row.id), e => e.status === 400 && /администратора/.test(e.message));
    assert.equal(state.account.crmAccess, true); assert.equal(state.profile.isActive, true);
  }
  assert.equal(state.adminQuery.where.id.not, state.account.id);
  assert.equal(state.adminQuery.where.crmAccess, true);
  assert.deepEqual(state.adminQuery.where.role.in, ['ADMIN', 'OWNER']);
  state.remainingAdmins = 1;
  await service.saveProfile({ createCrmAccess: false }, admin, row.id);
  assert.equal(state.account.crmAccess, false);
  assert.equal(state.isolation, 'Serializable');
});

test('OWNER can attach and edit their staff profile while account controls stay protected', async () => {
  const { service, state } = store();
  const owner = { id: randomUUID(), role: 'OWNER', email: 'owner@test.local' };
  const account = { ...owner, crmAccess: true, tokenVersion: 4, trainerId: null };
  state.account = account;
  await service.candidates(owner);
  assert.deepEqual(state.candidateFilter, {
    staffProfile: null, OR: [{ role: { notIn: ['OWNER'] } }, { id: owner.id, role: 'OWNER' }],
  });
  await service.candidates(admin);
  assert.deepEqual(state.candidateFilter.OR, [{ role: { notIn: ['OWNER'] } }]);
  const create = { userId: owner.id, role: 'OWNER', fullName: 'Владелец', createCrmAccess: true };
  await assert.rejects(service.saveProfile(create, admin), { status: 403 });
  await assert.rejects(service.saveProfile({ role: 'OWNER', fullName: 'New owner' }, owner), { status: 403 });
  const row = await service.saveProfile(create, owner);
  assert.equal(row.userId, owner.id);
  assert.equal(row.roleTitle, 'Владелец клуба');
  await service.saveProfile({ fullName: 'Обновлённое имя' }, owner, row.id);
  assert.equal(state.profile.fullName, 'Обновлённое имя');
  assert.equal(state.account, account);
  for (const change of [{ role: 'ADMIN' }, { createCrmAccess: false }, { isActive: false }, { email: 'different@test.local' }])
    await assert.rejects(service.saveProfile(change, owner, row.id), { status: 403 });
  await assert.rejects(service.saveProfile({ fullName: 'Another name' }, admin, row.id), { status: 403 });
  await service.profiles(owner, { role: 'OWNER' });
  assert.equal(state.query.where.id, undefined);
  assert.equal(state.query.where.user.role, 'OWNER');
  assert.equal(state.query.include.user.select.crmAccess, true);
});

test('specialization DTO accepts booleans and rejects strings; staff rejects null directions', async () => {
  for (const key of ['allowIndividual', 'allowGroup', 'allowWalk', 'allowSpecial']) {
    const valid = plainToInstance(StaffProfileDto, { fullName: 'Trainer', [key]: false });
    assert.equal((await validate(valid)).length, 0);
    const invalid = plainToInstance(StaffProfileDto, { fullName: 'Trainer', [key]: 'false' }, { enableImplicitConversion: true });
    assert.ok((await validate(invalid)).length > 0);
    const { service } = store();
    await assert.rejects(service.saveProfile({ fullName: 'Trainer', role: 'TRAINER', [key]: null }, admin), e => e.status === 400);
  }
});

test('staff creation reuses an existing catalog trainer and rejects ambiguous or claimed matches', async () => {
  const { service, state } = store();
  const existing = { id: randomUUID(), user: null };
  state.candidates = [existing];
  await service.saveProfile({ fullName: 'Existing Trainer', role: 'TRAINER', trainerId: existing.id }, admin);
  assert.equal(state.account.trainerId, existing.id); assert.equal(state.trainerCreates, 0);
  for (const candidates of [[{ ...existing, user: { id: 'another-user' } }], [existing, { id: randomUUID(), user: null }]]) {
    const f = store(); f.state.candidates = candidates;
    await assert.rejects(f.service.saveProfile({ fullName: 'Existing Trainer', role: 'TRAINER' }, admin), e => e.status === 409);
    assert.equal(f.state.trainerCreates, 0);
  }
});

test('employee without CRM access remains a linked trainer; archiving disables account and trainer, preserving IDs', async () => {
  const { service, state } = store();
  const row = await service.saveProfile({ fullName: 'Тренер', role: 'TRAINER' }, admin);
  assert.equal(state.account.crmAccess, false); assert.ok(state.account.email.endsWith('@staff.invalid'));
  const trainerId = state.trainer.id;
  state.account.vkId = '42';
  state.account.vkUserId = 42n;
  state.trainer.vkId = 42n;
  await service.archive(row.id, admin);
  assert.deepEqual(state.vk, { id: state.account.id, vkId: null });
  assert.equal(state.trainer.vkId, null);
  assert.equal(state.profile.isActive, false); assert.equal(state.trainer.isActive, false);
  assert.equal(state.account.trainerId, trainerId); assert.equal(state.account.crmAccess, false);
  assert.equal(state.archiveShifts.where.staffId, row.id);
  await assert.rejects(service.duty('start', row.id, admin), e => e.status === 400);
});

test('role transitions retain trainer history and reuse the same trainer on return', async () => {
  const { service, state } = store();
  const row = await service.saveProfile({ fullName: 'Сотрудник', role: 'OTHER' }, admin);
  assert.equal(state.trainer, null);
  await service.saveProfile({ role: 'TRAINER' }, admin, row.id);
  await service.saveProfile({ role: 'GROOM' }, admin, row.id);
  assert.equal(state.trainer.isActive, false);
  await service.saveProfile({ role: 'TRAINER' }, admin, row.id);
  assert.equal(state.trainer.isActive, true); assert.equal(state.trainerCreates, 1);
});

test('employee creation protects administrator privileges, self-access and password requirements', async () => {
  const { service, state } = store();
  const manager = { id: randomUUID(), role: 'MANAGER' };
  await assert.rejects(service.saveProfile({ fullName: 'Admin', role: 'ADMIN' }, manager), e => e.status === 403);
  await assert.rejects(service.saveProfile({ fullName: 'Trainer', role: 'TRAINER', createCrmAccess: true }, admin), e => e.status === 400);
  await assert.rejects(service.saveProfile({ fullName: 'Trainer', role: 'TRAINER', email: null }, admin), e => e.status === 400);
  await assert.rejects(service.saveProfile({ fullName: 'Trainer', role: 'TRAINER', temporaryPassword: 'я'.repeat(40) }, admin), e => e.status === 400);
  const row = await service.saveProfile({ fullName: 'Admin', role: 'ADMIN' }, admin);
  await assert.rejects(service.archive(row.id, manager), e => e.status === 403);
  await assert.rejects(service.archive(row.id, { id: state.account.id, role: 'ADMIN' }), e => e.status === 400);
});

test('start/end shifts are idempotent, Moscow-dated, scoped and protected from paid period changes', async () => {
  const { service, state } = store();
  const row = await service.saveProfile({ fullName: 'Тренер', role: 'TRAINER' }, admin);
  const employee = { id: state.account.id, role: 'TRAINER' };
  const start = new Date('2026-10-25T22:00:00Z'), end = new Date('2026-10-26T05:00:00Z');
  await assert.rejects(service.duty('end', undefined, employee, start), e => e.status === 409);
  await service.duty('start', undefined, employee, start);
  assert.equal(state.shift.date.toISOString(), '2026-10-26T00:00:00.000Z'); assert.equal(state.shift.startTime, '01:00');
  const id = state.shift.id;
  await service.duty('start', row.id, admin, start); assert.equal(state.shift.id, id);
  await assert.rejects(service.duty('end', randomUUID(), employee, end), e => e.status === 403);
  await assert.rejects(service.duty('end', row.id, { id: randomUUID(), role: 'MANAGER' }, end), e => e.status === 403);
  state.paid = true; await assert.rejects(service.duty('end', row.id, admin, end), e => e.status === 409); state.paid = false;
  await service.duty('end', undefined, employee, end);
  assert.equal(state.shift.status, 'COMPLETED'); assert.equal(state.shift.endTime, '08:00'); assert.equal(state.shift.endedById, employee.id);
  await service.duty('end', undefined, employee, end); assert.equal(state.shift.id, id);
  await assert.rejects(service.duty('start', row.id, admin, end), e => e.status === 409);
});

test('staff filters and duty query share actual presence criteria; DTO handles empty filters', async () => {
  const { service, state } = store();
  const query = plainToInstance(StaffQueryDto, { page: '2', pageSize: '10', role: '', duty: '', activity: '' });
  assert.equal((await validate(query)).length, 0); assert.equal(query.role, undefined); assert.equal(query.page, 2);
  await service.profiles(admin, { role: 'TRAINER', activity: 'active', duty: 'on' });
  assert.equal(state.query.where.user.role, 'TRAINER'); assert.equal(state.query.where.isActive, true);
  assert.equal(state.query.where.shifts.some.endedAt, null); assert.equal(state.query.where.shifts.some.status, 'SCHEDULED');
  await service.today(admin); assert.equal(state.dutyQuery.where.endedAt, null);
  const dto = plainToInstance(StaffProfileDto, { fullName: 'Тренер', role: 'TRAINER', position: 'Тренер' });
  assert.equal((await validate(dto)).length, 0);
});

test('disabled staff cannot login or reuse access/refresh tokens; new employee roles validate', async () => {
  const secret = 'staff-lifecycle-test-secret-at-least-32-characters';
  const jwt = new JwtService({ secret });
  const account = { id: randomUUID(), email: 'employee@test.local', role: 'GROOM', tokenVersion: 1, crmAccess: false, passwordHash: await require('bcrypt').hash('test-password', 4) };
  const prisma = { user: { findUnique: async () => account } };
  const auth = new AuthService(prisma, jwt, { secret });
  const strategy = new JwtStrategy({ secret }, prisma);
  await assert.rejects(auth.validateUser(account.email, 'test-password'), e => e.status === 401);
  const payload = { sub: account.id, email: account.email, role: account.role, authVersion: '1', exp: Math.floor(Date.now() / 1000) + 60 };
  await assert.rejects(strategy.validate(payload), e => e.status === 401);
  const refresh = await jwt.signAsync({ ...payload, tokenType: 'refresh' });
  await assert.rejects(auth.refresh(refresh), e => e.status === 401);
  account.crmAccess = true;
  for (const role of ['GROOM', 'VET', 'OTHER']) { account.role = role; assert.equal((await strategy.validate({ ...payload, role })).role, role); }
  account.role = payload.role; account.tokenVersion = 2;
  await assert.rejects(strategy.validate(payload), e => e.status === 401);
  await assert.rejects(auth.refresh(refresh), e => e.status === 401);
  assert.equal((await auth.validateUser(account.email, 'test-password')).authVersion, '2');
});

test('HTTP module permissions block READ_ONLY mutations and HIDDEN reads; full employees can open own shift', async () => {
  let accessLevel = 'READ_ONLY', role = 'TRAINER', starts = 0;
  const module = await Test.createTestingModule({ controllers: [StaffController, ShiftsController], providers: [RolesGuard, ModuleAccessGuard,
    { provide: ModuleAccessService, useValue: { forRole: async () => [{ module: 'STAFF_PAYROLL', accessLevel, isEnabled: true }] } },
    { provide: StaffService, useValue: { profiles: () => ({ data: [], total: 0 }), today: () => [], duty: () => { starts++; return {}; } } },
  ] }).overrideGuard(JwtAuthGuard).useValue({ canActivate: ctx => { ctx.switchToHttp().getRequest().user = { ...admin, role }; return true; } }).compile();
  const app = module.createNestApplication(); app.setGlobalPrefix('api'); app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); await app.init();
  try {
    const server = app.getHttpServer();
    await request(server).get('/api/staff').expect(200);
    await request(server).post('/api/shifts/start').send({}).expect(403);
    accessLevel = 'HIDDEN'; await request(server).get('/api/shifts/today').expect(403);
    accessLevel = 'FULL'; role = 'GROOM'; await request(server).post('/api/shifts/start').send({}).expect(201);
    await request(server).post('/api/shifts/end').send({ staffId: 'invalid' }).expect(400);
    await request(server).post('/api/staff').send({}).expect(403);
    assert.equal(starts, 1);
  } finally { await app.close(); }
});


test('unified staff request saves access, public profile, VK, directions and rate; patches never duplicate', async () => {
  const { service, state } = store();
  const row = await service.saveProfile({ fullName: 'Unified Trainer', role: 'TRAINER', hasCrmAccess: true,
    email: 'unified@test.local', temporaryPassword: 'password-123', vkId: '12345',
    isPublic: true, publicRole: 'Dressage', publicOrder: 3, imageUrl: 'https://example.com/trainer.jpg', description: 'Dressage',
    allowIndividual: true, allowGroup: false, allowWalk: false, allowSpecial: true,
    payScheme: 'PERCENT', commissionPercent: 45 }, admin);
  assert.equal(state.transactions, 1);
  assert.equal(state.account.crmAccess, true);
  assert.equal(state.trainer.payScheme, 'PERCENT'); assert.equal(state.trainer.commissionPercent, 45);
  assert.equal(state.account.role, 'TRAINER'); assert.equal(state.trainer.role, 'Dressage');
  assert.equal(state.trainer.order, 3); assert.equal(state.profile.publicOrder, undefined);
  assert.equal(state.trainer.isPublic, true); assert.equal(state.trainer.description, 'Dressage');
  assert.equal(state.trainer.vkId, 12345n); assert.equal(state.trainer.allowGroup, false);
  assert.equal(state.profile.payScheme, undefined); assert.equal(state.profile.hasCrmAccess, undefined);
  assert.equal(state.audit.action, 'STAFF_TRAINER_RATE_UPDATED');
  await service.saveProfile({ payScheme: 'FIXED', fixedPay: 900, hasCrmAccess: false }, admin, row.id);
  assert.equal(state.trainerCreates, 1); assert.equal(state.trainer.fixedPay, 900);
  assert.equal(state.account.crmAccess, false);
  await service.saveProfile({ role: 'GROOM' }, admin, row.id);
  assert.equal(state.trainer.isPublic, false); assert.equal(state.trainer.isActive, false);
  assert.equal(state.account.trainerId, state.trainer.id);
});

test('rate audit failure rolls account, profile and trainer back together', async () => {
  const { service, state } = store(); state.failAudit = true;
  await assert.rejects(service.saveProfile({ fullName: 'Trainer', role: 'TRAINER', payScheme: 'FIXED', fixedPay: 700 }, admin), /audit unavailable/);
  assert.equal(state.account, null); assert.equal(state.profile, null); assert.equal(state.trainer, null);
});

test('unified DTO rejects invalid rate, public and image values; access alias preserves boolean validation', async () => {
  for (const invalid of [{ hasCrmAccess: 'false' }, { isPublic: 'false' }, { publicOrder: -1 }, { publicOrder: 1.5 }, { publicRole: 123 }, { payScheme: 'UNKNOWN' }, { commissionPercent: 101 }, { fixedPay: -1 }, { imageUrl: 'javascript:alert(1)' }]) {
    assert.ok((await validate(plainToInstance(StaffProfileDto, { fullName: 'Trainer', ...invalid }, { enableImplicitConversion: true }))).length);
  }
  const { service } = store();
  await assert.rejects(service.saveProfile({ fullName: 'Trainer', role: 'TRAINER', payScheme: 'FIXED' }, admin), e => e.status === 400);
  await assert.rejects(service.saveProfile({ fullName: 'Trainer', role: 'OTHER', isPublic: true }, admin), e => e.status === 400);
});


test('stable team filter includes all stable personnel roles', async () => {
 const { service, state } = store();
 await service.profiles(admin, { group: 'stable' });
 assert.deepEqual(state.query.where.user.role.in, ['STABLE_WORKER', 'GROOM', 'VET', 'OTHER']);
});

test('trainer search combines literal case-insensitive name and staff filters', async () => {
  let where;
  const service = new StaffService({ $transaction: work => work({ staffProfile: {
    findMany: args => { where = args.where; return []; },
    count: args => { assert.deepEqual(args.where, where); return 0; },
  } }) });
  await service.profiles(admin, { q: ' Иван_% ', role: 'TRAINER', activity: 'active', duty: 'on' });
  assert.deepEqual(where.fullName, { contains: 'Иван\\_\\%', mode: 'insensitive' });
  assert.deepEqual(where.user, { role: 'TRAINER' });
  assert.equal(where.isActive, true);
  assert.ok(where.shifts.some);
});
