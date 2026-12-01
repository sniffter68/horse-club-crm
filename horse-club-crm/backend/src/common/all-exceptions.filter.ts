import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { closedPeriodMessage, financialPeriodMessages } from './financial-period.filter';
import { isSerializationFailure } from './serialization-failure';
import { STATUS_CODES } from 'node:http';

const defaults: Record<number, string> = {
  400: 'Проверьте введённые данные', 401: 'Сессия истекла. Войдите снова',
  403: 'Недостаточно прав для выполнения действия', 404: 'Запись не найдена',
  409: 'Данные изменились или операция уже выполнена. Обновите страницу',
  429: 'Слишком много запросов. Попробуйте позже',
  405: 'Этот способ выполнения запроса не поддерживается',
  408: 'Время ожидания запроса истекло. Попробуйте позже',
  413: 'Размер отправленных данных превышает допустимый',
  415: 'Формат отправленных данных не поддерживается',
  422: 'Проверьте введённые данные',
};
const names = STATUS_CODES;

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);
  catch(exception: unknown, host: ArgumentsHost): void {
    let statusCode = 500;
    let message: string | string[] = 'Внутренняя ошибка сервера. Попробуйте позже';
    let code: string | undefined;
    let details: unknown;
    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const body = exception.getResponse();
      const source = typeof body === 'string' ? body : body && 'message' in body ? body.message : undefined;
      if (statusCode < 500) {
        message = typeof source === 'string' && source.trim() && !Object.values(names).includes(source) && source !== 'Forbidden resource' && !/^Cannot (GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS) /.test(source)
          ? source : Array.isArray(source) && source.length && source.every(value => typeof value === 'string')
            ? source : defaults[statusCode] ?? 'Не удалось выполнить действие';
        if (typeof body === 'object') {
          if ('code' in body && typeof body.code === 'string') code = body.code;
          if ('details' in body) details = body.details;
        }
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError || exception instanceof Prisma.PrismaClientUnknownRequestError) {
      const source = `${exception.message} ${exception instanceof Prisma.PrismaClientKnownRequestError ? JSON.stringify(exception.meta) : ''}`;
      const business = financialPeriodMessages.find(value => source.includes(value));
      if (business) { statusCode = 409; message = business; }
      else if (closedPeriodMessage(exception)) { statusCode = 400; message = closedPeriodMessage(exception)!; }
      else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
        const mapped: Record<string, [number, string]> = {
          P2002: [409, 'Запись с такими данными уже существует'],
          P2003: [409, 'Связанная запись отсутствует или используется в других операциях'],
          P2025: [404, 'Запись не найдена. Возможно, она уже удалена'],
          P2034: [409, 'Данные изменены другим пользователем. Обновите страницу и повторите действие'],
        };
        if (mapped[exception.code]) { [statusCode, message] = mapped[exception.code]; code = exception.code; }
      }
    }
    if (statusCode === 500 && isSerializationFailure(exception)) {
      statusCode = 409; code = 'CONCURRENT_MODIFICATION';
      message = 'Данные изменены другим пользователем. Обновите страницу и повторите действие';
    }
    if (statusCode >= 500) this.logger.error(exception instanceof Error ? exception.message : String(exception), exception instanceof Error ? exception.stack : undefined);
    const response = host.switchToHttp().getResponse<{ headersSent?: boolean; status: (status: number) => { json: (body: unknown) => void } }>();
    if (!response.headersSent) response.status(statusCode).json({ statusCode, message, error: names[statusCode] ?? 'Internal Server Error', ...(code ? { code } : {}), ...(details !== undefined ? { details } : {}) });
  }
}
