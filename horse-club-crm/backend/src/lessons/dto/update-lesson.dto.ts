import { CancelServiceDto } from '../../payments/dto/cancel-service.dto';
import { ApiProperty, PartialType, IntersectionType } from '@nestjs/swagger';
import { LessonStatus } from '@prisma/client';
import { IsIn, IsISO8601, IsInt, Min, IsOptional, IsUUID, IsString, Length } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { CreateLessonDto } from './create-lesson.dto';
import { CompleteLessonDto } from './lesson-payment.dto';

export class UpdateLessonDto extends PartialType(CreateLessonDto) {}

export class UnlinkLessonMembershipDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 1000) reason!: string;
}

export class RescheduleLessonDto {
  @IsOptional() @IsUUID()
  horseId?: string;

  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID()
  trainerId?: string;

  @Transform(({ value }) => value === '' ? undefined : value) @IsOptional() @IsUUID()
  arenaId?: string;

  @ApiProperty({ type: String, format: 'date-time' })
  @IsISO8601({ strict: true })
  startTime!: string;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  durationMinutes!: number;
}

const FINAL_LESSON_STATUSES = [
  LessonStatus.COMPLETED,
  LessonStatus.NO_SHOW,
  LessonStatus.CANCELLED,
] as const;

export class UpdateLessonStatusDto extends IntersectionType(CompleteLessonDto, PartialType(CancelServiceDto)) {
  @ApiProperty({ enum: FINAL_LESSON_STATUSES })
  @IsIn(FINAL_LESSON_STATUSES)
  status!: LessonStatus;
}
