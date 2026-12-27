import type { Prisma } from '@prisma/client';

const prefix = 'staff-chat|telegram|new-booking|';
const referencePattern = /^(lesson|booking):[^:|]+:created$/;
const changePrefix = 'staff-chat|telegram|booking-change|';
const changePattern = /^(lesson|booking):[^:|]+:(cancelled|change:[0-9a-f-]{36})$/;
const vkPrefix = 'staff-chat|vk|new-booking|';
const vkChangePrefix = 'staff-chat|vk|booking-change|';

/** Set only on the server. Positive IDs are private user dialogs, not staff groups. */
export function telegramStaffChatId(): string | undefined {
  const id = process.env.TELEGRAM_STAFF_CHAT_ID?.trim();
  return id && /^-[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? id : undefined;
}

// VK group conversations use peer_id = 2_000_000_000 + a positive chat_id.
// Reject private dialogs, community IDs, scientific notation, and numbers outside VK's signed integer range.
export function vkStaffChatPeerId(): bigint | undefined {
  const id = process.env.VK_STAFF_CHAT_PEER_ID?.trim();
  if (!id || !/^[1-9]\d{0,9}$/.test(id)) return undefined;
  const peer = Number(id);
  return Number.isSafeInteger(peer) && peer > 2_000_000_000 && peer <= 2_147_483_647 ? BigInt(peer) : undefined;
}

export const staffChatsEnabled = () => Boolean(telegramStaffChatId() || vkStaffChatPeerId());
export const isStaffChatNotification = (key: string) => key.startsWith('staff-chat|');

export function staffChatNotificationPending(key: string, peerId: string): boolean {
  const configured = telegramStaffChatId();
  return Boolean(configured && peerId === configured && ((key.startsWith(prefix) && referencePattern.test(key.slice(prefix.length)))
      || (key.startsWith(changePrefix) && changePattern.test(key.slice(changePrefix.length)))));
}

export function vkStaffChatNotificationPending(key: string, peerId: bigint): boolean {
  const configured = vkStaffChatPeerId();
  return Boolean(configured && peerId === configured && ((key.startsWith(vkPrefix) && referencePattern.test(key.slice(vkPrefix.length)))
      || (key.startsWith(vkChangePrefix) && changePattern.test(key.slice(vkChangePrefix.length)))));
}

async function queueStaffChat(tx: Prisma.TransactionClient, reference: string, message: string, change: boolean) {
  const telegram = telegramStaffChatId();
  if (telegram) {
    const key = (change ? changePrefix : prefix) + reference;
    await tx.telegramNotification.upsert({ where: { key }, update: {}, create: { key, peerId: telegram, message } });
  }
  const vk = vkStaffChatPeerId();
  if (vk) {
    const key = (change ? vkChangePrefix : vkPrefix) + reference;
    await tx.vkNotification.upsert({ where: { key }, update: {}, create: { key, peerId: vk, message } });
  }
}

/** Outbox rows are written inside the creating transaction, never sent there. */
export async function queueStaffChatBooking(tx: Prisma.TransactionClient, reference: string, message: string) {
  if (!referencePattern.test(reference)) return;
  await queueStaffChat(tx, reference, message, false);
}

type Named = { id: string; name: string };
export interface StaffTraining {
  startTime: Date;
  endTime: Date;
  trainer?: Named | null;
  arena?: Named | null;
  trainingType: string;
  participants: { id: string; client?: Named | null; horse?: Named | null }[];
}

const clean = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 120);
const label = (value?: { name: string } | null) => clean(value?.name || 'не назначено');
const scheduleLink = '\n\nРасписание: https://crm.horseclub68.ru/schedule';

export function staffTrainingTime(start: Date, end: Date) {
  const zone = process.env.CLUB_TIME_ZONE || 'Europe/Moscow';
  const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: zone });
  const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: zone });
  const first = date.format(start), last = date.format(end);
  return first === last ? `${first}, ${time.format(start)}–${time.format(end)}`
    : `${first}, ${time.format(start)} — ${last}, ${time.format(end)}`;
}

function staffDetails(training: StaffTraining) {
  return [
    `📅 ${staffTrainingTime(training.startTime, training.endTime)}`,
    `🏇 Тренер: ${label(training.trainer)}`,
    `📋 Услуга: ${clean(training.trainingType)}`,
    ...(training.arena ? [`📍 Площадка: ${label(training.arena)}`] : []),
    'Всадники и лошади:',
    ...(training.participants.length ? training.participants.map(row => `• ${label(row.client)} — ${label(row.horse)}`) : ['• Всадники пока не назначены']),
  ];
}

async function queueChange(tx: Prisma.TransactionClient, reference: string, lines: string[]) {
  if (!staffChatsEnabled() || !changePattern.test(reference)) return;
  const details = lines.join('\n');
  const message = (details.length > 3700 ? details.slice(0, 3700) + '\n…' : details) + scheduleLink;
  await queueStaffChat(tx, reference, message, true);
}

/** One group message per committed mutation, even when several resources change. */
export async function queueStaffTrainingChange(tx: Prisma.TransactionClient, reference: string, before: StaffTraining, after: StaffTraining) {
  if (!staffChatsEnabled()) return;
  const changes: string[] = [];
  if (+before.startTime !== +after.startTime || +before.endTime !== +after.endTime)
    changes.push(`🕒 Время: ${staffTrainingTime(before.startTime, before.endTime)} → ${staffTrainingTime(after.startTime, after.endTime)}`);
  if (before.trainer?.id !== after.trainer?.id) changes.push(`🏇 Тренер: ${label(before.trainer)} → ${label(after.trainer)}`);
  if (before.arena?.id !== after.arena?.id) changes.push(`📍 Площадка: ${label(before.arena)} → ${label(after.arena)}`);
  for (const row of after.participants) {
    const prior = before.participants.find(p => p.id === row.id);
    if (prior && prior.horse?.id !== row.horse?.id)
      changes.push(`🐴 Лошадь (${label(row.client)}): ${label(prior.horse)} → ${label(row.horse)}`);
  }
  if (!changes.length) return;
  await queueChange(tx, reference, ['🟠 Занятие изменено', ...changes, '', ...staffDetails(after)]);
}

export async function queueStaffTrainingCancellation(tx: Prisma.TransactionClient, reference: string, training: StaffTraining, deleted = false) {
  await queueChange(tx, reference, [deleted ? '🔴 Занятие удалено из расписания' : '❌ Занятие отменено (убрано из расписания)', ...staffDetails(training)]);
}

export function staffLessonTraining(lesson: {
  startTime: Date; endTime: Date; trainer?: Named | null; arena?: Named | null;
  service?: { title?: string | null; name?: string | null } | null;
  bookings?: StaffTraining['participants'];
}): StaffTraining {
  return { startTime: lesson.startTime, endTime: lesson.endTime, trainer: lesson.trainer, arena: lesson.arena,
    trainingType: lesson.service?.title || lesson.service?.name || 'Занятие', participants: lesson.bookings ?? [] };
}

const serviceNames: Record<string, string> = {
  dressage: 'Выездка', jumping: 'Конкур', walks: 'Прогулка', beginners: 'Начальная подготовка',
  photoshoot: 'Фотосессия', corde: 'Корда',
};

/** Only fetch shared-message fields; no financial or private contact data. */
export async function readStaffBooking(tx: Prisma.TransactionClient, id: string): Promise<StaffTraining | undefined> {
  if (!staffChatsEnabled()) return;
  const named = { id: true, name: true } as const;
  const row = await tx.booking.findUnique({ where: { id }, select: {
    id: true, startTime: true, endTime: true, serviceType: true,
    client: { select: named }, horse: { select: named }, trainer: { select: named }, arena: { select: named },
    lesson: { select: { startTime: true, endTime: true, trainer: { select: named }, arena: { select: named },
      service: { select: { title: true, name: true } } } },
  } });
  if (!row) return;
  return { startTime: row.lesson?.startTime ?? row.startTime, endTime: row.lesson?.endTime ?? row.endTime,
    trainer: row.lesson ? row.lesson.trainer : row.trainer, arena: row.lesson ? row.lesson.arena : row.arena,
    trainingType: row.lesson?.service.title || row.lesson?.service.name || serviceNames[row.serviceType ?? ''] || 'Занятие',
    participants: [{ id: row.id, client: row.client, horse: row.horse }] };
}
