import { WebsiteModule } from './website/website.module';
import { DemoModule } from './demo/demo.module';
import { PublicModule } from './public/public.module';
import { WorkspaceModule } from './workspace/workspace.module';
import { TelegramBotModule } from './modules/telegram-bot/telegram-bot.module';
import { StaffModule } from './staff/staff.module';
import { UploadModule } from './upload/upload.module';
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { BookingsModule } from './bookings/bookings.module';
import { BoardingModule } from './boarding/boarding.module';
import { LeadsModule } from './leads/leads.module';
import { VkBotModule } from './vk-bot/vk-bot.module';
import { AuthModule } from './auth/auth.module';
import { ClientsModule } from './clients/clients.module';
import { CommonModule } from './common/common.module';
import { HealthModule } from './health/health.module';
import { HorseHealthLogsModule } from './horse-health-logs/horse-health-logs.module';
import { HorsesModule } from './horses/horses.module';
import { LessonsModule } from './lessons/lessons.module';
import { MembershipsModule } from './memberships/memberships.module';
import { PaymentsModule } from './payments/payments.module';
import { CashboxModule } from './cashbox/cashbox.module';
import { PrismaModule } from './prisma/prisma.module';
import { PricingPlansModule } from './pricing-plans/pricing-plans.module';
import { ArenasModule } from './arenas/arenas.module';
import { BoardingContractsModule } from './boarding-contracts/boarding-contracts.module';
import { ServicesModule } from './services/services.module';
import { SettingsModule } from './settings/settings.module';
import { StallsModule } from './stalls/stalls.module';
import { TrainersModule } from './trainers/trainers.module';
import { UsersModule } from './users/users.module';
import { DashboardModule } from './dashboard/dashboard.module';

@Module({
  imports: [
    DemoModule,
    WorkspaceModule,
    ScheduleModule.forRoot(),
    StaffModule,
    UploadModule,
    BookingsModule,
    BoardingModule,
    LeadsModule,
    PublicModule, WebsiteModule,
    TelegramBotModule,
    VkBotModule,
    PrismaModule,
    CommonModule,
    HealthModule,
    HorseHealthLogsModule,
    AuthModule,
    LessonsModule,
    MembershipsModule,
    PaymentsModule,
    CashboxModule,
    PricingPlansModule,
    ArenasModule,
    BoardingContractsModule,
    StallsModule,
    SettingsModule,
    ClientsModule,
    HorsesModule,
    TrainersModule,
    ServicesModule,
    UsersModule,
    DashboardModule,
  ],
})
export class AppModule {}
