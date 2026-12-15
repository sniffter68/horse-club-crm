import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { HorseAnimalType } from '@prisma/client';
import { DateTime } from 'luxon';
import { BookingValidationError } from './booking-validation.error';

export interface BookingRuleInput {
  /** Availability previews do not reserve resources. Writes always acquire locks. */
  lockResources?: boolean;
  requireRiderWeight?: boolean;
  trainerId: string | null;
  arenaId?: string | null;
  participants: readonly { clientId: string; horseId?: string | null; requiredAnimalType?: HorseAnimalType }[];
  start: Date;
  end: Date;
  excludeLessonId?: string;
  excludeBookingId?: string;
  /** Existing participants when adding riders to one legacy group lesson. */
  existingRiders?: number;
}
interface Reservation {
  trainerId: string | null;
  arenaId: string | null;
  horseIds: string[];
  clientIds: string[];
  riders: number;
  start: Date;
  end: Date;
}
const MINUTE = 60_000;
const overlaps = (a: Date, b: Date, c: Date, d: Date) => a < d && b > c;
const intersection = (a: Date, b: Date, c: Date, d: Date) => Math.max(0, Math.min(+b, +d) - Math.max(+a, +c));

@Injectable()
export class BookingRulesService {
  async validate(tx: Prisma.TransactionClient, input: BookingRuleInput): Promise<void> {
    const { start, end, trainerId, arenaId } = input;
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end) {
      throw new BadRequestException('Время окончания должно быть позже времени начала');
    }
    const zone = process.env.CLUB_TIME_ZONE || 'Europe/Moscow';
    const firstDay = DateTime.fromJSDate(start, { zone }).startOf('day');
    const lastDay = DateTime.fromJSDate(new Date(+end - 1), { zone }).startOf('day');
    if (!firstDay.isValid || !lastDay.isValid) throw new BadRequestException('Некорректный часовой пояс клуба или дата');
    const horseIds = [...new Set(input.participants.flatMap(p => p.horseId ? [p.horseId] : []))].sort();
    const clientIds = [...new Set(input.participants.map(p => p.clientId))].sort();

    // All writers lock in the same table/UUID order. Values are parameterized.
    if (input.lockResources !== false) {
      if (arenaId) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Arena" WHERE "id" = ${arenaId}::uuid FOR UPDATE`);
      for (const id of horseIds) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Horse" WHERE "id" = ${id}::uuid FOR UPDATE`);
      if (trainerId) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Trainer" WHERE "id" = ${trainerId}::uuid FOR UPDATE`);
      for (const id of clientIds) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Client" WHERE "id" = ${id}::uuid FOR UPDATE`);
    }

    const trainer = trainerId ? await tx.trainer.findUnique({ where: { id: trainerId } }) : null;
    if (trainerId && !trainer) throw new BookingValidationError('RESOURCE_NOT_FOUND', 'Тренер не найден');
    if (trainer && !trainer.isActive) throw new BookingValidationError('TRAINER_UNAVAILABLE', 'Тренер недоступен для тренировок');
    const arena = arenaId ? await tx.arena.findUnique({ where: { id: arenaId } }) : null;
    if (arenaId && !arena) throw new BookingValidationError('RESOURCE_NOT_FOUND', 'Манеж не найден');
    if (arena && (!arena.isActive || arena.isUnavailable)) throw new BookingValidationError('ARENA_UNAVAILABLE', 'Манеж недоступен для тренировок');
    const now = new Date();
    const horses = await tx.horse.findMany({ where: { id: { in: horseIds } },
      include: { vetRecords: {
        where: { workPauseUntil: { gt: now } },
        orderBy: { workPauseUntil: 'desc' },
        take: 1, select: { workPauseUntil: true },
      } },
    });
    const clients = await tx.client.findMany({ where: { id: { in: clientIds } } });
    for (const participant of input.participants) {
      const client = clients.find(c => c.id === participant.clientId);
      if (client?.deletedAt) throw new BookingValidationError('RESOURCE_NOT_FOUND', 'Сначала восстановите клиента из архива');
      if (!client) throw new BookingValidationError('RESOURCE_NOT_FOUND', 'Клиент не найден');
      if (!participant.horseId) continue;
      const horse = horses.find(h => h.id === participant.horseId);
      if (!horse || horse.deletedAt) throw new BookingValidationError('RESOURCE_NOT_FOUND', 'Лошадь не найдена');
      if (participant.requiredAnimalType && horse.animalType !== participant.requiredAnimalType) {
        throw new BookingValidationError('HORSE_TYPE_MISMATCH', 'Для этой услуги выберите пони', { horseId: horse.id });
      }
      if (horse.healthStatus === 'QUARANTINE') {
        const deadline = horse.quarantineUntil ? ` до ${DateTime.fromJSDate(horse.quarantineUntil, { zone: 'Europe/Moscow' }).toFormat('dd.MM.yyyy')}` : '';
        throw new BadRequestException(`Лошадь «${horse.name}» на карантине${deadline}: назначение на тренировку запрещено`);
      }
      if (horse.healthStatus && horse.healthStatus !== 'HEALTHY') throw new BadRequestException(`Лошадь «${horse.name}» ${horse.healthStatus === 'TREATMENT' ? 'на лечении' : 'выбыла'}: назначение на тренировку запрещено`);
      const workPauseUntil = horse.vetRecords?.[0]?.workPauseUntil;
      if (workPauseUntil) {
        const deadline = DateTime.fromJSDate(workPauseUntil, { zone: 'Europe/Moscow' }).toFormat('dd.MM.yyyy HH:mm');
        throw new BookingValidationError('HORSE_WORK_PAUSE', `Лошадь «${horse.name}» на ветеринарной паузе до ${deadline} (Москва)`,
          { horseId: horse.id, workPauseUntil });
      }
      if (horse.status !== 'active' || horse.isUnavailable) throw new BookingValidationError(input.requireRiderWeight ? 'HORSE_NOT_ACTIVE' : 'HORSE_UNAVAILABLE', 'Лошадь недоступна для тренировок', { horseId: horse.id });
      if (input.requireRiderWeight && client.weightKg == null) {
        throw new BookingValidationError('RIDER_WEIGHT_REQUIRED', 'Укажите вес всадника в карточке клиента перед заменой лошади');
      }
      if (client.weightKg !== null && Number(client.weightKg) > horse.maxRiderWeight) {
        throw new BookingValidationError('RIDER_WEIGHT_EXCEEDED', 'Вес всадника превышает допустимый лимит для данной лошади', { horseId: horse.id, clientId: client.id, maxRiderWeight: horse.maxRiderWeight });
      }
    }
    const restMs = Math.max(0, ...horses.map(h => h.requiredRestMinutes)) * MINUTE;
    const windowStart = new Date(Math.min(+firstDay.toJSDate(), +start - restMs));
    const windowEnd = new Date(Math.max(+lastDay.plus({ days: 1 }).toJSDate(), +end + restMs));
    const reservations = await this.reservations(tx, input, horseIds, windowStart, windowEnd);
    if (reservations.some(r => r.clientIds.some(id => clientIds.includes(id)) && overlaps(r.start, r.end, start, end))) {
      throw new BookingValidationError('CLIENT_BUSY', 'Клиент уже записан на занятие в это время');
    }
    if (trainer) this.validateTrainerCapacity(input, trainer.maxParallelLessons ?? 4, reservations);
    for (const horse of horses) {
      const work = reservations.filter(r => r.horseIds.includes(horse.id));
      if (work.some(r => overlaps(r.start, r.end, start, end))) {
        throw new BookingValidationError('HORSE_BUSY', `Лошадь ${horse.name} уже занята в это время`, { horseId: horse.id });
      }
      for (let day = firstDay; day <= lastDay; day = day.plus({ days: 1 })) {
        const dayStart = day.toJSDate(), dayEnd = day.plus({ days: 1 }).toJSDate();
        const minutes = (work.reduce((sum, r) => sum + intersection(r.start, r.end, dayStart, dayEnd), 0) + intersection(start, end, dayStart, dayEnd)) / MINUTE;
        const limitMinutes = Math.min(horse.maxDailyMinutes ?? horse.maxDailyWorkloadMinutes, horse.maxDailyWorkloadMinutes);
        if (minutes > limitMinutes) throw new BookingValidationError('HORSE_OVERLOADED', 'Превышен суточный лимит нагрузки лошади', { horseId: horse.id, date: day.toISODate(), workloadMinutes: minutes, limitMinutes });
      }
      const rest = horse.requiredRestMinutes * MINUTE;
      if (work.some(r => overlaps(r.start, r.end, new Date(+start - rest), new Date(+end + rest)))) {
        throw new BookingValidationError('HORSE_REST_VIOLATION', `Лошади требуется отдых не менее ${horse.requiredRestMinutes} минут между тренировками`, { horseId: horse.id, requiredRestMinutes: horse.requiredRestMinutes });
      }
    }
    if (arena) {
      const events: { at: number; delta: number }[] = [];
      for (const r of reservations.filter(r => r.arenaId === arena.id && overlaps(r.start, r.end, start, end))) {
        events.push({ at: Math.max(+start, +r.start), delta: r.riders }, { at: Math.min(+end, +r.end), delta: -r.riders });
      }
      // End events precede start events: adjacent lessons never overlap.
      events.sort((a, b) => a.at - b.at || a.delta - b.delta);
      let count = input.participants.length + (input.existingRiders ?? 0);
      if (count > arena.maxRidersCapacity) throw new BookingValidationError('ARENA_FULL', 'Манеж переполнен, лимит всадников исчерпан');
      for (const event of events) {
        count += event.delta;
        if (count > arena.maxRidersCapacity) throw new BookingValidationError('ARENA_FULL', 'Манеж переполнен, лимит всадников исчерпан', { arenaId: arena.id, maxRidersCapacity: arena.maxRidersCapacity });
      }
    }
  }

  private validateTrainerCapacity(input: BookingRuleInput, maxParallelLessons: number, reservations: Reservation[]) {
    const { trainerId, start, end } = input;
    const trainerEvents = reservations.filter(r => r.trainerId === trainerId && overlaps(r.start, r.end, start, end)).flatMap(r => [
      { at: Math.max(+start, +r.start), delta: Math.max(1, r.riders) },
      { at: Math.min(+end, +r.end), delta: -Math.max(1, r.riders) },
    ]).sort((a, b) => a.at - b.at || a.delta - b.delta);
    let trainerRiders = Math.max(1, input.participants.length + (input.existingRiders ?? 0));
    const assertTrainerCapacity = () => {
      if (trainerRiders > maxParallelLessons) throw new BookingValidationError('TRAINER_BUSY', `У тренера достигнут максимум одновременных всадников (${maxParallelLessons})`, { trainerId, maxParallelLessons });
    };
    assertTrainerCapacity();
    for (const event of trainerEvents) {
      trainerRiders += event.delta;
      assertTrainerCapacity();
    }
  }

  private async reservations(tx: Prisma.TransactionClient, input: BookingRuleInput, horseIds: string[], start: Date, end: Date): Promise<Reservation[]> {
    const clientIds = input.participants.map(p => p.clientId);
    const direct = await tx.booking.findMany({ where: {
      lessonId: null, status: { in: ['scheduled', 'completed'] }, startTime: { lt: end }, endTime: { gt: start },
      ...(input.excludeBookingId ? { id: { not: input.excludeBookingId } } : {}),
      OR: [{ clientId: { in: clientIds } }, ...(input.trainerId ? [{ trainerId: input.trainerId }] : []), ...(input.arenaId ? [{ arenaId: input.arenaId }] : []), { horseId: { in: horseIds } }],
    } });
    const lessons = await tx.lesson.findMany({ where: {
      deletedAt: null, status: { in: ['SCHEDULED', 'COMPLETED'] }, startTime: { lt: end }, endTime: { gt: start },
      ...(input.excludeLessonId ? { id: { not: input.excludeLessonId } } : {}),
      OR: [{ bookings: { some: { clientId: { in: clientIds } } } }, ...(input.trainerId ? [{ trainerId: input.trainerId }] : []), ...(input.arenaId ? [{ arenaId: input.arenaId }] : []), { bookings: { some: { horseId: { in: horseIds } } } }],
    }, include: { bookings: { where: { status: { in: ['scheduled', 'completed', 'no_show'] } }, select: { horseId: true, clientId: true } } } });
    return [
      ...direct.map(b => ({ trainerId: b.trainerId, arenaId: b.arenaId, clientIds: [b.clientId], horseIds: b.horseId ? [b.horseId] : [], riders: 1, start: b.startTime, end: b.endTime })),
      ...lessons.map(l => ({ trainerId: l.trainerId, arenaId: l.arenaId, clientIds: l.bookings.map(b => b.clientId), horseIds: [...new Set(l.bookings.flatMap(b => b.horseId ? [b.horseId] : []))], riders: l.bookings.length, start: l.startTime, end: l.endTime })),
    ];
  }
}
