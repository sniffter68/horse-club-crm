import type { Prisma } from '@prisma/client';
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
  notes?: string | null;
  participants: { client?: VkPerson | null; horse?: { name: string } | null }[];
}

const personName = (person?: VkPerson | null) => person?.name?.trim() || person?.fullName?.trim()
  || [person?.firstName, person?.lastName].filter(Boolean).join(' ').trim() || 'не указан';
const horseName = (horse?: { name: string } | null) => horse?.name?.trim() || 'не назначена';

export async function queueTrainingConfirmation(tx: Prisma.TransactionClient, key: string, training: TrainingNotification): Promise<void> {
  if (!training.trainer?.id && !training.participants.some(row => row.client?.vkUserId || row.client?.telegramUserId)) return;
  const zone = process.env.CLUB_TIME_ZONE || 'Europe/Moscow';
  const format = (date: Date) => new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'short', timeStyle: 'short', timeZone: zone,
  }).format(date);
  const when = `${format(training.startTime)} — ${format(training.endTime)} (${zone})`;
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
