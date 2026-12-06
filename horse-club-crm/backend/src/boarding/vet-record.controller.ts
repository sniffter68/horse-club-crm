import { ModuleAccessGuard, RequireModule } from '../auth/module-access.guard';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RequirePermission, RoleAccessGuard } from '../auth/role-access.guard';
import { AuthUser } from '../auth/auth.types';
import { VetSpecialistContacts } from '../common/decorators/sanitize-trainer-fields.decorator';
import { BatchVetRecordDto, CreateVetRecordDto, HorseHealthDto, UpdateVetRecordDto, VetRecordQueryDto, VetSummaryQueryDto } from './vet-record.dto';
import { VetRecordService } from './vet-record.service';
import { VetTemplateDto } from './vet-template.dto';

@ApiTags('Veterinary records') @ApiBearerAuth()
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard, RoleAccessGuard) @RequirePermission('healthRead')
@Roles(Role.ADMIN, Role.VET, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER) @RequireModule('VETERINARY')
@Controller('vet')
@VetSpecialistContacts('record')
export class VetRecordController {
  constructor(private readonly service: VetRecordService) {}
  @Get('templates') templates() { return this.service.templates(); }
  @Post('templates') @Roles(Role.ADMIN, Role.MANAGER) @RequirePermission('healthWrite')
  createTemplate(@Body() dto: VetTemplateDto) { return this.service.saveTemplate(dto); }
  @Patch('templates/:id') @Roles(Role.ADMIN, Role.MANAGER) @RequirePermission('healthWrite')
  updateTemplate(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: VetTemplateDto) { return this.service.saveTemplate(dto, id); }
  @Get('records') list(@Query() query: VetRecordQueryDto) { return this.service.list(query); }
  @Get('records/:id') find(@Param('id', new ParseUUIDPipe()) id: string) { return this.service.find(id); }
  @Post('records') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  create(@Body() dto: CreateVetRecordDto, @Req() req: { user: AuthUser }) { return this.service.create(dto, req.user.id); }
  @Post('records/batch') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  batch(@Body() dto: BatchVetRecordDto, @Req() req: { user: AuthUser }) { return this.service.batch(dto, req.user.id); }
  @Patch('records/:id') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateVetRecordDto) { return this.service.update(id, dto); }
  @Delete('records/:id') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  remove(@Param('id', new ParseUUIDPipe()) id: string) { return this.service.remove(id); }
  @Get('summary') summary(@Query() query: VetSummaryQueryDto) {
    return this.service.summary(undefined, query.horseId);
  }
  @Patch('horses/:id/health-status') @Roles(Role.ADMIN, Role.MANAGER, Role.VET) @RequirePermission('healthWrite')
  health(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: HorseHealthDto) { return this.service.health(id, dto); }
  @Get('horses/:id/passport') passport(@Param('id', new ParseUUIDPipe()) id: string) { return this.service.passport(id); }
}
