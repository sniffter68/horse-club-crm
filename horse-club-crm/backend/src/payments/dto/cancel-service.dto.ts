import { cashChannels, type CashChannel } from '../payment-channels';
import { Transform } from 'class-transformer';
import { IsBoolean, IsUUID, IsNumber, Min, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelServiceDto {
  @IsOptional() @IsUUID()
  requestId?: string;

  @IsOptional() @IsUUID()
  bookingId?: string;

  @IsOptional() @IsIn(['MAIN', 'BOARDING'])
  refundCashbox?: 'MAIN' | 'BOARDING';

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0)
  refundAmount?: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0)
  expectedAvailable?: number;

  @IsOptional() @IsBoolean()
  confirmed?: boolean;

  @IsBoolean()
  refund!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;

  @Transform(({ value }) => value === '' ? undefined : value)
  @IsOptional()
  @IsIn([...cashChannels, 'BANK'])
  refundMethod?: CashChannel | 'BANK';
}
