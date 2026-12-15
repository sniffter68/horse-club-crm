import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { VET_ZONE } from '../boarding/vet-dates';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class QuarantineExpirationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(QuarantineExpirationService.name);

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    return this.releaseExpired();
  }

  @Cron(CronExpression.EVERY_MINUTE, { timeZone: VET_ZONE, waitForCompletion: true })
  async releaseExpired(now = new Date()): Promise<void> {
    try {
      const { count } = await this.prisma.horse.updateMany({
        where: { deletedAt: null, status: 'quarantine', healthStatus: 'QUARANTINE', quarantineUntil: { lte: now } },
        data: { healthStatus: 'HEALTHY', status: 'active', isUnavailable: false, quarantineUntil: null },
      });
      if (count > 0) this.logger.log({ event: 'horse_quarantine_expired', count });
    } catch (error) {
      this.logger.error('Не удалось снять карантин по истечении срока', error);
    }
  }
}
