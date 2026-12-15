import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HorsesController } from './horses.controller';
import { HorsesService } from './horses.service';
import { QuarantineExpirationService } from './quarantine-expiration.service';

@Module({
  imports: [AuthModule],
  controllers: [HorsesController],
  providers: [HorsesService, QuarantineExpirationService],
  exports: [HorsesService],
})
export class HorsesModule {}
