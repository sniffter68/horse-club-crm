require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { VetRecordService } = require('../dist/boarding/vet-record.service');
const { VetCalendarService } = require('../dist/boarding/vet-calendar.service');
const { QuarantineExpirationService } = require('../dist/horses/quarantine-expiration.service');
const { applyProcedureQuarantine } = require('../dist/boarding/vet-procedure');
const { HorseHealthLogsService } = require('../dist/horse-health-logs/horse-health-logs.service');
const { BookingRulesService } = require('../dist/bookings/booking-rules.service');
const { NotificationDigestService } = require('../dist/settings/notification-digest.service');
const { clubNotificationPending } = require('../dist/settings/club-notifications');
const { seedVet } = require('../prisma/seed-vet.cjs');
const { DateTime } = require('luxon');

test('PostgreSQL expires dated quarantine at the Moscow boundary and preserves other restrictions', { skip: process.env.RUN_TRIAD_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.startsWith('/horse_os_triad_check_'));
  const p = new PrismaClient();
  const ids = Array.from({ length: 5 }, () => randomUUID());
  const [expiring, openEnded, extended, archived, treatment] = ids;
  const cutoff = new Date('2099-01-01T21:00:00.000Z');
  try {
    const quarantine = { status: 'quarantine', healthStatus: 'QUARANTINE', isUnavailable: true };
    await p.horse.createMany({ data: [
      { id: expiring, name: 'Карантин с датой' },
      { id: openEnded, name: 'Бессрочный карантин', ...quarantine },
      { id: extended, name: 'Продлённый карантин', ...quarantine, quarantineUntil: new Date('2099-01-03T21:00Z') },
      { id: archived, name: 'Архивная лошадь', ...quarantine, quarantineUntil: cutoff, deletedAt: cutoff },
      { id: treatment, name: 'Лечение', healthStatus: 'TREATMENT', status: 'sick', isUnavailable: true },
    ] });
    const records = new VetRecordService(p);
    const saved = await records.health(expiring, { healthStatus: 'QUARANTINE', quarantineUntil: '2099-01-01' });
    assert.equal(+saved.quarantineUntil, +cutoff - 1);
    const service = new QuarantineExpirationService(p);
    await service.releaseExpired(new Date(+cutoff - 2));
    const find = id => p.horse.findUniqueOrThrow({ where: { id } });
    assert.equal((await find(expiring)).healthStatus, 'QUARANTINE');
    await applyProcedureQuarantine(p, treatment, cutoff, 5, cutoff);
    await Promise.all([service.releaseExpired(cutoff), service.releaseExpired(cutoff)]);
    const released = await find(expiring);
    assert.deepEqual([released.healthStatus, released.status, released.isUnavailable, released.quarantineUntil], ['HEALTHY', 'active', false, null]);
    for (const id of [openEnded, extended, archived]) {
      const current = await find(id);
      assert.equal(current.healthStatus, 'QUARANTINE');
      assert.equal(current.isUnavailable, true);
    }
    assert.equal((await find(treatment)).healthStatus, 'TREATMENT');
  } finally {
    try { await p.horse.deleteMany({ where: { id: { in: ids } } }); }
    finally { await p.$disconnect(); }
  }
});

test('PostgreSQL vet settings, active pauses and independent reminders with one preferred delivery', { skip: process.env.RUN_TRIAD_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.startsWith('/horse_os_triad_check_'));
  const p = new PrismaClient();
  const now = DateTime.now().setZone('Europe/Moscow');
  const performed = now.minus({ days: 1 });
  const author = randomUUID();
  const telegramUserId = '123454321';
  const vkUserId = 987654321n;
  try {
    const expectedVaccinations = new Map([
      ['VAC-LEP', 'Вакцинация против лептоспироза'],
      ['VAC-ANTHRAX', 'Вакцинация против сибирской язвы'],
      ['VAC-DERM', 'Вакцинация против дерматофитозов (дерматомикозов)'],
      ['VAC-FLU-TET', 'Вакцинация против гриппа и столбняка'],
    ]);
    const vaccineFilter = { code: { in: [...expectedVaccinations.keys()] } };
    const migrated = await p.vetProcedure.findMany({ where: vaccineFilter, orderBy: { code: 'asc' } });
    assert.equal(migrated.length, expectedVaccinations.size);
    for (const vaccination of migrated) {
      assert.equal(vaccination.name, expectedVaccinations.get(vaccination.code));
      assert.equal(vaccination.workPauseDays, null);
    }
    await seedVet(p);
    assert.equal(await p.vetProcedure.count(), 139);
    assert.deepEqual(await p.vetProcedure.findMany({ where: vaccineFilter, orderBy: { code: 'asc' } }), migrated);
    assert.equal(await p.vetMedication.count(), 108);
    const procedure = await p.vetProcedure.update({ where: { code: 'VAC-FLU' }, data: { name: 'Проверка', isActive: false, workPauseDays: 2 } });
    const medication = await p.vetMedication.findFirstOrThrow();
    await p.vetMedication.update({ where: { id: medication.id }, data: { isActive: false } });
    await seedVet(p);
    const refreshed = await p.vetProcedure.findUniqueOrThrow({ where: { id: procedure.id } });
    assert.equal(refreshed.isActive, false);
    assert.equal(refreshed.workPauseDays, 2);
    assert.notEqual(refreshed.name, procedure.name);
    assert.equal((await p.vetMedication.findUniqueOrThrow({ where: { id: medication.id } })).isActive, false);
    await p.vetProcedure.update({ where: { id: procedure.id }, data: { isActive: true } });
    await p.vetMedication.update({ where: { id: medication.id }, data: { isActive: true } });
    await p.user.create({ data: { id: author, email: `${author}@vet.test`, passwordHash: 'test', role: 'ADMIN', telegramUserId, vkUserId } });
    const horse = await p.horse.create({ data: { name: 'Паузa' } });
    const trainer = await p.trainer.create({ data: { name: 'Тренер' } });
    const client = await p.client.create({ data: { name: 'Клиент' } });
    const notificationSettings = { adminDigest: false, adminRecipientIds: [author], vetReminderTime: '00:00',
      eventRules: { adminVet: { enabled: true, channel: 'VK' } } };
    await p.clubNotificationSettings.upsert({ where: { id: 1 }, create: notificationSettings, update: notificationSettings });
    const service = new VetRecordService(p);
    const record = await service.create({ horseId: horse.id, procedureId: procedure.id, medicationId: medication.id,
      performedAt: performed.toISO(), nextDueAt: now.startOf('day').toISO(), passportEntry: true }, author);
    assert.equal(record.createdById, author);
    assert.equal(record.type, 'VACCINATION');
    assert.equal(record.title, refreshed.name);
    assert.equal(record.catalogMedication.id, medication.id);
    assert.equal(record.workPauseUntil.toISOString(), performed.plus({ days: 2 }).toUTC().toISO());
    const input = { lockResources: false, trainerId: trainer.id, participants: [{ clientId: client.id, horseId: horse.id }],
      start: now.plus({ days: 3 }).startOf('day').plus({ hours: 10 }).toJSDate(),
      end: now.plus({ days: 3 }).startOf('day').plus({ hours: 11 }).toJSDate() };
    const rules = new BookingRulesService();
    await assert.rejects(rules.validate(p, input), error => error.code === 'HORSE_WORK_PAUSE');
    const cleared = await service.update(record.id, { workPauseUntil: null });
    assert.equal(cleared.workPauseUntil, null);
    await rules.validate(p, input);
    const restored = await service.update(record.id, { notes: 'Контроль' });
    assert.equal(restored.workPauseUntil.toISOString(), record.workPauseUntil.toISOString());
    const notifications = new NotificationDigestService(p);
    await notifications.vetReminders(now.toJSDate());
    await notifications.vetReminders(now.toJSDate());
    const where = { key: { startsWith: `club|adminVet|admin|${author}|admin:digest:vet:${record.id}:` } };
    assert.equal(await p.telegramNotification.count({ where }), 0);
    assert.equal(await p.vkNotification.count({ where }), 1);
    const queued = await p.vkNotification.findFirstOrThrow({ where });
    await p.clubNotificationSettings.update({ where: { id: 1 }, data: { eventRules: { adminVet: { enabled: true, channel: 'TELEGRAM' } } } });
    await notifications.vetReminders(now.toJSDate());
    assert.equal(await p.telegramNotification.count({ where }), 0);
    assert.equal(await clubNotificationPending(p, queued.key, 'VK', queued.peerId), true);
    const appointment = await p.vetEvent.findUniqueOrThrow({ where: { predecessorId: record.id } });
    const calendar = new VetCalendarService(p);
    await assert.rejects(calendar.complete(appointment.id, { performedBy: 'Ветеринар' }, author, false), error => error.getStatus() === 403);
    await calendar.complete(appointment.id, { performedBy: 'Ветеринар' }, author);
    const repeat = await service.find(appointment.id);
    assert.equal(repeat.procedureId, procedure.id);
    assert.equal(+repeat.workPauseUntil, +DateTime.fromJSDate(repeat.performedAt, { zone: 'Europe/Moscow' }).plus({ days: 2 }));
    assert.equal(await clubNotificationPending(p, queued.key, 'VK', queued.peerId), false);
  } finally { await p.$disconnect(); }
});

test('template settings reach the calendar and quarantine blocks booking without shortening an existing restriction', { skip: process.env.RUN_TRIAD_TESTS !== '1' }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.startsWith('/horse_os_triad_check_'));
  const prisma = new PrismaClient();
  const records = new VetRecordService(prisma);
  const calendar = new VetCalendarService(prisma);
  const author = randomUUID(), horseId = randomUUID();
  const zone = 'Europe/Moscow';
  const now = DateTime.now().setZone(zone).minus({ seconds: 2 }).startOf('second');
  try {
    assert.ok((await records.templates()).data.some(template => template.title === 'Грипп + столбняк'));
    await prisma.user.create({ data: { id: author, email: `${author}@vet.test`, passwordHash: 'test', role: 'ADMIN' } });
    await prisma.horse.create({ data: { id: horseId, name: 'Шаблон тест' } });
    const settings = { type: 'EXAMINATION', title: 'Осмотр после въезда', intervalDays: 45, reminderDays: 46, quarantineDays: 5 };
    const template = await records.saveTemplate(settings);
    const details = { templateId: template.id, horseId, performedAt: now.toISO(), specialist: 'Ветеринар' };
    await assert.rejects(records.create(details, randomUUID()));
    assert.equal((await prisma.horse.findUniqueOrThrow({ where: { id: horseId } })).healthStatus, 'HEALTHY');
    const record = await records.create(details, author);
    assert.equal(record.nextDueDate.toISOString(), now.plus({ days: 45 }).toUTC().toISO());
    const lookup = () => prisma.vetEvent.findUniqueOrThrow({ where: { predecessorId: record.id } });
    const followup = await lookup();
    assert.equal(followup.reminderAt.toISOString(), now.minus({ days: 1 }).startOf('day').toUTC().toISO());
    assert.equal((await calendar.list({ horseId, withinDays: 14 }, true)).data[0].id, followup.id);
    assert.equal((await records.list({ horseId, due: 'soon' })).data[0].dueStatus, 'soon');
    const quarantined = await prisma.horse.findUniqueOrThrow({ where: { id: horseId } });
    assert.equal(quarantined.healthStatus, 'QUARANTINE');
    assert.equal(quarantined.status, 'quarantine');
    assert.equal(quarantined.isUnavailable, true);
    assert.equal(quarantined.quarantineUntil.toISOString(), now.plus({ days: 5 }).toUTC().toISO());
    await assert.rejects(new BookingRulesService().validate({
      trainer: { findUnique: async () => ({ isActive: true }) },
      horse: { findMany: async () => [quarantined] },
      client: { findMany: async () => [{ id: author }] },
    }, { lockResources: false, trainerId: author, participants: [{ clientId: author, horseId }],
      start: now.plus({ days: 1 }).toJSDate(), end: now.plus({ days: 1, hours: 1 }).toJSDate() }), /на карантине до/);

    await records.update(record.id, { intervalDays: 30, reminderDays: 10, quarantineDays: 2 });
    const changed = await lookup();
    assert.equal(changed.id, followup.id);
    assert.equal(changed.eventDate.toISOString(), now.plus({ days: 30 }).toUTC().toISO());
    assert.equal(changed.reminderAt.toISOString(), now.plus({ days: 20 }).startOf('day').toUTC().toISO());
    assert.deepEqual((await prisma.horse.findUniqueOrThrow({ where: { id: horseId } })).quarantineUntil, quarantined.quarantineUntil);
    await records.update(record.id, { autoSchedule: false });
    assert.equal(await prisma.vetEvent.findUnique({ where: { predecessorId: record.id } }), null);
    assert.equal((await records.list({ horseId })).data[0].dueStatus, 'manual');
    await records.update(record.id, { autoSchedule: true, reminderDays: null });
    assert.equal((await lookup()).reminderAt, null);

    const plannedTemplate = await records.saveTemplate({ ...settings, title: 'Повторный осмотр', quarantineDays: 9 });
    const planned = await calendar.create({ horseId, templateId: plannedTemplate.id, eventDate: now.plus({ days: 7 }).toISO() }, author);
    assert.deepEqual((await prisma.horse.findUniqueOrThrow({ where: { id: horseId } })).quarantineUntil, quarantined.quarantineUntil);
    await records.saveTemplate({ ...settings, intervalDays: 60, archived: true }, plannedTemplate.id);
    await assert.rejects(calendar.create({ horseId, templateId: plannedTemplate.id, eventDate: now.toISO() }, author), e => e.getStatus() === 404);
    const completed = await calendar.complete(planned.id, { performedBy: 'Ветеринар' }, author);
    await calendar.complete(planned.id, { quarantineDays: 20 }, author);
    const performed = await prisma.vetRecord.findUniqueOrThrow({ where: { id: planned.id } });
    assert.equal(performed.intervalDays, 45);
    assert.equal(performed.title, 'Повторный осмотр');
    assert.equal(performed.nextDueAt.toISOString(), DateTime.fromJSDate(completed.eventDate, { zone }).plus({ days: 45 }).toUTC().toISO());
    assert.equal((await prisma.horse.findUniqueOrThrow({ where: { id: horseId } })).quarantineUntil.toISOString(),
      DateTime.fromJSDate(completed.eventDate, { zone }).plus({ days: 9 }).toUTC().toISO());
    assert.equal(await prisma.vetEvent.count({ where: { predecessorId: planned.id } }), 1);

    const skipped = await calendar.create({ horseId, templateId: template.id, eventDate: now.plus({ days: 7 }).toISO(), nextDueDate: null }, author);
    const done = await calendar.complete(skipped.id, { performedBy: 'Ветеринар' }, author);
    assert.equal(done.templateId, template.id);
    assert.equal(done.nextDueDate, null);
    assert.equal(await prisma.vetEvent.count({ where: { predecessorId: skipped.id } }), 0);
  } finally {
    await prisma.$disconnect();
  }
});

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
    assert.equal((await p.vetRecord.findUnique({ where: { id: old.id } })).nextDueAt, null);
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
    assert.equal(result.vetName, 'Другой коваль');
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
