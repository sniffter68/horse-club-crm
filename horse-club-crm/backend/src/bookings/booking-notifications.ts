import type { Prisma } from '@prisma/client';
import { queueClubAdministrators, queueClubNotification, queueClubTrainer, readNotificationSettings, type NotificationRecipient } from '../settings/club-notifications';

const bookingEvents = {
  reschedule: { client: 'clientReschedule', trainer: 'trainerReschedule', admin: 'adminReschedule' },
  cancel: { client: 'clientCancellation', trainer: 'trainerCancellation', admin: 'adminCancellation' },
  requestCancellation: { trainer: 'trainerCancellationRequest', admin: 'adminCancellationRequest' },
  complete: { client: 'clientCompletion' },
} as const;

type ClientContact = Omit<NotificationRecipient, 'audience'>;
const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' });
export const bookingNotificationTime = (time: Date) => `${dateTime.format(time)} (Москва)`;

export async function queueBookingChange(tx: Prisma.TransactionClient, change: {
  event: keyof typeof bookingEvents; reference: string; trainerId?: string | null; previousTrainerId?: string | null;
  clients?: ClientContact[]; message: string; staffMessage?: string; clientMessage?: (id: string) => string;
}) {
  const { event, reference, trainerId, previousTrainerId, clients = [], message, staffMessage = message } = change;
  const events = bookingEvents[event];
  if (event === 'complete' && !clients.some(client => client.vkUserId || client.telegramUserId)) return;
  const settings = await readNotificationSettings(tx);
  if ('client' in events) {
    for (const client of new Map(clients.map(row => [row.id, row])).values())
      await queueClubNotification(tx, settings, events.client, reference, { ...client, audience: 'client' }, change.clientMessage?.(client.id) ?? message);
  }
  if ('trainer' in events) {
    await queueClubTrainer(tx, settings, events.trainer, reference, trainerId, staffMessage);
    if (previousTrainerId && previousTrainerId !== trainerId)
      await queueClubTrainer(tx, settings, events.trainer, reference, previousTrainerId, `Запись переназначена другому тренеру.\n${staffMessage}`);
  }
  if ('admin' in events) await queueClubAdministrators(tx, settings, events.admin, reference, staffMessage);
}
