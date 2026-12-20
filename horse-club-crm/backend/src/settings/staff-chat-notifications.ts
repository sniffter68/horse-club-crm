import type { Prisma } from '@prisma/client';

const prefix = 'staff-chat|telegram|new-booking|';
const referencePattern = /^(lesson|booking):[^:|]+:created$/;

/** Set only on the server. Positive IDs are private user dialogs, not staff groups. */
export function telegramStaffChatId(): string | undefined {
  const id = process.env.TELEGRAM_STAFF_CHAT_ID?.trim();
  return id && /^-[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? id : undefined;
}

export const isStaffChatNotification = (key: string) => key.startsWith('staff-chat|');

export function staffChatNotificationPending(key: string, peerId: string): boolean {
  const configured = telegramStaffChatId();
  return Boolean(configured && peerId === configured && key.startsWith(prefix)
    && referencePattern.test(key.slice(prefix.length)));
}

/** The outbox row is written inside the creating transaction, never sent there. */
export async function queueStaffChatBooking(tx: Prisma.TransactionClient, reference: string, message: string) {
  const peerId = telegramStaffChatId();
  if (!peerId || !referencePattern.test(reference)) return;
  const key = prefix + reference;
  await tx.telegramNotification.upsert({ where: { key }, update: {}, create: { key, peerId, message } });
}
