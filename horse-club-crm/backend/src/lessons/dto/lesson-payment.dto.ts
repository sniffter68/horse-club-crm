import { acceptedPaymentMethods } from '../../payments/payment-channels';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsUUID, Max, Min, ValidateNested } from 'class-validator';
import { PaymentMethod } from '@prisma/client';

export class LessonPriceDto {
  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  cost?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  prepaymentAmount?: number;

  @ApiPropertyOptional({ enum: [...acceptedPaymentMethods] })
  @Transform(({ value }) => value === '' ? undefined : value)
  @IsOptional()
  @IsIn([...acceptedPaymentMethods])
  prepaymentMethod?: PaymentMethod;
}

class LessonMembershipReplacementDto {
  @IsUUID()
  bookingId!: string;

  @IsUUID()
  membershipId!: string;
}

export class CompleteLessonDto {
  @ApiPropertyOptional({ type: [LessonMembershipReplacementDto] })
  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  @ArrayUnique((item?: LessonMembershipReplacementDto) => typeof item?.bookingId === 'string' ? item.bookingId.toLowerCase() : undefined)
  @ValidateNested({ each: true })
  @Type(() => LessonMembershipReplacementDto)
  membershipReplacements?: LessonMembershipReplacementDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  payRemaining?: boolean;

  @ApiPropertyOptional({ enum: [...acceptedPaymentMethods] })
  @Transform(({ value }) => value === '' ? undefined : value)
  @IsOptional()
  @IsIn([...acceptedPaymentMethods])
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  customAmount?: number;
}
