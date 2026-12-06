import { PartialType } from '@nestjs/swagger';
import { DopingStatus, SpecialistRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { RefineQueryDto } from '../common/dto/refine-query.dto';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const supplied = (_: unknown, value: unknown) => value !== undefined;
const raw = ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key];

export class VetCatalogQueryDto extends RefineQueryDto {
  @IsOptional() @IsIn(['true', 'false']) active?: string;
}

class CatalogEntryDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) name!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) category!: string;
  @Transform(raw) @ValidateIf(supplied) @IsBoolean() isActive?: boolean;
}

export class VetProcedureCatalogDto extends CatalogEntryDto {
  @Transform(trim) @IsString() @MaxLength(50) @Matches(/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/)
  code!: string;
  @IsOptional() @IsString() @MaxLength(4000) note?: string | null;
  @Transform(raw) @ValidateIf(supplied) @IsBoolean() requiresVet?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(3650) workPauseDays?: number | null;
}

export class VetMedicationCatalogDto extends CatalogEntryDto {
  @IsOptional() @IsString() @MaxLength(4000) tradeNames?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) usage?: string | null;
  @Transform(({ value }) => value === '' ? undefined : value)
  @ValidateIf(supplied) @IsEnum(DopingStatus) dopingStatus?: DopingStatus;
  @Transform(raw) @ValidateIf(supplied) @IsBoolean() rxOnly?: boolean;
}

export class UpdateVetProcedureCatalogDto extends PartialType(VetProcedureCatalogDto, { skipNullProperties: false }) {}
export class UpdateVetMedicationCatalogDto extends PartialType(VetMedicationCatalogDto, { skipNullProperties: false }) {}

export class VetSpecialistDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @Transform(({ value }) => value === '' ? undefined : value)
  @IsEnum(SpecialistRole) role!: SpecialistRole;
  @Transform(trim) @IsOptional() @IsString() @MaxLength(100) phone?: string | null;
  @Transform(trim) @IsOptional() @IsString() @MaxLength(4000) contactNote?: string | null;
  @Transform(raw) @ValidateIf(supplied) @IsBoolean() isActive?: boolean;
}

export class UpdateVetSpecialistDto extends PartialType(VetSpecialistDto, { skipNullProperties: false }) {}
