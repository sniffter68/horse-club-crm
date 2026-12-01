require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException, ConflictException, ForbiddenException, NotFoundException, HttpException, InternalServerErrorException, Logger } = require('@nestjs/common');
const { Prisma } = require('@prisma/client');
const { Settings } = require('luxon');
const { AllExceptionsFilter } = require('../dist/common/all-exceptions.filter');
const { PeriodClosingService } = require('../dist/payments/period-closing.service');
const { MonthlyClosingService } = require('../dist/payments/monthly-closing.service');
const { CashDeskService } = require('../dist/payments/cash-desk.service');

function render(error) {
  let status, body;
  const response = { status(value) { status = value; return this; }, json(value) { body = value; } };
  new AllExceptionsFilter().catch(error, { switchToHttp: () => ({ getResponse: () => response }) });
  assert.equal(body.statusCode, status);
  assert.equal(typeof body.error, 'string');
  return body;
}
test('HTTP business errors preserve Russian messages, validation arrays, codes and details', () => {
  for (const [Exception, message, status] of [
    [BadRequestException, 'Недостаточно наличных в кассе', 400],
    [ForbiddenException, 'Недостаточно прав для выплаты', 403],
    [NotFoundException, 'Абонемент не найден', 404],
    [ConflictException, 'Месяц уже закрыт. Остатки уже перенесены', 409],
  ]) {
    assert.equal(render(new Exception(message)).message, message);
    assert.equal(render(new Exception(message)).statusCode, status);
  }
  assert.deepEqual(render(new BadRequestException(['Укажите клиента', 'Укажите сумму'])).message, ['Укажите клиента', 'Укажите сумму']);
  assert.equal(render(new ForbiddenException()).message, 'Недостаточно прав для выполнения действия');
  assert.equal(render(new ForbiddenException('Forbidden resource')).message, 'Недостаточно прав для выполнения действия');
  assert.equal(render(new NotFoundException('Cannot GET /api/missing')).message, 'Запись не найдена');
  assert.equal(render(new HttpException('Payload Too Large', 413)).error, 'Payload Too Large');
  assert.equal(render(new HttpException('Too Many Requests', 429)).message, 'Слишком много запросов. Попробуйте позже');
  assert.deepEqual(render(new ConflictException({ message: 'Лошадь занята', code: 'HORSE_BUSY', details: { id: 'horse' } })),
    { statusCode: 409, message: 'Лошадь занята', error: 'Conflict', code: 'HORSE_BUSY', details: { id: 'horse' } });
});
test('unexpected and explicit 500 errors are safe and log their complete stack', t => {
  const log = t.mock.method(Logger.prototype, 'error', () => {});
  for (const error of [new Error('SQL secret row data'), new InternalServerErrorException('private upstream token')]) {
    assert.deepEqual(render(error), { statusCode: 500, message: 'Внутренняя ошибка сервера. Попробуйте позже', error: 'Internal Server Error' });
    assert.equal(log.mock.calls.at(-1).arguments[0], error.message);
    assert.equal(log.mock.calls.at(-1).arguments[1], error.stack);
  }
});
test('Prisma conflicts, missing records, triggers in metadata and exhausted retries have explicit safe responses', () => {
  for (const [code, status] of [['P2002', 409], ['P2003', 409], ['P2025', 404], ['P2034', 409]]) {
    const body = render(new Prisma.PrismaClientKnownRequestError('SQL private row', { code, clientVersion: 'test' }));
    assert.equal(body.statusCode, status); assert.equal(body.code, code); assert.ok(!body.message.includes('SQL'));
  }
  const trigger = new Prisma.PrismaClientKnownRequestError('Raw query failed', { code: 'P2010', clientVersion: 'test', meta: { message: 'Финансовый месяц закрыт. Изменение проводок запрещено; SQL secret' } });
  assert.equal(render(trigger).message, 'Финансовый месяц закрыт. Изменение проводок запрещено');
  assert.equal(render({ code: '40001' }).statusCode, 409);
});
test('period closing refuses unmarked lessons and already closed periods with exact 409 causes', async () => {
  for (const [snapshot, message] of [
    [{ isClosed: true }, 'Период уже закрыт'],
    [{ isClosed: false, pendingLessons: 2 }, 'Отметьте все занятия перед закрытием периода'],
  ]) {
    let writes = 0;
    const service = new PeriodClosingService({ $transaction: work => work({ $queryRaw: async () => [], financialPeriodClosing: { create: () => { writes++; } } }) }, {});
    service.calculate = async () => snapshot;
    await assert.rejects(service.close({ type: 'SHIFT', date: '2020-01-01' }, { id: 'admin', email: 'admin@test' }), error => {
      assert.deepEqual(render(error), { statusCode: 409, message, error: 'Conflict' }); return true;
    });
    assert.equal(writes, 0);
  }
});
test('future periods return 400; absent or already closed cashier shift returns 409 without writing', async () => {
  await assert.rejects(new PeriodClosingService({}, {}).close({ type: 'MONTH', month: '2099-01' }, {}), error => {
    assert.equal(render(error).statusCode, 400);
    assert.equal(error.message, 'Закрыть можно только завершённый день или месяц по Москве'); return true;
  });
  const service = new CashDeskService({ $transaction: work => work({ cashShift: { findFirst: async () => null } }) });
  await assert.rejects(service.closeShift('shift', 'cashier'), error => {
    assert.deepEqual(render(error), { statusCode: 409, message: 'Открытая смена не найдена', error: 'Conflict' }); return true;
  });
});

test('November month eligibility uses Moscow midnight and blocks only open shifts started before the end', async t => {
  const now = Settings.now;
  const end = Date.parse('2026-11-30T21:00:00Z');
  Settings.now = () => end - 1;
  t.after(() => { Settings.now = now; });
  let openedAt = new Date(end);
  let writes = 0;
  const tx = {
    $queryRaw: async () => [],
    financialPeriodClosing: { create: () => { writes++; } },
    monthlyFinancialClosing: { findUnique: async () => null, findFirst: async () => null },
    lesson: { count: async () => 0 },
    cashShift: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, { archivedAt: null, closedAt: null, openedAt: { lt: new Date(end) } });
        return openedAt < where.openedAt.lt ? { id: 'shift' } : null;
      },
      updateMany: () => { writes++; },
    },
  };
  const prisma = { $transaction: work => work(tx) };
  const monthly = new MonthlyClosingService(prisma);
  monthly.calculate = async () => ({});
  const periods = new PeriodClosingService(prisma, monthly);
  periods.calculate = async () => ({ isClosed: false, pendingLessons: 0 });
  const november = { type: 'MONTH', month: '2026-11' };
  assert.equal((await periods.preview(november)).blockingReason, 'Выберите завершённый месяц — октябрь 2026');
  Settings.now = () => end;
  assert.equal((await periods.preview(november)).blockingReason, undefined);
  assert.equal((await periods.preview({ type: 'MONTH', month: '2026-12' })).blockingReason, 'Выберите завершённый месяц — ноябрь 2026');
  openedAt = new Date(end - 1);
  const { blockingReason } = await periods.preview(november);
  assert.match(blockingReason, /Не закрыта кассовая смена/);
  await assert.rejects(periods.close(november, {}), { status: 409, message: blockingReason });
  assert.equal(writes, 0);
});
