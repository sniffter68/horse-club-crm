import { acceptedPaymentMethods, type CashChannel } from '../payment-channels';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CashDeskPaymentDto {
  @IsUUID() clientId!: string;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID() requestId?: string;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID() bookingId?: string;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID() membershipId?: string;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID() serviceId?: string;
  @IsOptional() @IsString() @MaxLength(150) serviceType?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) amount!: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) lessonCost?: number;
  @IsIn(acceptedPaymentMethods) method!: typeof acceptedPaymentMethods[number];
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999.99) cashGiven?: number;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
export class CashSummaryQueryDto {
  @Transform(({ value }: { value: unknown }) => value === '' ? undefined : value) @IsOptional() @IsIn(['service', 'payment']) dateBasis?: 'service' | 'payment' = 'service';
  @IsDateString() from!: string;
  @IsDateString() to!: string;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID() cashierId?: string;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID() shiftId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 20;
}
export class CashJournalQueryDto extends CashSummaryQueryDto {
  @Transform(({ value }: { value: unknown }) => value === '' ? undefined : value) @IsOptional() @IsIn(['MEMBERSHIP']) source?: 'MEMBERSHIP';
  @Transform(({ value }: { value: unknown }) => value === '' ? undefined : value) @IsOptional() @IsIn(['MAIN', 'BOARDING']) cashboxType?: 'MAIN' | 'BOARDING';
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsIn(['CASH', 'CARD', 'BANK_ACCOUNT', 'BANK']) paymentMethod?: CashChannel | 'BANK';
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsIn(['INCOME', 'EXPENSE', 'ENCASHMENT', 'ADJUSTMENT', 'TRANSFER', 'DISTRIBUTION']) operationType?: 'INCOME' | 'EXPENSE' | 'ENCASHMENT' | 'ADJUSTMENT' | 'TRANSFER' | 'DISTRIBUTION';
  @Transform(({ value }) => typeof value === 'string' ? value.trim() || undefined : value) @IsOptional() @IsString() @MaxLength(150) search?: string;
}
export class OpenCashShiftDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999.99) startingCash = 0;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999.99) startingBoardingCash?: number;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
