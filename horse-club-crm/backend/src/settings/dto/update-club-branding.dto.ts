import { ApiProperty } from '@nestjs/swagger';
import { Matches, ValidateIf } from 'class-validator';

export class UpdateClubBrandingDto {
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((_dto, value) => value !== null)
  @Matches(/^\/uploads\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|png|webp)$/, {
    message: 'Сначала загрузите изображение логотипа',
  })
  logoUrl!: string | null;
}
