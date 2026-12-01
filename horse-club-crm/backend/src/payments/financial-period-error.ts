import { BadRequestException, ConflictException } from '@nestjs/common';
import { closedPeriodMessage } from '../common/financial-period.filter';
import { Prisma } from '@prisma/client';

// DB triggers are the final authority, including writers racing with closing.
export function rethrowFinancialPeriod(error: unknown, fallback?: (error: unknown) => never): never {
  const closed = closedPeriodMessage(error);
  if (closed) throw new BadRequestException(closed);
  if (error instanceof Prisma.PrismaClientKnownRequestError && /Финансовый период закрыт|Финансовый месяц закрыт/.test(JSON.stringify(error.meta))) {
    throw new ConflictException('Финансовый период закрыт. Изменение проводок запрещено');
  }
  if (fallback) return fallback(error);
  throw error;
}
