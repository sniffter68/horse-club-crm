import type { Prisma } from '@prisma/client';
import { queueStaffChatBooking, staffTrainingTime, telegramStaffChatId } from '../settings/staff-chat-notifications';
import { queueClubNotification, queueClubTrainer, readNotificationSettings } from '../settings/club-notifications';

interface VkPerson {
  id: string;
  vkUserId?: bigint | null;
  telegramUserId?: string | null;
  name?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  phone?: string | null;
}

interface TrainingNotification {
  startTime: Date;
  endTime: Date;
  trainer?: (VkPerson & { vkId?: bigint | null }) | null;
  trainingType: string;
  arena?: { name: string } | null;
  notes?: string | null;
  participants: { client?: VkPerson | null; horse?: { name: string } | null }[];
}

const personName = (person?: VkPerson | null) => person?.name?.trim() || person?.fullName?.trim()
  || [person?.firstName, person?.lastName].filter(Boolean).join(' ').trim() || 'не указан';
const horseName = (horse?: { name: string } | null) => horse?.name?.trim() || 'не назначена';

export async function queueTrainingConfirmation(tx: Prisma.TransactionClient, key: string, training: TrainingNotification): Promise<void> {
  const hasPrivateRecipient = training.trainer?.id || training.participants.some(row => row.client?.vkUserId || row.client?.telegramUserId);
  if (!hasPrivateRecipient && !telegramStaffChatId()) return;
  const zone = process.env.CLUB_TIME_ZONE || 'Europe/Moscow';
  const format = (date: Date) => new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'short', timeStyle: 'short', timeZone: zone,
  }).format(date);
  const when = `${format(training.startTime)} — ${format(training.endTime)} (${zone})`;
  if (telegramStaffChatId()) {
    // Shared staff group: no phone numbers, private notes, payment or membership details.
    const short = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 120);
    const participants = training.participants.length ? training.participants.map(row =>
      `• ${short(personName(row.client))} — ${short(horseName(row.horse))}`
    ).join('\n') : '• Всадники пока не назначены';
    const details = [
      '🟢 Новое занятие',
      `📅 ${staffTrainingTime(training.startTime, training.endTime)}`,
      `🏇 Тренер: ${short(personName(training.trainer))}`,
      `📋 Услуга: ${short(training.trainingType)}`,
      ...(training.arena?.name ? [`📍 Площадка: ${short(training.arena.name)}`] : []),
      'Всадники и лошади:',
      participants,
    ].join('\n');
    const bounded = details.length > 3700 ? details.slice(0, 3700) + '\n…' : details;
    await queueStaffChatBooking(tx, key, bounded + '\n\nРасписание: https://crm.horseclub68.ru/schedule');
  }
  if (!hasPrivateRecipient) return;
  const settings = await readNotificationSettings(tx);
  if (training.trainer?.id) {
    const participants = training.participants.length ? training.participants.map(row =>
      `• Клиент: ${personName(row.client)} (${row.client?.phone?.trim() || 'телефон не указан'})\n• Лошадь: ${horseName(row.horse)}`
    ).join('\n') : '• Клиент: пока не записан\n• Лошадь: не назначена';
    await queueClubTrainer(tx, settings, 'trainerNewBooking', key, training.trainer.id,
      `📅 Новое занятие в вашем расписании!\n• Дата и время: ${when}\n${participants}\n• Тип занятия: ${training.trainingType}\n• Примечание: ${training.notes?.trim() || 'не указано'}`);
  }
  const clients = new Map<string, { client: VkPerson; horses: string[] }>();
  for (const row of training.participants) {
    if (!row.client?.vkUserId && !row.client?.telegramUserId) continue;
    const entry = clients.get(row.client.id) ?? { client: row.client, horses: [] };
    if (row.horse || training.trainer) entry.horses.push(horseName(row.horse));
    clients.set(row.client.id, entry);
  }
  for (const { client, horses } of clients.values()) {
    await queueClubNotification(tx, settings, 'clientBooking', key, { ...client, audience: 'client' },
      `✅ ${training.trainer ? 'Ваша тренировка подтверждена!' : 'Ваша запись подтверждена!'}\n• Дата и время: ${when}\n• Услуга: ${training.trainingType}`
      + (training.trainer ? `\n• Тренер: ${personName(training.trainer)}` : '')
      + (horses.length ? `\n• Лошадь: ${[...new Set(horses)].join(', ')}` : '')
      + '\n📍 Ждём вас в клубе за 15 минут до начала. Если ваши планы изменятся, пожалуйста, предупредите администратора!');
  }
}
