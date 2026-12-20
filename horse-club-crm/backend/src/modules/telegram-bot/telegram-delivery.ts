import { administrativeRoles, isAdministrativeRole } from '../../auth/administrative-role';
import { Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Api } from 'grammy';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { resolveTelegramBotToken } from './telegram-config';
import { vetReminderPending, vetReminderPrefix } from '../../boarding/vet-dates';
import { clubNotificationPending, isClubNotification } from '../../settings/club-notifications';
import { notificationRule } from '../../settings/notification-rules';
import { isStaffChatNotification, staffChatNotificationPending } from '../../settings/staff-chat-notifications';

export async function queueTelegram(tx: Prisma.TransactionClient, key: string, peerId: string, message: string) {
  await tx.telegramNotification.upsert({ where: { key: `${key}:${peerId}` }, update: {}, create: { key: `${key}:${peerId}`, peerId, message } });
}

export async function queueTelegramAdmins(tx: Prisma.TransactionClient, key: string, message: string) {
  const admins = await tx.user.findMany({ where: { role: { in: administrativeRoles }, telegramUserId: { not: null } }, select: { telegramUserId: true, staffProfile: { select: { isActive: true } } } });
  for (const admin of admins) if (admin.telegramUserId && admin.staffProfile?.isActive !== false) await queueTelegram(tx, key, admin.telegramUserId, message);
}

@Injectable()
export class TelegramDelivery implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly logger = new Logger(TelegramDelivery.name);
  private api?: Api;
  constructor(private readonly prisma: PrismaService) {}
  async onModuleInit() {
    const token = await resolveTelegramBotToken(this.prisma);
    if (!token) return;
    const apiRoot = process.env.TELEGRAM_API_ROOT?.trim();
    this.api = new Api(token, { ...(apiRoot ? { apiRoot } : {}), timeoutSeconds: 10 });
    this.timer = setInterval(() => { void this.flush(); }, 1000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async flush() {
    if (!this.api || this.running) return;
    this.running = true;
    try {
      const rows = await this.prisma.telegramNotification.findMany({ where: { sentAt: null, attempts: { lt: 5 }, nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: 'asc' }, take: 20 });
      for (const row of rows) {
        const allowed = isStaffChatNotification(row.key)
          ? staffChatNotificationPending(row.key, row.peerId)
          : isClubNotification(row.key)
            ? await clubNotificationPending(this.prisma, row.key, 'TELEGRAM', row.peerId)
            : await this.legacyPending(row);
        if (!allowed) { await this.prisma.telegramNotification.update({ where: { key: row.key }, data: { attempts: 5 } }); continue; }
        const claimed = await this.prisma.telegramNotification.updateMany({ where: { key: row.key, sentAt: null, attempts: row.attempts },
          data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + 60_000 * (row.attempts + 1)) } });
        if (!claimed.count) continue;
        try {
          await this.api.sendMessage(row.peerId, row.message);
          await this.prisma.telegramNotification.update({ where: { key: row.key }, data: { sentAt: new Date() } });
        } catch { this.logger.warn('Telegram delivery failed; retry scheduled, private data omitted'); }
      }
    } catch { this.logger.warn('Telegram notification queue temporarily unavailable'); }
    finally { this.running = false; }
  }

  private async legacyPending(row: { key: string; peerId: string }) {
    if (!row.key.startsWith('admin:')) {
      const client = await this.prisma.client.findUnique({ where: { telegramUserId: row.peerId } });
      return client && !client.deletedAt && row.key.startsWith(`client:${client.id}:`);
    }
    const user = await this.prisma.user.findUnique({ where: { telegramUserId: row.peerId }, include: { staffProfile: true } });
    if (!user || !isAdministrativeRole(user.role) || user.staffProfile?.isActive === false) return false;
    if (!row.key.startsWith('admin:digest:')) return true;
    const settings = await this.prisma.clubNotificationSettings.findUnique({ where: { id: 1 } });
    const vet = row.key.startsWith(vetReminderPrefix);
    return Boolean(user.crmAccess && settings?.adminRecipientIds.includes(user.id) && notificationRule(settings, vet ? 'adminVet' : 'adminDigest').enabled
      && (!vet || await vetReminderPending(this.prisma, row.key)));
  }
}

@Module({ imports: [PrismaModule], providers: [TelegramDelivery] })
export class TelegramDeliveryModule {}
