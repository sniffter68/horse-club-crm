import { ArgumentsHost, Catch } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';

// Trigger failures contain SQL and row data. Expose only the known business
// message; leave unrelated database failures to the standard exception handler.
export const financialPeriodMessages = [
  'Финансовый период закрыт. Изменение проводок запрещено',
  'Выплаченная ведомость неизменяема',
  'Период уже оплачен',
  'Сначала утвердите ведомость',
  'Неверный расход выплаты из основной кассы',
  'Финансовый месяц закрыт. Изменение проводок запрещено',
  'Проведенное занятие можно только отменить',
  'У абонемента не указана стоимость для признания выручки',
  'Финансовые проводки и закрытия неизменяемы',
];

export function closedPeriodMessage(error: unknown): string | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError || error instanceof Prisma.PrismaClientUnknownRequestError)) return;
  const source = `${error.message} ${error instanceof Prisma.PrismaClientKnownRequestError ? JSON.stringify(error.meta) : ''}`;
  return source.match(/Период (?:Январь|Февраль|Март|Апрель|Май|Июнь|Июль|Август|Сентябрь|Октябрь|Ноябрь|Декабрь) \d{4} закрыт\. Изменение операций запрещено/)?.[0];
}

@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientUnknownRequestError)
export class FinancialPeriodFilter extends BaseExceptionFilter {
  catch(error: Error, host: ArgumentsHost) {
    const closed = closedPeriodMessage(error);
    if (closed) return host.switchToHttp().getResponse().status(400).json({ statusCode: 400, error: 'Bad Request', message: closed });
    const message = financialPeriodMessages.find(value => error.message.includes(value));
    if (!message) return super.catch(error, host);
    host.switchToHttp().getResponse().status(409).json({ statusCode: 409, error: 'Conflict', message });
  }
}
