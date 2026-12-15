import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsEnum, IsNumber, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { TrainerPayoutType } from '@prisma/client';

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
