import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { RefineQueryDto } from '../common/dto/refine-query.dto';
import { rethrowCatalogMutation } from '../common/prisma-errors';
import { parseRefineQuery, type PaginatedResult } from '../common/refine';
import { PrismaService } from '../prisma/prisma.service';
import { serializable } from '../boarding/boarding.service';
import { clubDate, vetDueStatus } from '../boarding/vet-dates';
import type { CreateHorseHealthLogDto } from './dto/create-horse-health-log.dto';
import type { UpdateHorseHealthLogDto } from './dto/update-horse-health-log.dto';

const withHorse = Prisma.validator<Prisma.HorseHealthLogDefaultArgs>()({
  include: { horse: { select: { id: true, name: true } } },
});
const include = {
  horse: { select: { id: true, name: true, healthStatus: true, quarantineUntil: true } },
  calendarEvent: { select: { followup: { select: { eventDate: true, status: true } } } },
} satisfies Prisma.HorseHealthLogInclude;
type HealthLogWithCalendar = Prisma.HorseHealthLogGetPayload<{ include: typeof include }>;

function logReminder({ calendarEvent, ...log }: HealthLogWithCalendar, now: Date) {
  const followup = calendarEvent?.followup;
  return { ...log, dueStatus: followup?.status === 'completed' ? 'completed'
    : followup ? vetDueStatus(followup.eventDate, now) : log.nextDueAt ? 'superseded' : 'none' };
}
export type HorseHealthLogWithHorse = Prisma.HorseHealthLogGetPayload<typeof withHorse>;

@Injectable()
export class HorseHealthLogsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: RefineQueryDto): Promise<PaginatedResult<ReturnType<typeof logReminder>>> {
    const options = parseRefineQuery(
      query,
      ['id', 'type', 'occurredAt', 'nextDueAt', 'createdAt', 'updatedAt'],
      'occurredAt',
    );
    const where: Prisma.HorseHealthLogWhereInput = options.search
      ? {
          OR: [
            { notes: { contains: options.search, mode: 'insensitive' } },
            { horse: { name: { contains: options.search, mode: 'insensitive' } } },
          ],
        }
      : {};
    const orderBy = { [options.sort]: options.order } as Prisma.HorseHealthLogOrderByWithRelationInput;
    const [total, data] = await this.prisma.$transaction([
      this.prisma.horseHealthLog.count({ where }),
      this.prisma.horseHealthLog.findMany({
        where,
        include,
        orderBy: [orderBy, { id: 'asc' }],
        skip: options.skip,
        take: options.take,
      }),
    ]);
    const now = new Date();
    return { total, data: data.map(log => logReminder(log, now)) };
  }

  async findOne(id: string): Promise<HorseHealthLogWithHorse> {
    const healthLog = await this.prisma.horseHealthLog.findUnique({ where: { id }, include: withHorse.include });
    if (!healthLog) throw new NotFoundException('Запись журнала здоровья не найдена');
    return healthLog;
  }

  async create(dto: CreateHorseHealthLogDto): Promise<HorseHealthLogWithHorse> {
    try {
      const data = this.createData(dto);
      return await serializable(this.prisma, tx => tx.horseHealthLog.create({ data, include: withHorse.include }));
    } catch (error: unknown) {
      return rethrowCatalogMutation(error, 'Запись журнала здоровья');
    }
  }

  async update(id: string, dto: UpdateHorseHealthLogDto): Promise<HorseHealthLogWithHorse> {
    try {
      return await serializable(this.prisma, async tx => {
        const current = await tx.horseHealthLog.findUnique({ where: { id } });
        if (!current) throw new NotFoundException('Запись журнала здоровья не найдена');
        const occurredAt = dto.occurredAt ? clubDate(dto.occurredAt) : current.occurredAt;
        const nextDueAt = dto.nextDueAt === undefined ? current.nextDueAt : dto.nextDueAt ? clubDate(dto.nextDueAt) : null;
        if (dto.occurredAt !== undefined || dto.nextDueAt !== undefined) this.validateDates(occurredAt, nextDueAt);
        return tx.horseHealthLog.update({ where: { id },
          data: { ...dto, occurredAt, nextDueAt, ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}) },
          include: withHorse.include });
      });
    } catch (error: unknown) {
      return rethrowCatalogMutation(error, 'Запись журнала здоровья');
    }
  }

  async remove(id: string): Promise<HorseHealthLogWithHorse> {
    try {
      return await serializable(this.prisma, tx => tx.horseHealthLog.delete({ where: { id }, include: withHorse.include }));
    } catch (error: unknown) {
      return rethrowCatalogMutation(error, 'Запись журнала здоровья');
    }
  }

  private createData(dto: CreateHorseHealthLogDto): Prisma.HorseHealthLogUncheckedCreateInput {
    const occurredAt = clubDate(dto.occurredAt);
    const nextDueAt = dto.nextDueAt ? clubDate(dto.nextDueAt) : null;
    this.validateDates(occurredAt, nextDueAt);
    return {
      ...dto,
      occurredAt,
      nextDueAt,
      notes: dto.notes?.trim() || null,
    };
  }

  private validateDates(occurredAt: Date, nextDueAt: Date | null) {
    if (nextDueAt && nextDueAt <= occurredAt) throw new BadRequestException('Следующая процедура должна быть позже выполненной');
  }
}
