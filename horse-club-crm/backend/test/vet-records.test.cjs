require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { VetRecordService, nextVetDate, vetDueStatus } = require('../dist/boarding/vet-record.service');
const { CreateVetRecordDto, BatchVetRecordDto, VetRecordQueryDto } = require('../dist/boarding/vet-record.dto');
const { VetRecordController } = require('../dist/boarding/vet-record.controller');
const { VetSpecialistController } = require('../dist/boarding/vet-catalog.controller');
const { PrismaService } = require('../dist/prisma/prisma.service');
const { ModuleAccessGuard } = require('../dist/auth/module-access.guard');
const { ModuleAccessService } = require('../dist/settings/module-access.service');
const { JwtAuthGuard } = require('../dist/auth/guards/jwt-auth.guard');
const { procedureNextDate, procedureReminderAt, resolveVetProcedure } = require('../dist/boarding/vet-procedure');
const { VetTemplateDto } = require('../dist/boarding/vet-template.dto');
const { RolesGuard } = require('../dist/auth/guards/roles.guard');
const { RoleAccessGuard } = require('../dist/auth/role-access.guard');
const id = '00000000-0000-4000-8000-000000000001';
const dto = { horseId: id, type: 'FARRIER', title: 'Плановая расчистка', performedAt: '2026-01-01', specialist: 'Коваль' };

test('template validation, saved defaults, explicit overrides and Moscow reminder date', async () => {
  const template = { id, title: 'Осмотр', type: 'EXAMINATION', intervalDays: 30, reminderDays: 5, quarantineDays: 3, autoSchedule: true, archived: false };
  const tx = { vetProcedureTemplate: { findUnique: async () => template } };
  const selection = { templateId: id, horseId: id, performedAt: dto.performedAt, specialist: dto.specialist };
  assert.deepEqual(await validate(plainToInstance(CreateVetRecordDto, selection)), []);
  for (const bad of [{ intervalDays: 0 }, { reminderDays: -1 }, { autoSchedule: null }, { autoSchedule: 'false' }, { archived: 'false' }, { quarantineDays: 1.5 }]) {
    assert.ok((await validate(plainToInstance(VetTemplateDto, { ...template, ...bad }, { enableImplicitConversion: true }))).length);
  }
  const { settings } = await resolveVetProcedure(tx, { templateId: id, reminderDays: 0, quarantineDays: null, autoSchedule: false });
  assert.deepEqual(settings, { templateId: id, intervalDays: 30, reminderDays: 0, quarantineDays: null, autoSchedule: false });
  const due = procedureNextDate(new Date('2026-01-01T22:30:00Z'), undefined, settings.intervalDays, null);
  assert.equal(due.toISOString(), '2026-01-31T22:30:00.000Z');
  assert.equal(procedureReminderAt(due, 5).toISOString(), '2026-01-26T21:00:00.000Z');
  assert.equal(procedureNextDate(new Date(), null, 30, null), null);
  template.archived = true;
  await assert.rejects(resolveVetProcedure(tx, { templateId: id }), e => e.getStatus() === 404);
  assert.deepEqual((await resolveVetProcedure(tx, {}, settings)).settings, settings);
});

test('vet DTO validates every procedure, rejects invalid values and normalizes blank query parameters', async () => {
  for (const type of ['VACCINATION', 'DEWORMING', 'BLOOD_TEST', 'FARRIER', 'EXAMINATION', 'TREATMENT', 'DENTAL', 'CASTRATION', 'TEETH_FLOATING']) {
    assert.equal((await validate(plainToInstance(CreateVetRecordDto, { ...dto, type }))).length, 0);
    assert.equal((await validate(plainToInstance(VetRecordQueryDto, { type }))).length, 0);
  }
  for (const patch of [{ title: ' ' }, { specialist: '' }, { horseId: 'x' }, { performedAt: 'x' }, { performedAt: '2026-02-30' }, { cost: -1 }, { cost: 1.001 }, { documentUrl: 'javascript:alert(1)' }, { type: 'shoeing' }]) assert.ok((await validate(plainToInstance(CreateVetRecordDto, { ...dto, ...patch }))).length);
  const query = plainToInstance(VetRecordQueryDto, { horseId: '', type: '', from: '', to: '', offset: '', limit: '' });
  assert.equal((await validate(query)).length, 0);
  assert.equal(query.horseId, undefined); assert.equal(query.limit, undefined);
  const numeric = plainToInstance(VetRecordQueryDto, { offset: '20', limit: '10' });
  assert.equal(numeric.offset, 20); assert.equal(numeric.limit, 10);
  assert.equal((await validate(plainToInstance(BatchVetRecordDto, { ...dto, horseId: undefined, horseIds: [id] }))).length, 0);
  assert.ok((await validate(plainToInstance(BatchVetRecordDto, { ...dto, horseIds: [id, id] }))).length);
});

test('due dates use Moscow calendar days at the UTC boundary and default intervals preserve local time', () => {
  const now = new Date('2026-10-17T21:00:00Z'); // 18 October in Moscow
  assert.equal(vetDueStatus(new Date('2026-10-17T20:59:59Z'), now), 'overdue');
  assert.equal(vetDueStatus(new Date('2026-10-17T21:00:00Z'), now), 'soon');
  assert.equal(vetDueStatus(new Date('2026-11-17T21:00:00Z'), now), 'current');
  assert.equal(vetDueStatus(null, now), 'none');
  assert.equal(nextVetDate('DEWORMING', new Date('2026-01-01T09:00Z')).toISOString(), '2026-04-01T09:00:00.000Z');
  assert.equal(nextVetDate('FARRIER', new Date('2026-01-01T09:00Z')).toISOString(), '2026-02-15T09:00:00.000Z');
  assert.equal(nextVetDate('EXAMINATION', new Date()), null);
});

function fixture() {
  const writes = []; const tx = { $queryRaw: async () => [], horse: { findUnique: async () => ({ id }), update: async ({ data }) => data },
    vetRecord: { create: async ({ data }) => { writes.push(data); return { id: 'record', ...data }; }, findUnique: async () => ({ ...dto, performedAt: new Date('2025-12-31T21:00Z'), nextDueAt: new Date('2026-02-14T21:00Z'), vetName: dto.specialist }), update: async ({ data }) => data } };
  return { service: new VetRecordService({ $transaction: async work => work(tx) }), writes, tx };
}

test('a linked specialist supplies the record name, and deactivation preserves historical links', async () => {
  const { service, tx, writes } = fixture();
  const specialistId = '00000000-0000-4000-8000-000000000002';
  const selected = { name: 'Анна Ветрова', isActive: true };
  tx.vetSpecialist = { findUnique: async () => selected };
  const input = { ...dto, specialist: undefined, specialistId };
  assert.deepEqual(await validate(plainToInstance(CreateVetRecordDto, input)), []);
  assert.ok((await validate(plainToInstance(CreateVetRecordDto, { ...input, specialistId: 'invalid' }))).length);
  assert.equal(plainToInstance(CreateVetRecordDto, { ...input, specialistId: '' }).specialistId, undefined);
  await service.create(input, id);
  assert.equal(writes[0].specialistId, specialistId);
  assert.equal(writes[0].vetName, selected.name);
  assert.equal((await service.update(id, { specialistId })).vetName, selected.name);
  selected.isActive = false;
  await assert.rejects(service.create(input, id), error => error.getStatus() === 404);
  tx.vetRecord.findUnique = async () => writes[0];
  assert.equal((await service.update(id, { specialistId, notes: 'Исправлено' })).vetName, selected.name);
  assert.equal((await service.update(id, { specialistId: null })).vetName, selected.name);
});

test('specialist CRUD follows veterinary module and role permissions', async () => {
  const data = { id, name: 'Анна Ветрова', role: 'VET', phone: '+79991234567' };
  const prisma = {
    $transaction: items => Promise.all(items),
    vetSpecialist: {
      findMany: async () => [data], count: async () => 1, findUniqueOrThrow: async () => data,
      create: async ({ data }) => data, update: async ({ data }) => data, delete: async () => data,
    },
  };
  let vetAccess = 'FULL';
  const module = await Test.createTestingModule({ controllers: [VetSpecialistController], providers: [
    RolesGuard, ModuleAccessGuard, { provide: PrismaService, useValue: prisma },
    { provide: ModuleAccessService, useValue: { forRole: async role => [
      { module: 'VETERINARY', isEnabled: true, accessLevel: role === 'VET' ? vetAccess : role === 'TRAINER' ? 'READ_ONLY' : 'FULL' },
    ] } },
  ] }).overrideGuard(JwtAuthGuard).useValue({ canActivate: context => {
    const req = context.switchToHttp().getRequest();
    req.user = { id, role: req.headers['x-role'] };
    return !!req.user.role;
  } }).overrideGuard(RoleAccessGuard).useValue({ canActivate: () => true }).compile();
  const app = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  await app.listen(0, '127.0.0.1');
  const base = `${await app.getUrl()}/vet-specialists`;
  const call = (path, method, role, body) => fetch(base + path, {
    method, headers: { 'x-role': role, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    const list = await call('?_start=0&_end=20&active=true', 'GET', 'TRAINER');
    assert.equal(list.status, 200);
    assert.equal(list.headers.get('x-total-count'), '1');
    assert.deepEqual(await list.json(), [data]);
    assert.equal((await call('/invalid', 'GET', 'VET')).status, 400);
    assert.equal((await call(`/${id}`, 'GET', 'VET')).status, 200);
    for (const role of ['ADMIN', 'OWNER', 'VET']) {
      assert.equal((await call('', 'POST', role, { name: data.name, role: 'VET' })).status, 201);
      assert.equal((await call(`/${id}`, 'PATCH', role, { isActive: false })).status, 200);
      assert.equal((await call(`/${id}`, 'DELETE', role)).status, 200);
    }
    assert.equal((await call('', 'POST', 'VET', { name: data.name, role: 'invalid' })).status, 400);
    assert.equal((await call(`/${id}`, 'PATCH', 'MANAGER', { isActive: false })).status, 403);
    vetAccess = 'READ_ONLY';
    assert.equal((await call(`/${id}`, 'DELETE', 'VET')).status, 403);
    vetAccess = 'HIDDEN';
    assert.equal((await call('', 'GET', 'VET')).status, 403);
  } finally { await app.close(); }
});

test('performed castration changes only stallions, including edits; teeth floating preserves explicit reminders', async () => {
  for (const sex of ['STALLION', 'MARE', 'GELDING', null]) {
    const { service, tx } = fixture();
    let currentSex = sex;
    tx.horse.updateMany = async ({ where, data }) => {
      assert.deepEqual(where, { id, sex: 'STALLION' });
      assert.deepEqual(data, { sex: 'GELDING' });
      if (currentSex === where.sex) currentSex = data.sex;
    };
    const record = await service.create({ ...dto, type: 'CASTRATION' }, id);
    assert.equal(record.type, 'CASTRATION'); assert.equal(record.nextDueDate, null);
    assert.equal(currentSex, sex === 'STALLION' ? 'GELDING' : sex);
    currentSex = sex;
    await service.update(id, { type: 'CASTRATION' });
    assert.equal(currentSex, sex === 'STALLION' ? 'GELDING' : sex);
    tx.horse.updateMany = async () => assert.fail('Other procedures must not change sex');
    const teeth = await service.create({ ...dto, type: 'TEETH_FLOATING', nextDueDate: '2027-01-01' }, id);
    assert.equal(teeth.nextDueDate.toISOString(), '2026-12-31T21:00:00.000Z');
    assert.equal((await service.create({ ...dto, type: 'TEETH_FLOATING', nextDueDate: null }, id)).nextDueDate, null);
  }
});

test('castration uses the record transaction and propagates horse/record write failures', async () => {
  const { service, tx } = fixture();
  let changes = 0;
  tx.horse.updateMany = async () => { changes++; throw new Error('horse write failed'); };
  tx.vetRecord.create = async () => assert.fail('Record must not be saved after horse update fails');
  await assert.rejects(service.create({ ...dto, type: 'CASTRATION' }, id), /horse write failed/);
  assert.equal(changes, 1);
  tx.horse.updateMany = async () => { changes++; };
  tx.vetRecord.create = async () => { throw new Error('record write failed'); };
  await assert.rejects(service.create({ ...dto, type: 'CASTRATION' }, id), /record write failed/);
  assert.equal(changes, 2);
});
test('create stores author and Moscow dates; explicit null disables reminders; edit preserves or recalculates deadlines', async () => {
  const { service, writes } = fixture();
  await service.create(dto, id);
  assert.equal(writes[0].createdById, id); assert.equal(writes[0].performedAt.toISOString(), '2025-12-31T21:00:00.000Z');
  assert.equal(writes[0].nextDueAt.toISOString(), '2026-02-14T21:00:00.000Z');
  await service.create({ ...dto, nextDueDate: null }, id); assert.equal(writes[1].nextDueAt, null);
  assert.equal((await service.update(id, { notes: 'Новая заметка' })).nextDueDate.toISOString(), '2026-02-14T21:00:00.000Z');
  assert.equal((await service.update(id, { type: 'DEWORMING' })).nextDueDate.toISOString(), '2026-03-31T21:00:00.000Z');
  await assert.rejects(service.create({ ...dto, nextDueDate: '2025-12-31' }, id), e => e.getStatus() === 400);
  await assert.rejects(service.create({ ...dto, performedAt: '2099-01-01' }, id), e => e.getStatus() === 400);
});
test('batch locks all horses before writes and rejects unsupported procedures; health updates synchronize availability', async () => {
  const { service, writes, tx } = fixture();
  await service.batch({ ...dto, type: 'VACCINATION', horseIds: [id, '00000000-0000-4000-8000-000000000002'] }, id); assert.equal(writes.length, 2);
  assert.throws(() => service.batch({ ...dto, horseIds: [id] }, id), e => e.getStatus() === 400);
  tx.horse.findUnique = async () => null;
  await assert.rejects(service.create(dto, id), e => e.getStatus() === 404);
  tx.horse.findUnique = async () => ({ id });
  for (const healthStatus of ['QUARANTINE', 'TREATMENT', 'RETIRED']) assert.equal((await service.health(id, { healthStatus })).isUnavailable, true);
  const healthy = await service.health(id, { healthStatus: 'HEALTHY' }); assert.equal(healthy.status, 'active'); assert.equal(healthy.quarantineUntil, null);
});
test('HTTP RBAC allows trainer reads but prevents trainer writes and manager deletion, even with healthWrite enabled', async () => {
  const service = { list: async () => ({ data: [], total: 0 }), summary: async () => ({}), passport: async () => ({}), create: async d => d, update: async () => ({}), remove: async () => ({}), health: async () => ({}), templates: async () => ({ data: [], total: 0 }), saveTemplate: async d => d };
  const module = await Test.createTestingModule({ controllers: [VetRecordController], providers: [RolesGuard, { provide: VetRecordService, useValue: service }] })
    .overrideGuard(require('../dist/auth/module-access.guard').ModuleAccessGuard).useValue({ canActivate: () => true })
    .overrideGuard(JwtAuthGuard).useValue({ canActivate: c => { const req = c.switchToHttp().getRequest(); req.user = { id, role: req.headers['x-role'] }; return true; } })
    .overrideGuard(RoleAccessGuard).useValue({ canActivate: () => true }).compile();
  const app = module.createNestApplication(); app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  await app.listen(0, '127.0.0.1'); const base = await app.getUrl();
  const call = (path, method, role, body) => fetch(base + path, {
    method, headers: { 'x-role': role, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    assert.equal((await call('/vet/records?limit=&type=', 'GET', 'TRAINER')).status, 200);
    assert.equal((await call('/vet/summary?horseId=', 'GET', 'TRAINER')).status, 200);
    assert.equal((await call('/vet/summary?horseId=invalid', 'GET', 'TRAINER')).status, 400);
    assert.equal((await call(`/vet/horses/${id}/passport`, 'GET', 'TRAINER')).status, 200);
    assert.equal((await call('/vet/records', 'POST', 'TRAINER', dto)).status, 403);
    assert.equal((await call(`/vet/records/${id}`, 'PATCH', 'TRAINER', { notes: 'x' })).status, 403);
    assert.equal((await call(`/vet/records/${id}`, 'DELETE', 'MANAGER')).status, 403);
    assert.equal((await call(`/vet/records/${id}`, 'DELETE', 'ADMIN')).status, 200);
    assert.equal((await call('/vet/records', 'POST', 'MANAGER', dto)).status, 403);
    assert.equal((await call('/vet/records', 'POST', 'VET', dto)).status, 201);
    assert.equal((await call(`/vet/records/${id}`, 'PATCH', 'VET', { notes: 'x' })).status, 200);
    assert.equal((await call(`/vet/records/${id}`, 'DELETE', 'VET')).status, 200);
    assert.equal((await call('/vet/records', 'POST', 'ADMIN', { ...dto, createdById: id })).status, 400);
    const template = { title: 'Осмотр', type: 'EXAMINATION', intervalDays: 30 };
    assert.equal((await call('/vet/templates', 'GET', 'TRAINER')).status, 200);
    assert.equal((await call('/vet/templates', 'POST', 'TRAINER', template)).status, 403);
    assert.equal((await call('/vet/templates', 'POST', 'MANAGER', template)).status, 201);
    assert.equal((await call('/vet/templates/invalid', 'PATCH', 'ADMIN', template)).status, 400);
  } finally { await app.close(); }
});
