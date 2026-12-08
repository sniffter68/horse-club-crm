import { UpdatePaymentMethodsDto } from './dto/update-payment-methods.dto';
import { ModuleAccessGuard, RequireModule } from '../auth/module-access.guard';
import { UpdateNotificationsDto } from './dto/update-notifications.dto';
import { ModuleAccessService } from './module-access.service';
import { ToggleModuleDto, UpdateModulePermissionsDto } from './dto/module-settings.dto';
import { Body, Controller, Get, Param, ParseEnumPipe, Patch, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UpdateClubScheduleDto } from './dto/update-club-schedule.dto';
import { SettingsService } from './settings.service';
import { RoleAccessService } from '../auth/role-access.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { UpdateRoleAccessDto } from './dto/update-role-access.dto';
import { UpdateStallRiskDto } from './dto/update-stall-risk.dto';
import { UpdateClubBrandingDto } from './dto/update-club-branding.dto';

@ApiTags('Settings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService, private readonly access: RoleAccessService, private readonly modules: ModuleAccessService) {}

  @Get('payment-methods')
  getPaymentMethods() { return this.settingsService.getPaymentMethods(); }

  @Patch('payment-methods')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('CASHBOX')
  @Roles(Role.ADMIN, Role.MANAGER)
  updatePaymentMethods(@Body() dto: UpdatePaymentMethodsDto) { return this.settingsService.updatePaymentMethods(dto); }

  @Get('stall-risk')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('STABLES')
  getStallRisk() { return this.settingsService.getStallRisk(); }

  @Patch('stall-risk')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('STABLES')
  @Roles(Role.ADMIN, Role.MANAGER)
  updateStallRisk(@Body() dto: UpdateStallRiskDto) { return this.settingsService.updateStallRisk(dto); }

  @Get('club-branding')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('VETERINARY')
  getClubBranding() { return this.settingsService.getClubBranding(); }

  @Get('club-branding/manage')
  @Roles(Role.ADMIN)
  getClubBrandingForManagement() { return this.settingsService.getClubBranding(); }

  @Patch('club-branding')
  @Roles(Role.ADMIN)
  updateClubBranding(@Body() dto: UpdateClubBrandingDto) { return this.settingsService.updateClubBranding(dto); }

  @Get('modules')
  @Roles(Role.ADMIN, Role.MANAGER)
  moduleSettings() { return this.modules.list(); }

  @Patch('modules/toggle')
  @Roles(Role.ADMIN)
  toggleModule(@Body() dto: ToggleModuleDto) { return this.modules.toggle(dto.module, dto.isEnabled); }

  @Put('modules/permissions')
  @Roles(Role.ADMIN)
  modulePermissions(@Body() dto: UpdateModulePermissionsDto) { return this.modules.updatePermissions(dto.permissions); }

  @Get('my-permissions')
  async myPermissions(@CurrentUser() user: AuthUser) { return { role: user.role, modules: await this.modules.forRole(user.role) }; }

  @Get('access/me')
  @Roles(Role.ADMIN, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER, Role.GROOM, Role.VET, Role.OTHER)
  async currentAccess(@CurrentUser() user: AuthUser) {
    return { userId: user.id, trainerId: user.trainerId ?? null, role: user.role, permissions: await this.access.permissions(user.role) };
  }

  @Get('role-access')
  @Roles(Role.ADMIN)
  roles() { return this.access.list(); }

  @Patch('role-access/:role')
  @Roles(Role.ADMIN)
  updateAccess(@Param('role', new ParseEnumPipe(Role)) role: Role, @Body() dto: UpdateRoleAccessDto) { return this.access.update(role, dto); }

  @Get('club-schedule')
  @Roles(Role.ADMIN, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER, Role.GROOM, Role.VET, Role.OTHER)
  @ApiOkResponse({ description: 'Глобальный график работы клуба.' })
  getSchedule() {
    return this.settingsService.getSchedule();
  }

  @Patch('club-schedule')
  @RequireModule('SCHEDULE')
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiOkResponse({ description: 'График работы клуба обновлён.' })
  updateSchedule(@Body() dto: UpdateClubScheduleDto) {
    return this.settingsService.updateSchedule(dto);
  }
  @Get('notifications')
  @Roles(Role.ADMIN, Role.MANAGER)
  @RequireModule('SCHEDULE')
  getNotifications() { return this.settingsService.getNotifications(); }

  @Patch('notifications')
  @Roles(Role.ADMIN, Role.MANAGER)
  @RequireModule('SCHEDULE')
  updateNotifications(@Body() dto: UpdateNotificationsDto) { return this.settingsService.updateNotifications(dto); }

  @Get('notification-recipients')
  @Roles(Role.ADMIN, Role.MANAGER)
  @RequireModule('SCHEDULE')
  notificationRecipients() { return this.settingsService.notificationRecipients(); }

}
