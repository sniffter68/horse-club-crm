import { Transform, Type } from 'class-transformer';
import { ExpenseCategory, ExpensePaymentMethod } from '@prisma/client';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUrl, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const empty = ({ value }: { value: unknown }) => typeof value === 'string' && !value.trim() ? undefined : value;
const trimmed = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class UpdateExpenseDto {
  @ValidateIf((_, value: unknown) => value !== undefined) @IsBoolean() isPriorPeriodExpense?: boolean;
  @ValidateIf((_, value: unknown) => value !== undefined) @IsIn(['MAIN', 'BOARDING']) cashboxType?: 'MAIN' | 'BOARDING';
  @ValidateIf((_, value: unknown) => value !== undefined) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) amount?: number;
  @ValidateIf((_, value: unknown) => value !== undefined) @IsEnum(ExpensePaymentMethod) paymentMethod?: ExpensePaymentMethod;
  @ValidateIf((_, value: unknown) => value !== undefined) @IsEnum(ExpenseCategory) category?: ExpenseCategory;
  @Transform(trimmed) @ValidateIf((_, value: unknown) => value !== undefined) @IsString() @MinLength(1) @MaxLength(500) description?: string;
  @ValidateIf((_, value: unknown) => value !== undefined) @IsDateString() date?: string;
}

export class CreateExpenseDto {
  @ValidateIf((_, value: unknown) => value !== undefined) @IsBoolean() isPriorPeriodExpense?: boolean;
  @Transform(empty) @IsOptional() @IsIn(['MAIN', 'BOARDING']) cashboxType?: 'MAIN' | 'BOARDING';
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999999999.99) amount!: number;
  @IsEnum(ExpensePaymentMethod) paymentMethod!: ExpensePaymentMethod;
  @IsEnum(ExpenseCategory) category!: ExpenseCategory;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(500) description!: string;
  @Transform(empty) @IsOptional() @IsDateString() date?: string;
  @Transform(empty) @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(2048) receiptUrl?: string;
  @Transform(empty) @IsOptional() @IsUUID() requestId?: string;
}

export class ExpenseQueryDto {
  @Transform(empty) @IsOptional() @IsDateString() from?: string;
  @Transform(empty) @IsOptional() @IsDateString() to?: string;
  @Transform(empty) @IsOptional() @IsEnum(ExpensePaymentMethod) paymentMethod?: ExpensePaymentMethod;
  @Transform(empty) @IsOptional() @IsEnum(ExpenseCategory) category?: ExpenseCategory;
  @Transform(empty) @IsOptional() @IsUUID() shiftId?: string;
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 20;
}
