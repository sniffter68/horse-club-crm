import type { ClubNotificationSettings } from '@prisma/client';

export const notificationEvents = [
  'clientBooking', 'clientReschedule', 'clientCancellation', 'clientReminder24h', 'clientReminder2h', 'clientCompletion',
  'trainerNewBooking', 'trainerReschedule', 'trainerCancellation', 'trainerCancellationRequest',
  'staffShift', 'staffPayrollAccrued', 'staffPayrollPaid',
  'adminLead', 'adminOnlineBooking', 'adminReschedule', 'adminCancellation', 'adminCancellationRequest', 'adminDigest', 'adminVet',
] as const;
export type NotificationEvent = typeof notificationEvents[number];
export type NotificationChannel = 'VK' | 'TELEGRAM';
export type NotificationRule = { enabled: boolean; channel: NotificationChannel };
export type NotificationRules = Record<NotificationEvent, NotificationRule>;

const legacyFlags = ['clientReminder24h', 'clientReminder2h', 'trainerNewBooking', 'trainerCancellation', 'adminDigest'] as const;
type LegacyFlag = typeof legacyFlags[number];
export type NotificationSettings = Partial<Pick<ClubNotificationSettings, LegacyFlag | 'eventRules' | 'adminRecipientIds' | 'leadCrmAlert' | 'vetReminderTime'>>;

export function isNotificationEvent(value: string): value is NotificationEvent {
  return (notificationEvents as readonly string[]).includes(value);
}

export function isNotificationRule(value: unknown): value is NotificationRule {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rule = value as Record<string, unknown>;
  return Object.keys(rule).length === 2 && typeof rule.enabled === 'boolean' && (rule.channel === 'VK' || rule.channel === 'TELEGRAM');
}

export function notificationRule(settings: NotificationSettings | null, event: NotificationEvent): NotificationRule {
  const rules = settings?.eventRules;
  const stored = rules && typeof rules === 'object' && !Array.isArray(rules) ? rules[event] : undefined;
  if (isNotificationRule(stored)) return stored;
  const legacy = (legacyFlags as readonly string[]).includes(event) ? settings?.[event as LegacyFlag] : undefined;
  return { enabled: legacy ?? (event !== 'adminDigest' && event !== 'adminVet'), channel: 'VK' };
}

export function notificationRules(settings: NotificationSettings | null): NotificationRules {
  return Object.fromEntries(notificationEvents.map(event => [event, notificationRule(settings, event)])) as NotificationRules;
}

export function legacyNotificationFlags(rules: NotificationRules) {
  return Object.fromEntries(legacyFlags.map(event => [event, rules[event].enabled])) as Record<LegacyFlag, boolean>;
}
