import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsISO8601, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { VetEventStatus, VetEventType } from '@prisma/client';
import { VetProcedureDto } from './vet-template.dto';

export class BoardingQueryDto {
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID() horseId?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset = 0;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class CreateBoardingLogDto {
  @IsUUID() horseId!: string;
  @IsUUID() requestId!: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(100) serviceType!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999.99) cost!: number;
  @IsOptional() @IsISO8601() performedAt?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
export class VetQueryDto extends BoardingQueryDto {
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsEnum(VetEventStatus) status?: VetEventStatus;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsEnum(VetEventType) type?: VetEventType;
  @IsOptional() @Type(() => Number) @IsIn([14, 30]) withinDays?: number;
}
export class CreateVetEventDto extends VetProcedureDto {
  @IsUUID() horseId!: string;
  @Transform(({ value }) => value === '' ? undefined : value)
  @ValidateIf((dto: VetProcedureDto, value: unknown) => !dto.templateId || value !== undefined)
  @IsEnum(VetEventType) type?: VetEventType;
  @IsISO8601({ strict: true }) eventDate!: string;
  @IsOptional() @IsISO8601({ strict: true }) nextDueDate?: string | null;
  @IsOptional() @IsString() @MaxLength(200) performedBy?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsEnum(VetEventStatus) status: VetEventStatus = 'scheduled';
}
export class CompleteVetEventDto extends VetProcedureDto {
  @IsOptional() @IsISO8601({ strict: true }) nextDueDate?: string | null;
  @IsOptional() @IsString() @MaxLength(200) performedBy?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
