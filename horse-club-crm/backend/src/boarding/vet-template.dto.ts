import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { VetRecordType } from '@prisma/client';

export class VetProcedureSettingsDto {
  @IsOptional() @IsInt() @Min(1) @Max(3650) intervalDays?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) reminderDays?: number | null;
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key])
  @ValidateIf((_, value: unknown) => value !== undefined) @IsBoolean() autoSchedule?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(3650) quarantineDays?: number | null;
}

export class VetTemplateDto extends VetProcedureSettingsDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(250) title!: string;
  @IsEnum(VetRecordType) type!: VetRecordType;
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key])
  @ValidateIf((_, value: unknown) => value !== undefined) @IsBoolean() archived?: boolean;
}

export class VetProcedureDto extends VetProcedureSettingsDto {
  @Transform(({ value }) => value === '' ? undefined : value)
  @IsOptional() @IsUUID() templateId?: string | null;
}
