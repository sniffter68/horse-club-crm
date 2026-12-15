import { queueClubStaff, queueClubTrainer, readNotificationSettings } from '../settings/club-notifications';
import { assertSalaryFunds } from '../payments/cashbox-balances';
import { isAccrualPeriodClosed } from '../payments/payroll-period';
import { CLUB_TRAINER_PERCENT, lessonPay, type TrainerPay } from './trainer-pay';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role, type TrainerPayout } from '@prisma/client';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { PrismaService } from '../prisma/prisma.service';
import { isSerializationFailure } from '../common/serialization-failure';
import { GenerateTrainerStatementDto, ManualTrainerAdvanceDto, ReconcileTrainerStatementsDto, TrainerStatementQueryDto } from './trainer-payout.dto';
import { payrollRange } from './staff.service';

const zone = 'Europe/Moscow';
const include = { trainer: { select: { id: true, name: true, fullName: true, commissionPercent: true } }, staff: { select: { fullName: true, userId: true } } } satisfies Prisma.TrainerPayoutInclude;
const statementResult = <T extends { status: TrainerPayout['status'] }>(row: T) => ({ ...row, isPaid: row.status === 'PAID' });
const eligibleExpense = {
  operationType: 'EXPENSE', isEncashment: false, refundPaymentId: null, archivedAt: null, cancelledAt: null,
  trainerPayouts: { none: {} }, payroll: { is: null },
} satisfies Prisma.ExpenseWhereInput;
const completedLessons = ({ start, end }: ReturnType<typeof payrollRange>) =>
  ({ deletedAt: null, status: 'COMPLETED', startTime: { gte: start, lt: end } } satisfies Prisma.LessonWhereInput);

async function isPayrollMonthClosed(db: Pick<Prisma.TransactionClient, '$queryRaw'>, end: Date) {
  const rows = await db.$queryRaw<Array<{ closed: boolean }>>`
    SELECT is_payroll_month_closed((${end}::timestamptz AT TIME ZONE 'Europe/Moscow')::date) AS closed`;
  return rows[0]?.closed ?? false;
}

export function statementPeriod(dto: GenerateTrainerStatementDto) {
  const month = DateTime.fromISO(`${dto.month}-01`, { zone });
  if (!month.isValid || month.year < 2000) throw new BadRequestException('Некорректный месяц');
  const from = dto.periodStart ?? month.toISODate()!;
  const to = dto.periodEnd ?? (dto.type === 'ADVANCE' ? month.set({ day: 15 }) : month.endOf('month')).toISODate()!;
  const range = payrollRange(from, to);
  if (!from.startsWith(dto.month) || !to.startsWith(dto.month)) throw new BadRequestException('Период должен входить в выбранный месяц');
  if (dto.type === 'FINAL_SALARY' && (from !== month.toISODate() || to !== month.endOf('month').toISODate())) throw new BadRequestException('Зарплата рассчитывается за полный месяц');
  return range;
}

@Injectable()
export class TrainerPayoutService {
  constructor(private readonly prisma: PrismaService) {}
  private async atomic<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try { return await this.prisma.$transaction(work, { isolationLevel: 'Serializable', timeout: 20000 }); }
      catch (error) {
        if (isSerializationFailure(error) && attempt < 4) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Ведомость уже существует. Обновите список');
        throw error;
      }
    }
  }
  async list(dto: TrainerStatementQueryDto) {
    const { periodEnd } = statementPeriod({ ...dto, type: 'FINAL_SALARY' });
    const [rows, accrualMonthClosed] = await Promise.all([
      this.prisma.trainerPayout.findMany({ where: { month: dto.month }, include, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
      isPayrollMonthClosed(this.prisma, periodEnd),
    ]);
    return rows.map(row => ({ ...statementResult(row), accrualMonthClosed }));
  }
  private paidStatements(tx: Prisma.TransactionClient, trainerId: string, month: string) {
    return tx.trainerPayout.findMany({ where: {
      OR: [{ trainerId }, { trainerId: null, staff: { user: { trainerId } } }],
      month, status: 'PAID',
    } });
  }
  private async compute(tx: Prisma.TransactionClient, trainerId: string, dto: GenerateTrainerStatementDto, commissionPercent: Prisma.Decimal.Value = 30, rate: TrainerPay = {}) {
    const effectivePercent = rate.payScheme === 'CLUB' ? CLUB_TRAINER_PERCENT : commissionPercent;
    const range = statementPeriod(dto);
    const legacy = await tx.payrollCalculation.findFirst({ where: { staff: { user: { trainerId } }, isPaid: true, periodStart: { lte: range.periodEnd }, periodEnd: { gte: range.periodStart } } });
    if (legacy) throw new ConflictException('Период уже оплачен в ведомости персонала');
    const paid = await this.paidStatements(tx, trainerId, dto.month);
    if (paid.some(row => row.type === 'FINAL_SALARY' || (dto.type === 'ADVANCE' && row.periodStart <= range.periodEnd && row.periodEnd >= range.periodStart))) throw new ConflictException('Период уже оплачен');
    const lessons = await tx.lesson.findMany({ where: { trainerId, ...completedLessons(range) },
      select: { id: true, startTime: true, service: { select: { name: true, price: true } } }, orderBy: [{ startTime: 'asc' }, { id: 'asc' }] });
    if (lessons.some(row => !row.service)) throw new ConflictException('У проведённого занятия не указана услуга');
    // Final salary carries forward paid advance lines without repricing them.
    const paidLessons = new Map<string, { nominalPrice: string; trainerPayout: string; commissionPercent: number; payScheme?: string; fixedPay?: string }>();
    for (const statement of paid) {
      if (!Array.isArray(statement.lessonBreakdown)) continue;
      for (const item of statement.lessonBreakdown) {
        if (item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string'
          && typeof item.nominalPrice === 'string' && typeof item.trainerPayout === 'string') {
          paidLessons.set(item.id, { nominalPrice: item.nominalPrice, trainerPayout: item.trainerPayout,
            commissionPercent: Number(item.commissionPercent ?? statement.commissionPercent ?? 30),
            ...(typeof item.payScheme === 'string' ? { payScheme: item.payScheme, fixedPay: String(item.fixedPay ?? 0) } : {}) });
        }
      }
    }
    const lessonBreakdown = lessons.map(row => ({ id: row.id, startTime: row.startTime.toISOString(), serviceName: row.service!.name,
      nominalPrice: row.service!.price.toFixed(2), commissionPercent: Number(effectivePercent), ...(rate.payScheme && rate.payScheme !== 'LEGACY' ? { payScheme: rate.payScheme, fixedPay: String(rate.fixedPay ?? 0) } : {}), trainerPayout: lessonPay(row.service!.price, { ...rate, commissionPercent }).toDecimalPlaces(2).toFixed(2),
      ...paidLessons.get(row.id) }));
    const nominalBase = lessonBreakdown.reduce((sum, row) => sum.plus(row.nominalPrice), new Prisma.Decimal(0));
    const accrued = lessonBreakdown.reduce((sum, row) => sum.plus(row.trainerPayout), new Prisma.Decimal(0));
    const advanceDeducted = dto.type === 'FINAL_SALARY' ? paid.reduce((sum, row) => sum.plus(row.totalAmount), new Prisma.Decimal(0)) : new Prisma.Decimal(0);
    if (accrued.lt(advanceDeducted)) throw new ConflictException('Выплаченные авансы превышают начисления. Требуется сверка');
    return { payScheme: rate.payScheme ?? 'LEGACY', fixedPay: new Prisma.Decimal(rate.fixedPay ?? 0), commissionPercent: new Prisma.Decimal(effectivePercent), lessonsCount: lessons.length, nominalBase, accrued, advanceDeducted, totalAmount: accrued.minus(advanceDeducted), lessonBreakdown };
  }
  generate(dto: GenerateTrainerStatementDto, actor: { id: string; email: string }) {
    const range = statementPeriod(dto);
    return this.atomic(async tx => {
      if (await isAccrualPeriodClosed(tx, range.periodStart, range.periodEnd)) {
        const saved = await tx.trainerPayout.findFirst({
          where: {
            month: dto.month, type: dto.type, periodStart: range.periodStart, periodEnd: range.periodEnd,
            AND: [
              ...(dto.trainerId ? [{ OR: [{ trainerId: dto.trainerId }, { trainerId: null, staff: { user: { trainerId: dto.trainerId } } }] }] : []),
              ...(dto.staffId ? [{ OR: [{ staffId: dto.staffId }, { trainer: { user: { staffProfile: { id: dto.staffId } } } }] }] : []),
            ],
          },
          select: { id: true },
        });
        throw new ConflictException({
          code: 'TRAINER_STATEMENT_PERIOD_CLOSED',
          message: saved
            ? 'Финансовый период закрыт. Ведомости за выбранные даты уже сохранены и доступны в списке.'
            : 'Финансовый период закрыт. За выбранные даты ведомость этого типа не была сохранена до закрытия.',
        });
      }
      const trainers = await tx.trainer.findMany({ where: { id: dto.trainerId, isActive: true,
        ...(dto.staffId ? { user: { staffProfile: { id: dto.staffId } } } : {}),
        lessons: { some: completedLessons(range) } }, orderBy: { id: 'asc' } });
      const rows = [];
      for (const trainer of trainers) {
        const unresolved = await tx.trainerPayout.findFirst({ where: { trainerId: null, staff: { user: { trainerId: trainer.id } } } });
        if (unresolved) throw new ConflictException('Исторические ведомости требуют сверки привязки тренера');
        const key = { trainerId: trainer.id, type: dto.type, periodStart: range.periodStart, periodEnd: range.periodEnd };
        const previous = await tx.trainerPayout.findUnique({ where: { trainerId_type_periodStart_periodEnd: key } });
        if (previous && previous.status !== 'DRAFT') { rows.push(previous); continue; }
        const amounts = await this.compute(tx, trainer.id, dto, trainer.commissionPercent, trainer);
        rows.push(await tx.trainerPayout.upsert({ where: { trainerId_type_periodStart_periodEnd: key }, create: { ...key, month: dto.month, ...amounts, createdById: actor.id }, update: { ...amounts, status: 'DRAFT' }, include }));
      }
      await this.audit(tx, 'TRAINER_STATEMENTS_GENERATED', actor, { month: dto.month, type: dto.type });
      return rows.map(statementResult);
    });
  }
  manualAdvance(dto: ManualTrainerAdvanceDto, actor: { id: string; email: string }) {
    const monthStart = DateTime.fromISO(`${dto.month}-01`, { zone });
    if (!monthStart.isValid || monthStart.year < 2000) throw new BadRequestException('Некорректный месяц');
    const periodStart = monthStart.set({ day: 16 }).toJSDate();
    const periodEnd = monthStart.endOf('month').toJSDate();
    const amount = new Prisma.Decimal(dto.amount).toDecimalPlaces(2);
    return this.atomic(async tx => {
      if (await isAccrualPeriodClosed(tx, periodStart, periodEnd)) throw new ConflictException('Период начисления закрыт');
      const trainer = await tx.trainer.findFirst({ where: { id: dto.trainerId, isActive: true } });
      if (!trainer) throw new NotFoundException('Активный тренер не найден');
      const key = { trainerId: trainer.id, type: 'ADVANCE' as const, periodStart, periodEnd };
      if (await tx.trainerPayout.findUnique({ where: { trainerId_type_periodStart_periodEnd: key } }))
        throw new ConflictException('Аванс за этот период уже сформирован');
      const row = await tx.trainerPayout.create({ data: { ...key, month: dto.month, payScheme: trainer.payScheme,
        fixedPay: trainer.fixedPay, commissionPercent: trainer.commissionPercent, nominalBase: 0, accrued: amount,
        advanceDeducted: 0, totalAmount: amount, lessonsCount: 0,
        lessonBreakdown: [{ kind: 'MANUAL_ADVANCE', amount: amount.toFixed(2), id: 'MANUAL_ADVANCE', startTime: '', serviceName: 'Ручной аванс', nominalPrice: '0.00', trainerPayout: amount.toFixed(2) }], createdById: actor.id }, include });
      await this.audit(tx, 'TRAINER_MANUAL_ADVANCE_CREATED', actor, { statementId: row.id, trainerId: trainer.id, month: dto.month, amount: amount.toFixed(2) });
      return statementResult(row);
    });
  }
  transition(id: string, pay: boolean, actor: { id: string; email: string; role: Role }) {
    if (pay) this.requireOwner(actor);
    return this.atomic(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(6842026)::text`;
      const row = await tx.trainerPayout.findUnique({ where: { id }, include });
      if (!row) throw new NotFoundException('Ведомость не найдена');
      if (row.status === 'PAID' || (!pay && row.status === 'APPROVED')) return statementResult(row);
      if (pay && row.status !== 'APPROVED') throw new ConflictException('Сначала утвердите ведомость');
      const monthClosed = await isPayrollMonthClosed(tx, row.periodEnd);
      const frozen = monthClosed || pay && await isAccrualPeriodClosed(tx, row.periodStart, row.periodEnd);
      await this.assertAccruals(tx, row, frozen);
      if (!pay && monthClosed) await this.assertFrozenDraftLessons(tx, row);
      const paidAt = new Date();
      if (pay && row.totalAmount.gt(0)) await assertSalaryFunds(tx, 'CASH', row.totalAmount, paidAt);
      const isPriorPeriodExpense = monthClosed && row.month < DateTime.fromJSDate(paidAt, { zone }).toFormat('yyyy-MM');
      const expense = pay && row.totalAmount.gt(0) ? await tx.expense.create({ data: { amount: row.totalAmount, category: 'SALARY', paymentMethod: 'CASH', date: paidAt, createdById: actor.id,
        isPriorPeriodExpense,
        description: `${row.type === 'ADVANCE' ? 'Аванс' : 'Зарплата'}: ${row.trainer?.name || row.trainer?.fullName || row.staff?.fullName}, ${row.month}` } }) : null;
      const result = await tx.trainerPayout.update({ where: { id }, data: { status: pay ? 'PAID' : 'APPROVED', ...(pay ? { paidAt, expenseId: expense?.id } : {}) }, include });
      await this.audit(tx, pay ? 'TRAINER_STATEMENT_PAID' : 'TRAINER_STATEMENT_APPROVED', actor, { statementId: id, amount: row.totalAmount.toFixed(2), cashbox: 'MAIN', expenseId: expense?.id ?? null });
      const event = pay ? 'staffPayrollPaid' : 'staffPayrollAccrued';
      const name = row.type === 'ADVANCE' ? 'аванс' : 'зарплата';
      const message = pay ? `Выплата за ${row.month} проведена (${name}).` : `Утверждена ведомость за ${row.month} (${name}).`;
      if (row.trainerId) await queueClubTrainer(tx, await readNotificationSettings(tx), event, `statement:${id}`, row.trainerId, message);
      else await queueClubStaff(tx, event, `statement:${id}`, row.staff?.userId, message);
      return statementResult(result);
    });
  }
  private requireOwner(actor: { role: Role }) {
    if (actor.role !== Role.OWNER && actor.role !== Role.ADMIN) throw new ForbiddenException('Выплата зарплаты доступна владельцу или администратору');
  }

  private requireReconciliationOwner(actor: { role: Role }) {
    if (actor.role !== Role.OWNER) throw new ForbiddenException('Сверка выплаты доступна только владельцу');
  }

  eligibleExpenses(dto: TrainerStatementQueryDto, actor: { role: Role }) {
    this.requireReconciliationOwner(actor);
    const start = DateTime.fromISO(dto.month + '-01', { zone });
    return this.prisma.expense.findMany({ where: { ...eligibleExpense, date: { gte: start.toJSDate(), lt: start.plus({ months: 1 }).toJSDate(), lte: new Date() } },
      select: { id: true, description: true, amount: true, date: true, paymentMethod: true }, orderBy: [{ date: 'desc' }, { id: 'asc' }] });
  }

  reconcile(dto: ReconcileTrainerStatementsDto, actor: { id: string; email: string; role: Role }) {
    this.requireReconciliationOwner(actor);
    const expenseId = dto.expenseId ?? null;
    return this.atomic(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(6842026)::text`;
      if (expenseId) await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${expenseId}::uuid FOR UPDATE`;
      const rows = await tx.trainerPayout.findMany({ where: { id: { in: dto.statementIds } }, include, orderBy: { id: 'asc' } });
      if (rows.length !== dto.statementIds.length) throw new NotFoundException('Ведомость не найдена');
      if (rows.every(row => row.status === 'PAID' && row.isReconciled && row.expenseId === expenseId)) return rows.map(statementResult);
      if (rows.some(row => row.status === 'PAID')) throw new ConflictException('Одна из ведомостей уже выплачена');
      if (new Set(rows.map(row => row.month + ':' + row.type)).size !== 1)
        throw new ConflictException('Выберите ведомости одного месяца и типа');
      const amount = rows.reduce((total, row) => total.plus(row.totalAmount), new Prisma.Decimal(0));
      const now = new Date();
      const expense = expenseId ? await tx.expense.findFirst({ where: { ...eligibleExpense, id: expenseId, date: { lte: now } } }) : null;
      if (expenseId && (!expense || !expense.amount.eq(amount)))
        throw new ConflictException('Выберите свободный расход на общую сумму ведомостей');
      const paidAt = expense?.date ?? now;
      const results = [];
      for (const row of rows) {
        const frozen = await isAccrualPeriodClosed(tx, row.periodStart, row.periodEnd);
        await this.assertAccruals(tx, row, frozen);
        results.push(await tx.trainerPayout.update({ where: { id: row.id },
          data: { status: 'PAID', isReconciled: true, paidAt, expenseId }, include }));
      }
      await this.audit(tx, 'TRAINER_STATEMENTS_RECONCILED', actor, { statementIds: rows.map(row => row.id), amount: amount.toFixed(2), expenseId, paidAt: paidAt.toISOString() });
      return results.map(statementResult);
    });
  }

  private async assertFrozenDraftLessons(tx: Prisma.TransactionClient, row: TrainerPayout) {
    if (row.type === 'ADVANCE' && Array.isArray(row.lessonBreakdown) && row.lessonBreakdown.some(item =>
      item && typeof item === 'object' && !Array.isArray(item) && item.kind === 'MANUAL_ADVANCE')) return;
    const range = payrollRange(row.periodStart.toISOString().slice(0, 10), row.periodEnd.toISOString().slice(0, 10));
    const lessons = await tx.lesson.findMany({ where: { trainerId: row.trainerId!, ...completedLessons(range) }, select: { id: true } });
    const savedIds = Array.isArray(row.lessonBreakdown) ? row.lessonBreakdown.flatMap(item =>
      item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string' ? [item.id] : []) : [];
    if (!isDeepStrictEqual(lessons.map(lesson => lesson.id).sort(), savedIds.sort())) {
      throw new ConflictException('Состав занятий изменился после формирования ведомости. Требуется сверка начислений');
    }
  }

  private async assertAccruals(tx: Prisma.TransactionClient, row: TrainerPayout, frozen: boolean) {
    if (!row.trainerId) throw new ConflictException('Историческая ведомость требует привязки тренера');
    if (row.type === 'ADVANCE' && Array.isArray(row.lessonBreakdown) && row.lessonBreakdown.some(item =>
      item && typeof item === 'object' && !Array.isArray(item) && item.kind === 'MANUAL_ADVANCE')) return;
    if (frozen) {
      if (row.type === 'FINAL_SALARY') {
        const paid = await this.paidStatements(tx, row.trainerId, row.month);
        const advance = paid.filter(statement => statement.type === 'ADVANCE').reduce((sum, statement) => sum.plus(statement.totalAmount), new Prisma.Decimal(0));
        if (!row.advanceDeducted.equals(advance)) throw new ConflictException('Сумма выплаченных авансов изменилась. Требуется сверка начислений');
      }
      return;
    }
    const rate: TrainerPay = { payScheme: row.payScheme, fixedPay: row.fixedPay };
    const amounts = await this.compute(tx, row.trainerId, { month: row.month, type: row.type, periodStart: row.periodStart.toISOString().slice(0, 10), periodEnd: row.periodEnd.toISOString().slice(0, 10) }, row.commissionPercent ?? 30, rate);
    if (!row.totalAmount.equals(amounts.totalAmount) || !row.accrued.equals(amounts.accrued) || !row.advanceDeducted.equals(amounts.advanceDeducted) || !isDeepStrictEqual(Array.isArray(row.lessonBreakdown) ? row.lessonBreakdown.map(item => item && typeof item === 'object' && !Array.isArray(item) ? { commissionPercent: Number(row.commissionPercent ?? 30), ...item } : item) : row.lessonBreakdown, amounts.lessonBreakdown)) throw new ConflictException('Начисления изменились. Сформируйте ведомость заново');
  }

  private audit(tx: Prisma.TransactionClient, action: string, actor: { id: string; email: string }, details: Prisma.InputJsonObject) {
    return tx.cashAuditLog.create({ data: { requestId: randomUUID(), action, actorId: actor.id, actorName: actor.email, details } });
  }
}
