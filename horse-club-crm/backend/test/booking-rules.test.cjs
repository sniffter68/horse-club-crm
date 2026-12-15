const { silentNotificationSettings } = require('./club-notification-fixtures.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { BookingRulesService } = require('../dist/bookings/booking-rules.service');
const { BookingsService } = require('../dist/bookings/bookings.service');
const { Prisma } = require('@prisma/client');
const rules = new BookingRulesService();
const actor = { id: 'admin', email: 'admin@test.local', role: 'ADMIN' };
const at = time => new Date(`2026-10-09T${time}:00Z`);
function fixture({ horse = {}, client = {}, arena = {}, trainer = {}, bookings = [], lessons = [] } = {}) {
  const locks = [], writes = [];
  const tx = { ...silentNotificationSettings,
    clubSchedule: { findUnique: async () => ({ openTime: '00:00', closeTime: '23:59', daysOfWeekOff: [] }) },
    bookingHorseChange: { create: async () => ({}) },
    $queryRaw: async sql => { locks.push({ query: sql.text, values: sql.values }); return []; },
    horse: { findMany: async () => [{ id: 'horse', status: 'active', isUnavailable: false, maxRiderWeight: 85, maxDailyWorkloadMinutes: 120, requiredRestMinutes: 45, ...horse }] },
    client: { findMany: async () => [{ id: 'client', weightKg: null, ...client }] },
    trainer: { findUnique: async () => ({ id: 'trainer', isActive: true, ...trainer }) },
    arena: { findUnique: async () => ({ id: 'arena', isActive: true, isUnavailable: false, maxRidersCapacity: 2, ...arena }) },
    booking: { findMany: async () => bookings, create: async ({ data }) => { writes.push(data); return { id: 'new', ...data }; } },
    lesson: { findMany: async () => lessons },
    membership: { findUnique: async () => ({ clientId: 'client' }) },
  };
  const input = { trainerId: 'trainer', arenaId: 'arena', participants: [{ clientId: 'client', horseId: 'horse' }], start: at('10:00'), end: at('10:30') };
  const booking = { horseId: 'horse', trainerId: 'other-trainer', arenaId: 'other-arena', startTime: at('08:00'), endTime: at('08:30') };
  return { tx, input, booking, locks, writes };
}
const failure = code => error => error.getStatus() === 409 && error.getResponse().code === code;

test('a pony service accepts only ponies and preserves work restrictions', async () => {
  for (const animalType of ['HORSE', 'PONY']) {
    const { tx, input } = fixture({ horse: { animalType } });
    await rules.validate(tx, input);
    input.participants[0].requiredAnimalType = 'PONY';
    if (animalType === 'PONY') await rules.validate(tx, input);
    else await assert.rejects(rules.validate(tx, input), failure('HORSE_TYPE_MISMATCH'));
  }
  const { tx, input } = fixture({ horse: { animalType: 'PONY', healthStatus: 'QUARANTINE' } });
  input.participants[0].requiredAnimalType = 'PONY';
  await assert.rejects(rules.validate(tx, input), error => error.getStatus() === 400);
});

test('shared availability enforces the lower legacy minute limit for standalone reservations too', async () => {
  const f = fixture({ horse: { maxDailyMinutes: 20, maxDailyWorkloadMinutes: 120 } });
  await assert.rejects(rules.validate(f.tx, f.input), error => failure('HORSE_OVERLOADED')(error) && error.getResponse().details.limitMinutes === 20);
});

test('archived horse cannot be assigned by UUID even if its active flags are stale', async () => {
  const f = fixture({ horse: { deletedAt: new Date(), isUnavailable: false, status: 'active' } });
  await assert.rejects(rules.validate(f.tx, f.input), failure('RESOURCE_NOT_FOUND'));
  assert.equal(f.writes.length, 0);
});

test('health restrictions return 400 for individual and group assignments, including expired quarantine dates', async () => {
  for (const healthStatus of ['QUARANTINE', 'TREATMENT', 'RETIRED']) {
    for (const group of [false, true]) {
      const { tx, input } = fixture({ horse: { healthStatus, quarantineUntil: new Date('2020-01-01') } });
      if (group) input.participants.push({ clientId: 'client' });
      await assert.rejects(rules.validate(tx, input), e => e.getStatus() === 400 && /запрещено/.test(e.message));
    }
  }
});

test('client DTO accepts nullable measured weight and rejects invalid measurements', async () => {
  const { plainToInstance } = require('class-transformer');
  const { validate } = require('class-validator');
  const { CreateClientDto } = require('../dist/clients/dto/create-client.dto');
  for (const weightKg of [null, 85.25]) assert.equal((await validate(plainToInstance(CreateClientDto, { name: 'QA', weightKg }))).length, 0);
  for (const weightKg of [0, -1, 1000, 85.001, 'bad', Infinity]) assert.ok((await validate(plainToInstance(CreateClientDto, { name: 'QA', weightKg }))).length > 0);
});

test('successful booking validates and inserts inside a serializable interactive transaction after row locks', async () => {
  const { tx, locks, writes } = fixture();
  const service = new BookingsService({ $transaction: async (work, options) => {
    assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);
    return work(tx);
  } }, rules);
  const result = await service.createBooking({ clientId: 'client', trainerId: 'trainer', horseId: 'horse', arenaId: 'arena', startTime: at('10:00').toISOString(), endTime: at('10:30').toISOString(), serviceType: 'dressage', costAmount: 1234.56 });
  assert.equal(result.status, 'scheduled'); assert.equal(writes.length, 1);
  assert.equal(String(result.costAmount), '1234.56');
  assert.equal(locks.length, 4);
  assert.deepEqual(locks.map(l => l.values[0]), ['arena', 'horse', 'trainer', 'client']);
  for (const lock of locks) assert.match(lock.query, /FOR UPDATE/);
});
test('rejects rider weight, but accepts the exact horse limit and unknown weight', async () => {
  for (const weightKg of [null, 85]) { const f = fixture({ client: { weightKg } }); await rules.validate(f.tx, f.input); }
  const f = fixture({ client: { weightKg: 85.01 } });
  await assert.rejects(rules.validate(f.tx, f.input), failure('RIDER_WEIGHT_EXCEEDED'));
});

test('availability preview uses the same rest rules without acquiring reservation locks', async () => {
  const f = fixture();
  await rules.validate(f.tx, { ...f.input, lockResources: false });
  assert.equal(f.locks.length, 0);
  const busy = fixture({ bookings: [{ ...f.booking, startTime: at('09:30'), endTime: at('10:00') }] });
  await assert.rejects(rules.validate(busy.tx, { ...busy.input, lockResources: false }), failure('HORSE_REST_VIOLATION'));
  assert.equal(busy.locks.length, 0);
});
test('rejects unavailable horses, trainers and arenas', async () => {
  for (const status of ['rest', 'sick', 'quarantine']) { const f = fixture({ horse: { status } }); await assert.rejects(rules.validate(f.tx, f.input), failure('HORSE_UNAVAILABLE')); }
  for (const [config, code] of [[{ trainer: { isActive: false } }, 'TRAINER_UNAVAILABLE'], [{ arena: { isActive: false } }, 'ARENA_UNAVAILABLE']]) {
    const f = fixture(config); await assert.rejects(rules.validate(f.tx, f.input), failure(code));
  }
});
test('daily workload accepts the exact limit and rejects one minute above it', async () => {
  const base = fixture().booking;
  for (const [minutes, rejects] of [[90, false], [91, true]]) {
    const f = fixture({ bookings: [{ ...base, startTime: at('07:00'), endTime: new Date(+at('07:00') + minutes * 60000) }] });
    if (rejects) await assert.rejects(rules.validate(f.tx, f.input), failure('HORSE_OVERLOADED'));
    else await rules.validate(f.tx, f.input);
  }
});
test('rest accepts exactly 45 minutes and rejects a one-second deficit on either side', async () => {
  const base = fixture().booking;
  for (const [startTime, endTime, rejects] of [[at('08:45'), at('09:15'), false], [at('08:45'), new Date(+at('09:15') + 1000), true], [new Date(+at('11:15') - 1000), at('11:45'), true]]) {
    const f = fixture({ bookings: [{ ...base, startTime, endTime }] });
    if (rejects) await assert.rejects(rules.validate(f.tx, f.input), failure('HORSE_REST_VIOLATION'));
    else await rules.validate(f.tx, f.input);
  }
});
test('trainer overlap and adjacent intervals allow independent riders', async () => {
  const base = fixture().booking;
  for (const startTime of [at('10:00'), at('10:29'), at('10:30')]) {
    const f = fixture({ bookings: [{ ...base, clientId: 'other-client', trainerId: 'trainer', horseId: 'other', startTime, endTime: at('11:00') }] });
    await rules.validate(f.tx, f.input);
  }
});

test('trainer capacity combines direct and group riders, accepting the exact limit', async () => {
  for (const maxParallelLessons of [3, 4]) {
    const f = fixture({ trainer: { maxParallelLessons }, bookings: [{ trainerId: 'trainer', clientId: 'other', horseId: 'other', startTime: at('10:00'), endTime: at('10:30') }],
      lessons: [{ trainerId: 'trainer', arenaId: 'elsewhere', startTime: at('10:00'), endTime: at('10:30'), bookings: [{ clientId: 'a' }, { clientId: 'b' }] }] });
    if (maxParallelLessons === 4) await rules.validate(f.tx, f.input);
    else await assert.rejects(rules.validate(f.tx, f.input), error => failure('TRAINER_BUSY')(error)
      && error.message === 'У тренера достигнут максимум одновременных всадников (3)'
      && error.getResponse().details.maxParallelLessons === 3);
  }
});

test('trainer uses peak occupancy and half-open boundaries instead of total intersections', async () => {
  const base = { trainerId: 'trainer', clientId: 'other', horseId: 'other' };
  const bookings = [
    { ...base, startTime: at('09:00'), endTime: at('10:00') },
    { ...base, startTime: at('10:00'), endTime: at('10:15') },
    { ...base, startTime: at('10:15'), endTime: at('10:30') },
    { ...base, startTime: at('10:30'), endTime: at('11:00') },
  ];
  const f = fixture({ trainer: { maxParallelLessons: 2 }, bookings });
  await rules.validate(f.tx, f.input);
  bookings.push({ ...base, startTime: at('10:14'), endTime: at('10:16') });
  await assert.rejects(rules.validate(f.tx, f.input), failure('TRAINER_BUSY'));
});

test('new group and existing riders consume trainer places even without horses', async () => {
  const f = fixture({ trainer: { maxParallelLessons: 2 } });
  await rules.validate(f.tx, { ...f.input, participants: [{ clientId: 'client' }], existingRiders: 1 });
  await assert.rejects(rules.validate(f.tx, { ...f.input, participants: [{ clientId: 'client' }], existingRiders: 2 }), failure('TRAINER_BUSY'));
});

test('rescheduling excludes own records and queries only active reservations without copied bookings', async () => {
  const f = fixture();
  f.tx.booking.findMany = async ({ where }) => {
    assert.equal(where.lessonId, null);
    assert.deepEqual(where.id, { not: 'own-booking' });
    assert.deepEqual(where.status.in, ['scheduled', 'completed']);
    return [];
  };
  f.tx.lesson.findMany = async ({ where }) => {
    assert.equal(where.deletedAt, null);
    assert.deepEqual(where.id, { not: 'own-lesson' });
    assert.deepEqual(where.status.in, ['SCHEDULED', 'COMPLETED']);
    return [];
  };
  await rules.validate(f.tx, { ...f.input, excludeBookingId: 'own-booking', excludeLessonId: 'own-lesson' });
});

test('trainer DTO validates integral capacity from one to one hundred', async () => {
  const { plainToInstance } = require('class-transformer');
  const { validate } = require('class-validator');
  const { UpdateTrainerDto } = require('../dist/trainers/dto/update-trainer.dto');
  for (const maxParallelLessons of [1, 4, 100]) assert.equal((await validate(plainToInstance(UpdateTrainerDto, { maxParallelLessons }))).length, 0);
  for (const maxParallelLessons of [0, -1, 1.5, 101, '4', null]) assert.ok((await validate(plainToInstance(UpdateTrainerDto, { maxParallelLessons }))).length > 0);
});

test('horse and client overlaps remain hard conflicts across direct and legacy records', async () => {
  for (const legacy of [false, true]) {
    for (const resource of ['horse', 'client']) {
      const row = { trainerId: 'other-trainer', arenaId: 'other-arena', startTime: at('10:00'), endTime: at('10:30'),
        horseId: resource === 'horse' ? 'horse' : 'other-horse', clientId: resource === 'client' ? 'client' : 'other-client' };
      const f = fixture(legacy ? { lessons: [{ ...row, bookings: [{ horseId: row.horseId, clientId: row.clientId }] }] } : { bookings: [row] });
      await assert.rejects(rules.validate(f.tx, f.input), failure(resource === 'horse' ? 'HORSE_BUSY' : 'CLIENT_BUSY'));
    }
  }
});

test('arena uses simultaneous peak occupancy, not the total number of intersecting records', async () => {
  const base = { ...fixture().booking, horseId: 'other', arenaId: 'arena' };
  const bookings = [{ ...base, startTime: at('10:00'), endTime: at('10:15') }, { ...base, startTime: at('10:15'), endTime: at('10:30') }];
  const f = fixture({ bookings }); await rules.validate(f.tx, f.input);
  const full = fixture({ bookings: [...bookings, { ...base, startTime: at('10:00'), endTime: at('10:30') }] });
  await assert.rejects(rules.validate(full.tx, full.input), failure('ARENA_FULL'));
});
test('club day clips cross-midnight workload, including the following day', async () => {
  const f = fixture({ horse: { maxDailyWorkloadMinutes: 60 }, bookings: [{ ...fixture().booking, startTime: new Date('2026-10-09T20:00Z'), endTime: new Date('2026-10-09T20:40Z') }] });
  f.input.start = new Date('2026-10-09T20:50Z'); f.input.end = new Date('2026-10-09T21:30Z');
  f.tx.horse.findMany = async () => [{ id: 'horse', status: 'active', maxRiderWeight: 85, maxDailyWorkloadMinutes: 60, requiredRestMinutes: 0 }];
  await rules.validate(f.tx, f.input); // 50 minutes before local midnight, 30 after.
  f.input.end = new Date('2026-10-09T22:10Z');
  await assert.rejects(rules.validate(f.tx, f.input), failure('HORSE_OVERLOADED'));
});
test('legacy lessons use current lesson times and group riders without counting copied bookings twice', async () => {
  const f = fixture({ lessons: [{ trainerId: 'other', arenaId: 'arena', startTime: at('10:00'), endTime: at('11:00'), bookings: [{ horseId: 'a' }, { horseId: 'b' }] }] });
  await assert.rejects(rules.validate(f.tx, f.input), failure('ARENA_FULL'));
});
test('serialization retry revalidates and returns a typed contention error after five attempts', async () => {
  let count = 0;
  const service = new BookingsService({ $transaction: async () => { count++; throw { code: 'P2034' }; } }, rules);
  await assert.rejects(service.createBooking({ ...fixture().booking, clientId: 'client', trainerId: 'trainer', arenaId: 'arena', startTime: at('10:00').toISOString(), endTime: at('10:30').toISOString(), serviceType: 'dressage', costAmount: 0 }), failure('BOOKING_CONTENTION'));
  assert.equal(count, 5);
});
test('invalid intervals and costs never start a transaction', async () => {
  const service = new BookingsService({ $transaction: () => { throw new Error('must not transact'); } }, rules);
  for (const patch of [{ endTime: at('09:00').toISOString() }, { costAmount: -1 }, { costAmount: 0.001 }, { startTime: '2026-10-09T10:00:00' }]) {
    await assert.rejects(service.createBooking({ clientId: 'client', trainerId: 'trainer', horseId: 'horse', arenaId: 'arena', startTime: at('10:00').toISOString(), endTime: at('10:30').toISOString(), serviceType: 'dressage', costAmount: 0, ...patch }), error => error.getStatus() === 400);
  }
});

test('partial reschedule merges current resources and preserves pricing inside the validated transaction', async () => {
  const { tx, input } = fixture();
  const current = { id: 'b', lessonId: null, status: 'scheduled', clientId: 'client', horseId: 'horse', trainerId: 'trainer', arenaId: 'arena', membershipId: null, startTime: at('08:00'), endTime: at('08:30'), serviceType: 'dressage', costAmount: new Prisma.Decimal('1234.56') };
  tx.booking.findUnique = async () => current;
  tx.booking.count = async () => 0;
  let saved, validated;
  tx.booking.update = async ({ data }) => { saved = data; return { ...current, ...data, updatedAt: new Date(), client: { id: current.clientId } }; };
  const service = new BookingsService({ $transaction: async (work, options) => {
    assert.equal(options.isolationLevel, 'Serializable'); return work(tx);
  } }, { validate: async (client, values) => { assert.equal(client, tx); validated = values; } });
  await service.updateBooking('b', { startTime: input.start.toISOString(), endTime: input.end.toISOString(), trainerId: 'new-trainer', arenaId: 'new-arena' });
  assert.equal(validated.excludeBookingId, 'b');
  assert.equal(validated.trainerId, 'new-trainer'); assert.equal(validated.arenaId, 'new-arena');
  assert.deepEqual(validated.participants, input.participants);
  assert.equal(saved.clientId, 'client'); assert.equal(saved.horseId, 'horse');
  assert.equal(String(saved.costAmount), '1234.56'); assert.equal(saved.serviceType, 'dressage');
  saved = undefined;
  service.rules = { validate: async () => { throw new Error('conflict'); } };
  await assert.rejects(service.updateBooking('b', { trainerId: 'busy-trainer' }), /conflict/);
  assert.equal(saved, undefined);
});

test('partial booking DTO accepts resource/time patches and rejects invalid UUIDs, null times and unknown fields', async () => {
  const { plainToInstance } = require('class-transformer');
  const { validate } = require('class-validator');
  const { UpdateBookingDto } = require('../dist/bookings/dto/update-booking.dto');
  const check = body => validate(plainToInstance(UpdateBookingDto, body), { whitelist: true, forbidNonWhitelisted: true });
  assert.equal((await check({ startTime: at('10:00').toISOString(), trainerId: '11111111-1111-4111-8111-111111111111' })).length, 0);
  assert.equal((await check({ clientId: '', trainerId: '', horseId: '', arenaId: '', membershipId: '', serviceType: '' })).length, 0);
  for (const body of [{ trainerId: 'bad' }, { startTime: null }, { allowOverlap: true }]) assert.ok((await check(body)).length > 0);
});

test('horse replacement validates future scheduled booking and only writes horse and reason', async () => {
  const f = fixture({ client: { weightKg: 75 } });
  const startTime = new Date('2030-10-09T10:00:00Z'), endTime = new Date('2030-10-09T10:30:00Z');
  let saved;
  const current = { id: 'b', lesson: null, lessonId: null, status: 'scheduled', clientId: 'client', horseId: 'old', trainerId: 'trainer', arenaId: 'arena', startTime, endTime };
  f.tx.booking.findUnique = async () => current;
  f.tx.booking.update = async args => { saved = args; return { ...current, ...args.data }; };
  const service = new BookingsService({ $transaction: async (work, options) => {
    assert.equal(options.isolationLevel, 'Serializable'); return work(f.tx);
  } }, rules);
  await service.replaceHorse('b', 'horse', ' Хромота ', actor);
  assert.deepEqual(saved, { where: { id: 'b' }, data: { horseId: 'horse', horseChangeReason: 'Хромота' } });
  saved = null; current.status = 'completed';
  await assert.rejects(service.replaceHorse('b', 'horse', undefined, actor), failure('BOOKING_NOT_UPCOMING'));
  assert.equal(saved, null);
  current.status = 'scheduled'; current.startTime = new Date(0);
  await assert.rejects(service.replaceHorse('b', 'horse', undefined, actor), failure('BOOKING_NOT_UPCOMING'));
});

test('horse replacement rejects unavailable horse and unknown rider weight without writes', async () => {
  for (const [config, code] of [[{ horse: { status: 'sick' }, client: { weightKg: 75 } }, 'HORSE_NOT_ACTIVE'], [{}, 'RIDER_WEIGHT_REQUIRED']]) {
    const f = fixture(config);
    f.tx.booking.findUnique = async () => ({ id: 'b', lesson: null, status: 'scheduled', clientId: 'client', trainerId: 'trainer', arenaId: 'arena', startTime: new Date('2030-10-09T10:00Z'), endTime: new Date('2030-10-09T10:30Z') });
    f.tx.booking.update = async () => assert.fail('invalid replacement was saved');
    await assert.rejects(new BookingsService({ $transaction: async work => work(f.tx) }, rules).replaceHorse('b', 'horse', undefined, actor), failure(code));
  }
});

test('all-lesson TRAINER replacement retains real resource and health validation in colleague lessons', async () => {
  const startTime = new Date('2030-10-09T10:00Z'), endTime = new Date('2030-10-09T10:30Z');
  const reservation = { horseId: 'horse', trainerId: 'another', arenaId: 'another', clientId: 'another', startTime, endTime };
  const cases = [
    [{}, null],
    [{ bookings: [reservation] }, 'HORSE_BUSY'],
    [{ horse: { maxDailyWorkloadMinutes: 20 } }, 'HORSE_OVERLOADED'],
    [{ horse: { healthStatus: 'TREATMENT' } }, 'health'],
    [{ horse: { healthStatus: 'QUARANTINE' } }, 'health'],
  ];
  for (const [config, code] of cases) {
    const f = fixture({ ...config, client: { weightKg: 75 } });
    const history = [], writes = [];
    f.tx.user = { findUnique: async () => ({ trainerId: 'colleague' }) };
    f.tx.roleAccess = { findUnique: async () => ({ horseReplaceAny: true, horseReplaceOwn: true }) };
    f.tx.booking.findUnique = async () => ({ id: 'b', lesson: null, status: 'scheduled', clientId: 'client', horseId: 'old', trainerId: 'trainer', arenaId: 'arena', startTime, endTime });
    f.tx.booking.update = async ({ data }) => { writes.push(data); return data; };
    f.tx.bookingHorseChange.create = async ({ data }) => { history.push(data); return data; };
    const service = new BookingsService({ $transaction: async work => work(f.tx) }, rules);
    const replacement = () => service.replaceHorse('b', 'horse', undefined, { id: 'trainer-account', role: 'TRAINER', trainerId: 'colleague' });
    if (code) {
      await assert.rejects(replacement(), code === 'health' ? e => e.getStatus() === 400 : failure(code));
      assert.deepEqual(writes, []); assert.deepEqual(history, []);
    } else {
      await replacement(); assert.equal(writes.length, 1); assert.equal(history[0].actorUserId, 'trainer-account');
    }
  }
});

test('legacy replacement excludes its lesson and validates the changed participant without duplicate horse assignments', async () => {
  let input, data;
  const lesson = { id: 'l', status: 'SCHEDULED', trainerId: 'trainer', arenaId: 'arena', startTime: new Date('2030-10-09T10:00Z'), endTime: new Date('2030-10-09T10:30Z'),
    bookings: [{ id: 'b', clientId: 'c1', horseId: 'old' }, { id: 'b2', clientId: 'c2', horseId: 'h2' }] };
  const tx = { ...silentNotificationSettings, bookingHorseChange: { create: async () => ({}) }, booking: { findUnique: async () => ({ id: 'b', clientId: 'c1', horseId: 'old', lesson }), update: async args => { data = args.data; } } };
  const service = new BookingsService({ $transaction: async work => work(tx) }, { validate: async (_tx, value) => { input = value; } });
  await service.replaceHorse('b', 'new', undefined, actor);
  assert.equal(input.excludeLessonId, 'l');
  assert.equal(input.excludeBookingId, 'b');
  assert.deepEqual(input.participants, [{ clientId: 'c1', horseId: 'new' }]);
  assert.equal(input.existingRiders, 1);
  assert.deepEqual(data, { horseId: 'new', horseChangeReason: null });
  await assert.rejects(service.replaceHorse('b', 'h2', undefined, actor), failure('HORSE_REST_VIOLATION'));
});
