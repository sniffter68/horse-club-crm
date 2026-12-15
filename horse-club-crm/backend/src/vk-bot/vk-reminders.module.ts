import { Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { chooseNotificationChannel, queueClubNotification } from '../settings/club-notifications';
import { notificationRule } from '../settings/notification-rules';
import { reminderKey, type ReminderKind } from './vk-reminder-key';
import { reminderMessage, reminderWindow } from './vk-reminder-message';

@Injectable()
export class VkReminders implements OnModuleInit {
  private readonly logger = new Logger(VkReminders.name);
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() { void this.tick(); }

  @Cron(CronExpression.EVERY_10_MINUTES, { timeZone: 'Europe/Moscow', waitForCompletion: true })
  async tick(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const kind of ['24h', '2h'] as const) await this.queueWindow(now, kind);
    } catch {
      this.logger.warn({ event: 'vk_reminders_unavailable', message: 'Не удалось проверить напоминания о занятиях' });
    } finally { this.running = false; }
  }

  private async queueWindow(now: Date, kind: ReminderKind): Promise<void> {
    const event = kind === '24h' ? 'clientReminder24h' : 'clientReminder2h';
    const startTime = reminderWindow(now, kind);
    const settings = await this.prisma.clubNotificationSettings.findUnique({ where: { id: 1 } });
    const rule = notificationRule(settings, event);
    if (!rule.enabled) return;
    const bookings = await this.prisma.booking.findMany({
        where: {
          status: 'scheduled', attendanceStatus: 'PENDING', clientCancellationRequested: false,
          client: { deletedAt: null, OR: [{ vkUserId: { not: null } }, { telegramUserId: { not: null } }] },
          OR: [{ lesson: { is: { status: 'SCHEDULED', deletedAt: null, startTime } } }, { lessonId: null, startTime }],
        },
        include: { client: true, horse: true, trainer: true, lesson: { include: { trainer: true } } },
    });
    const legacyKeys = bookings.flatMap(booking => booking.client.vkUserId
      ? [reminderKey(kind, booking.id, booking.lesson?.startTime ?? booking.startTime, booking.client.vkUserId)] : []);
    const alreadyQueued = new Set(legacyKeys.length ? (await this.prisma.vkNotification.findMany({
      where: { key: { in: legacyKeys } }, select: { key: true },
    })).map(row => row.key) : []);
    for (const booking of bookings) {
      const { client } = booking;
      const start = booking.lesson?.startTime ?? booking.startTime;
      if (client.vkUserId && alreadyQueued.has(reminderKey(kind, booking.id, start, client.vkUserId))) continue;
      if (!chooseNotificationChannel(rule.channel, client)) {
        this.logger.warn({ event: 'vk_reminder_no_recipient', bookingId: booking.id, clientId: client.id });
        continue;
      }
      try {
        const firstName = client.firstName.trim() || client.name.trim().split(/\s+/)[0] || 'гость';
        const trainer = booking.lesson?.trainer ?? booking.trainer;
        await this.prisma.$transaction(tx => queueClubNotification(tx, settings, event, `${booking.id}:${start.toISOString()}`,
          { ...client, audience: 'client' }, reminderMessage(kind, start, firstName, trainer?.name, booking.horse?.name)));
      } catch {
        this.logger.warn({ event: 'vk_reminder_queue_failed', bookingId: booking.id, clientId: client.id });
      }
    }
  }
}

@Module({ imports: [PrismaModule], providers: [VkReminders] })
export class VkRemindersModule {}
