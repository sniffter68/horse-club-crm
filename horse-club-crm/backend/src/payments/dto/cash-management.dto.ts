import { cashChannels, type CashChannel } from '../payment-channels';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsNotEmpty, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { MonthlyClosingDto } from './monthly-closing.dto';

const empty = ({ value }: { value: unknown }) => value === '' ? undefined : value;

export class ResetCashDto {
  @IsIn(['RESET_CASH']) confirmation!: 'RESET_CASH';
  @Transform(empty) @IsOptional() @IsUUID() requestId?: string;
}

export class WithdrawCashDto {
  @IsUUID() requestId!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) amount!: number;
  @Transform(empty) @IsOptional() @IsIn(['MAIN', 'BOARDING']) cashboxType?: 'MAIN' | 'BOARDING';
  @Transform(empty) @IsOptional() @IsIn([...cashChannels, 'TRANSFER']) paymentMethod?: CashChannel | 'TRANSFER';
}

export class TransferMonthlyRevenueDto extends MonthlyClosingDto {
  @IsUUID() requestId!: string;
  @IsIn(['MAIN', 'BOARDING']) cashboxType!: 'MAIN' | 'BOARDING';
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999.99) changeToKeep?: number;
  @IsBoolean() transferBank!: boolean;
  @IsOptional() @IsBoolean() transferBankAccount?: boolean;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) bankAccountAmount?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) cashAmount?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) bankAmount?: number;
}

export class CashboxTransferDto {
  @IsUUID() requestId!: string;
  @IsIn(['MAIN', 'BOARDING']) from!: 'MAIN' | 'BOARDING';
  @IsIn(['MAIN', 'BOARDING']) to!: 'MAIN' | 'BOARDING';
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) amount!: number;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value) @IsString() @IsNotEmpty() @MaxLength(500) comment!: string;
}
export class CashboxDistributionDto {
  @IsUUID() requestId!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999.99) main!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999.99) boarding!: number;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value) @IsString() @IsNotEmpty() @MaxLength(500) comment!: string;
}
