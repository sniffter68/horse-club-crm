import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsEnum, IsIn, IsNumber, IsOptional, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';
import { ExpensePaymentMethod, TrainerPayoutType } from '@prisma/client';

export class ReconcileTrainerStatementsDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @ArrayUnique() @IsUUID(undefined, { each: true })
  statementIds!: string[];

  @Transform(({ value }) => value === '' ? undefined : value)
  @IsOptional() @IsUUID()
  expenseId?: string;
}

export class TrainerStatementQueryDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month!: string;
}
export class GenerateTrainerStatementDto extends TrainerStatementQueryDto {
  @IsEnum(TrainerPayoutType)
  type!: TrainerPayoutType;

  @Transform(({ value }) => value === '' ? undefined : value)
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @Transform(({ value }) => value === '' ? undefined : value)
  @IsOptional()
  @IsUUID()
  trainerId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodStart?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodEnd?: string;
}

export class ManualTrainerAdvanceDto extends TrainerStatementQueryDto {
  @IsUUID()
  trainerId!: string;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10000000)
  amount!: number;
}

class SalaryFundingDto {
  @IsIn(['MAIN', 'BOARDING'])
  cashboxType!: 'MAIN' | 'BOARDING';

  @IsEnum(ExpensePaymentMethod)
  paymentMethod!: ExpensePaymentMethod;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99)
  amount!: number;
}

export class PayTrainerSalaryDto {
  @IsUUID()
  requestId!: string;

  @Matches(/^[0-9a-f]{64}$/)
  revision!: string;

  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(6)
  @ValidateNested({ each: true }) @Type(() => SalaryFundingDto)
  sources!: SalaryFundingDto[];
}
