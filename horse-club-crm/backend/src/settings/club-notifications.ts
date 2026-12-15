import type { Prisma } from '@prisma/client';
import { administrativeRoles, isAdministrativeRole } from '../auth/administrative-role';
import { vetReminderPending } from '../boarding/vet-dates';
import { isNotificationEvent, notificationRule, type NotificationChannel, type NotificationEvent, type NotificationSettings } from './notification-rules';

type Tx = Prisma.TransactionClient;
type Contact = { vkUserId?: bigint | null; telegramUserId?: string | null };
export type NotificationRecipient = Contact & { audience: 'client' | 'trainer' | 'staff' | 'admin' | 'admin-chat'; id: string };
const accounts = { id: true, vkUserId: true, telegramUserId: true } satisfies Prisma.UserSelect;
export const linkedAdministrator: Prisma.UserWhereInput = {
  role: { in: administrativeRoles }, crmAccess: true, NOT: { staffProfile: { isActive: false } },
  OR: [{ vkUserId: { not: null } }, { telegramUserId: { not: null } }],
};

export async function readNotificationSettings(tx: Tx) {
  return tx.clubNotificationSettings.findUnique({ where: { id: 1 } });
}

export function chooseNotificationChannel(primary: NotificationChannel, contact: Contact) {
  const vk = contact.vkUserId && contact.vkUserId > 0n && contact.vkUserId <= BigInt(Number.MAX_SAFE_INTEGER) ? contact.vkUserId : null;
  const telegram = contact.telegramUserId?.trim();
  if (primary === 'TELEGRAM' && telegram) return { channel: 'TELEGRAM' as const, peer: telegram };
  if (vk) return { channel: 'VK' as const, peer: vk };
  return telegram ? { channel: 'TELEGRAM' as const, peer: telegram } : null;
}

export async function queueClubNotification(tx: Tx, settings: NotificationSettings | null, event: NotificationEvent,
  reference: string, recipient: NotificationRecipient, message: string): Promise<boolean> {
  const rule = notificationRule(settings, event);
  if (!rule.enabled) return false;
  const route = chooseNotificationChannel(rule.channel, recipient);
  if (!route) return false;
  const key = `club|${event}|${recipient.audience}|${recipient.id}|${reference}`;
  // Both transports share one event claim. A retry or a settings change cannot create a second message.
  const claim = await tx.clubNotificationDispatch.createMany({ data: { key }, skipDuplicates: true });
  if (claim.count === 0) return true;
  if (route.channel === 'VK') {
    await tx.vkNotification.upsert({ where: { key }, create: { key, peerId: route.peer, message }, update: {} });
  } else {
    await tx.telegramNotification.upsert({ where: { key }, create: { key, peerId: route.peer, message }, update: {} });
  }
  return true;
}

export async function queueClubAdministrators(tx: Tx, settings: NotificationSettings | null, event: NotificationEvent,
  reference: string, message: string, ids?: string[]) {
  if (!notificationRule(settings, event).enabled || ids?.length === 0) return false;
  const admins = await tx.user.findMany({ where: { ...linkedAdministrator, ...(ids ? { id: { in: ids } } : {}) }, select: accounts });
  let routed = false;
  for (const admin of admins) routed = await queueClubNotification(tx, settings, event, reference, { ...admin, audience: 'admin' }, message) || routed;
  if (!routed && (event === 'adminLead' || event === 'adminCancellationRequest') && notificationRule(settings, event).channel === 'VK') {
    const peer = Number(process.env.VK_ADMIN_PEER_ID);
    if (Number.isSafeInteger(peer) && peer > 0) return queueClubNotification(tx, settings, event, reference,
      { audience: 'admin-chat', id: String(peer), vkUserId: BigInt(peer) }, message);
  }
  return routed;
}

export async function queueClubTrainer(tx: Tx, settings: NotificationSettings | null, event: NotificationEvent,
  reference: string, trainerId: string | null | undefined, message: string) {
  if (!trainerId || !notificationRule(settings, event).enabled) return;
  const trainer = await tx.trainer.findUnique({ where: { id: trainerId }, select: {
    id: true, isActive: true, vkId: true,
    user: { select: { role: true, vkUserId: true, telegramUserId: true, staffProfile: { select: { isActive: true } } } },
  } });
  if (!trainer?.isActive || trainer.user?.staffProfile?.isActive === false) return;
  await queueClubNotification(tx, settings, event, reference, { id: trainer.id, audience: 'trainer',
    vkUserId: trainer.vkId ?? trainer.user?.vkUserId, telegramUserId: trainer.user?.telegramUserId }, message);
}

export async function queueClubStaff(tx: Tx, event: NotificationEvent, reference: string, userId: string | undefined, message: string) {
  if (!userId) return;
  const settings = await readNotificationSettings(tx);
  if (!notificationRule(settings, event).enabled) return;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { ...accounts, staffProfile: { select: { isActive: true } } } });
  if (user?.staffProfile?.isActive) await queueClubNotification(tx, settings, event, reference, { ...user, audience: 'staff' }, message);
}

export const isClubNotification = (key: string) => key.startsWith('club|');

export function clubReminderBooking(key: string) {
  const [, event, , , reference] = key.split('|');
  return event === 'clientReminder24h' || event === 'clientReminder2h' ? reference?.split(':')[0] : undefined;
}

export async function clubNotificationPending(tx: Tx, key: string, channel: NotificationChannel, peer: bigint | string): Promise<boolean> {
  const [, event, audience, id, reference] = key.split('|');
  if (!id || !reference || !event || !isNotificationEvent(event)) return false;
  const settings = await readNotificationSettings(tx);
  if (!notificationRule(settings, event).enabled) return false;
  if (audience === 'admin-chat') return channel === 'VK' && id === String(peer) && id === process.env.VK_ADMIN_PEER_ID?.trim()
    && notificationRule(settings, event).channel === 'VK' && (event === 'adminLead' || event === 'adminCancellationRequest');
  if ((event === 'adminDigest' || event === 'adminVet') && !settings?.adminRecipientIds?.includes(id)) return false;
  if (event === 'adminVet' && !await vetReminderPending(tx, reference)) return false;
  const matches = (contact: Contact) => channel === 'VK' ? contact.vkUserId === peer : contact.telegramUserId === peer;
  if (audience === 'client') {
    const client = await tx.client.findUnique({ where: { id }, select: { vkUserId: true, telegramUserId: true, deletedAt: true } });
    if (!client || client.deletedAt || !matches(client)) return false;
    const bookingId = clubReminderBooking(key);
    if (!bookingId) return true;
    const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { lesson: true } });
    const start = booking?.lesson?.startTime ?? booking?.startTime;
    return Boolean(booking && start && start > new Date() && reference === `${booking.id}:${start.toISOString()}`
      && booking.clientId === id && booking.status === 'scheduled' && booking.attendanceStatus === 'PENDING'
      && !booking.clientCancellationRequested && (!booking.lesson || booking.lesson.status === 'SCHEDULED' && !booking.lesson.deletedAt));
  }
  if (audience === 'trainer') {
    const trainer = await tx.trainer.findUnique({ where: { id }, select: { isActive: true, vkId: true,
      user: { select: { vkUserId: true, telegramUserId: true, staffProfile: { select: { isActive: true } } } } } });
    return Boolean(trainer?.isActive && trainer.user?.staffProfile?.isActive !== false
      && matches({ vkUserId: trainer.vkId ?? trainer.user?.vkUserId, telegramUserId: trainer.user?.telegramUserId }));
  }
  const user = await tx.user.findUnique({ where: { id }, select: { ...accounts, role: true, crmAccess: true,
    staffProfile: { select: { isActive: true } } } });
  if (!user || !matches(user)) return false;
  if (audience === 'staff') return user.staffProfile?.isActive === true;
  return audience === 'admin' && user.crmAccess && isAdministrativeRole(user.role) && user.staffProfile?.isActive !== false;
}
