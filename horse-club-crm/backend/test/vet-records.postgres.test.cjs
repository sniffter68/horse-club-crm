require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { VetRecordService } = require('../dist/boarding/vet-record.service');
const { VetCalendarService } = require('../dist/boarding/vet-calendar.service');
const { HorseHealthLogsService } = require('../dist/horse-health-logs/horse-health-logs.service');

test('PostgreSQL vet CRUD, superseded reminders, atomic batch, passport and health status', { skip: process.env.RUN_TRIAD_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.startsWith('/horse_os_triad_check_'));
  const p = new PrismaClient(); const service = new VetRecordService(p);
  const authorId = randomUUID(), horseId = randomUUID(), privateId = randomUUID();
  try {
    await p.user.create({ data: { id: authorId, email: `${authorId}@vet.test`, passwordHash: 'test', role: 'ADMIN' } });
    await p.horse.createMany({ data: [{ id: horseId, name: 'Вет тест' }, { id: privateId, name: 'Частная лошадь', ownerType: 'private' }] });
    const details = { horseId, type: 'FARRIER', title: 'Расчистка', specialist: 'Коваль', performedAt: '2026-01-01', cost: 1500.25 };
    const old = await service.create(details, authorId);
    assert.equal(old.cost.toFixed(2), '1500.25');
    await service.create({ ...details, performedAt: '2026-02-01', nextDueDate: '2026-03-18' }, authorId);
    const summary = await service.summary(new Date('2026-03-01T09:00Z'));
    assert.equal(summary.overdue.filter(r => r.horseId === horseId).length, 0);
    assert.equal(summary.next30Days.filter(r => r.horseId === horseId).length, 1);
    const before = await p.vetRecord.count();
    await assert.rejects(service.batch({ ...details, type: 'VACCINATION', horseIds: [horseId, randomUUID()] }, authorId));
    assert.equal(await p.vetRecord.count(), before);
    await service.batch({ ...details, type: 'VACCINATION', title: 'Грипп', horseIds: [horseId, privateId] }, authorId);
    assert.equal((await service.list({ horseId: privateId, type: 'VACCINATION', offset: 0, limit: 20 })).total, 1);
    await service.health(horseId, { healthStatus: 'QUARANTINE' });
    const passport = await service.passport(horseId);
    assert.equal(passport.horse.vetRecords.length, 3); assert.equal(passport.horse.isUnavailable, true); assert.equal(passport.horse.status, 'quarantine');
    await service.update(old.id, { notes: 'Акт', nextDueDate: null });
    assert.equal((await p.vetRecord.findUnique({ where: { id: old.id } })).nextDueDate, null);
    await service.remove(old.id); assert.equal(await p.vetRecord.findUnique({ where: { id: old.id } }), null);
    await p.horse.update({ where: { id: horseId }, data: { sex: 'STALLION' } });
    // A foreign-key failure after the horse update must roll back both changes.
    await assert.rejects(service.create({ ...details, type: 'CASTRATION' }, randomUUID()));
    assert.equal((await p.horse.findUniqueOrThrow({ where: { id: horseId } })).sex, 'STALLION');
    const castration = await service.create({ ...details, type: 'CASTRATION' }, authorId);
    assert.equal((await service.passport(horseId)).horse.sex, 'GELDING');
    await service.remove(castration.id);
    assert.equal((await p.horse.findUniqueOrThrow({ where: { id: horseId } })).sex, 'GELDING');
    const teeth = await service.create({ ...details, type: 'TEETH_FLOATING', nextDueDate: '2027-01-01' }, authorId);
    assert.equal(teeth.nextDueDate.toISOString(), '2026-12-31T21:00:00.000Z');
  } finally {
    await p.vetRecord.deleteMany({ where: { horseId: { in: [horseId, privateId] } } });
    await p.horse.deleteMany({ where: { id: { in: [horseId, privateId] } } });
    await p.user.deleteMany({ where: { id: authorId } }); await p.$disconnect();
  }
});

test('calendar, record deadlines and horse dates stay in sync through repeat completion and deletion', { skip: process.env.RUN_TRIAD_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.startsWith('/horse_os_triad_check_'));
  const prisma = new PrismaClient();
  const records = new VetRecordService(prisma);
  const calendar = new VetCalendarService(prisma);
  const logs = new HorseHealthLogsService(prisma);
  const author = randomUUID();
  const horseId = randomUUID();
  try {
    await prisma.user.create({ data: { id: author, email: `${author}@vet.test`, passwordHash: 'test', role: 'ADMIN' } });
    await prisma.horse.create({ data: { id: horseId, name: 'Лошадь для проверки календаря' } });
    const details = { horseId, type: 'FARRIER', title: 'Плановая расчистка', specialist: 'Коваль' };
    const old = await records.create({ ...details, performedAt: '2025-01-01', nextDueDate: '2025-02-01' }, author);
    const latest = await records.create({ ...details, title: 'ПЛАНОВАЯ РАСЧИСТКА', performedAt: '2025-02-01', nextDueDate: '2025-03-01' }, author);
    const other = await records.create({ ...details, title: 'Ковка', performedAt: '2025-02-01', nextDueDate: '2099-01-01' }, author);
    const late = await calendar.list({ horseId, status: 'overdue', limit: 1 });
    assert.equal(late.total, 1);
    const appointment = late.data[0];
    assert.equal(appointment.predecessorId, latest.id);
    assert.equal(appointment.title, latest.title);
    assert.equal(appointment.source, 'record');
    assert.equal((await prisma.vetEvent.findUniqueOrThrow({ where: { predecessorId: old.id } })).sourceVetRecordId, latest.id);
    assert.equal((await records.list({ horseId, due: 'overdue', limit: 1 })).total, 1);
    assert.equal((await calendar.list({ horseId, status: 'scheduled' })).total, 1);
    assert.equal((await calendar.list({ horseId, status: 'scheduled', withinDays: 14 })).total, 0);

    await records.update(latest.id, { nextDueDate: '2025-03-02' });
    const rescheduled = await prisma.vetEvent.findUniqueOrThrow({ where: { id: appointment.id } });
    assert.equal(rescheduled.eventDate.toISOString(), '2025-03-01T21:00:00.000Z');
    assert.deepEqual((await records.summary(undefined, horseId)).reminders.overdue.map(entry => entry.id), [appointment.id]);
    assert.equal((await prisma.horse.findUniqueOrThrow({ where: { id: horseId } })).nextShoeingDate.toISOString(), rescheduled.eventDate.toISOString());

    await assert.rejects(calendar.complete(appointment.id, {}, author), error => error.getStatus() === 400);
    const [completed] = await Promise.all([
      calendar.complete(appointment.id, { performedBy: 'Другой коваль' }, author),
      calendar.complete(appointment.id, { performedBy: 'Другой коваль' }, author),
    ]);
    assert.equal(completed.status, 'completed');
    const result = await prisma.vetRecord.findUniqueOrThrow({ where: { id: appointment.id } });
    assert.equal(result.title, latest.title);
    assert.equal(result.createdById, author);
    assert.equal(result.specialist, 'Другой коваль');
    assert.equal(await prisma.vetEvent.count({ where: { predecessorId: result.id, status: 'scheduled' } }), 1);
    assert.equal((await records.list({ horseId })).data.find(entry => entry.id === latest.id).dueStatus, 'completed');
    assert.equal((await records.list({ horseId, due: 'overdue' })).total, 0);

    await records.remove(latest.id);
    assert.equal((await prisma.vetEvent.findUniqueOrThrow({ where: { id: result.id } })).predecessorId, null);
    await records.remove(result.id);
    assert.equal((await calendar.list({ horseId, status: 'overdue' })).data[0].predecessorId, old.id);
    await records.update(old.id, { nextDueDate: null });
    assert.equal((await calendar.list({ horseId, status: 'overdue' })).total, 0);
    assert.equal((await calendar.list({ horseId, status: 'scheduled' })).data[0].predecessorId, other.id);

    await records.update(old.id, { nextDueDate: '2025-02-01' });
    const repeat = await records.create({ ...details, performedAt: '2025-02-02', nextDueDate: null }, author);
    assert.equal((await prisma.vetEvent.findUniqueOrThrow({ where: { id: repeat.id } })).predecessorId, old.id);
    await records.update(repeat.id, { performedAt: '2024-12-31', nextDueDate: null });
    assert.equal((await prisma.vetEvent.findUniqueOrThrow({ where: { id: repeat.id } })).predecessorId, null);
    assert.equal((await calendar.list({ horseId, status: 'overdue' })).data[0].predecessorId, old.id);
    await records.update(old.id, { nextDueDate: null });

    const oldLog = await logs.create({ horseId, type: 'INSPECTION', occurredAt: '2025-01-01', nextDueAt: '2025-02-01' });
    const log = await logs.create({ horseId, type: 'INSPECTION', occurredAt: '2025-01-02', nextDueAt: '2025-02-02' });
    assert.equal((await logs.findAll({})).data.find(entry => entry.id === oldLog.id).dueStatus, 'superseded');
    const active = (await calendar.list({ horseId, status: 'overdue' })).data[0];
    assert.equal(active.predecessorId, log.id);
    assert.equal(active.source, 'healthLog');
    await calendar.complete(active.id, { nextDueDate: null });
    await logs.remove(log.id);
    assert.equal(await prisma.vetEvent.findUnique({ where: { id: log.id } }), null);
    assert.equal((await prisma.vetEvent.findUniqueOrThrow({ where: { id: active.id } })).status, 'completed');
    assert.equal((await calendar.list({ horseId, status: 'overdue' })).data[0].predecessorId, oldLog.id);
  } finally {
    await prisma.vetRecord.deleteMany({ where: { horseId } });
    await prisma.horseHealthLog.deleteMany({ where: { horseId } });
    await prisma.vetEvent.deleteMany({ where: { horseId } });
    await prisma.horse.deleteMany({ where: { id: horseId } });
    await prisma.user.deleteMany({ where: { id: author } });
    await prisma.$disconnect();
  }
});
