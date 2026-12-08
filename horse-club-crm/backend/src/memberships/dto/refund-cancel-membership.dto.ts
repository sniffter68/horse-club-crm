import { ExpensePaymentMethod } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class RefundCancelMembershipDto {
  @Transform(({ obj }: { obj: { amount?: unknown } }) => obj.amount)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9999999999.99)
  amount!: number;

  @Transform(({ value }: { value: unknown }) => value === '' ? undefined : value)
  @IsOptional()
  @IsEnum(ExpensePaymentMethod)
  paymentMethod?: ExpensePaymentMethod;

  @IsOptional()
  @Transform(({ obj }: { obj: { reason?: unknown } }) => obj.reason)
  @IsString()
  @MaxLength(300)
  reason?: string;
}
