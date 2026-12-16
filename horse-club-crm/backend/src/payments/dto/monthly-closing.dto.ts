import { Type } from 'class-transformer';
import { ExpenseCategory } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class MonthlyClosingDto {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(9998)
  year!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;
}

export class ConfirmMonthlyClosingDto extends MonthlyClosingDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class ReconciliationChannelDto {
  @IsIn(['MAIN', 'BOARDING'])
  cashbox!: string;

  @IsIn(['CASH', 'CARD', 'BANK_ACCOUNT'])
  method!: string;
}

class CountedBalanceDto extends ReconciliationChannelDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  actual!: number;
}

export class ConfirmCashAdjustmentDto extends ReconciliationChannelDto {
  @IsUUID()
  reconciliationId!: string;

  @Matches(/^-?\d{1,15}\.\d{2}$/)
  expected!: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

export class SaveMonthlyReconciliationDto extends ConfirmMonthlyClosingDto {
  @IsUUID()
  requestId!: string;

  @IsArray()
  @ArrayMinSize(6)
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => CountedBalanceDto)
  balances!: CountedBalanceDto[];
}

export class MonthlyExpenseDetailsDto extends MonthlyClosingDto {
  @IsIn([...Object.values(ExpenseCategory), 'ACQUIRING', 'REFUND'])
  category!: ExpenseCategory | 'ACQUIRING' | 'REFUND';

  @Type(() => Number)
  @IsInt() @Min(1) @Max(10000)
  page = 1;
}
