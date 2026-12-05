import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query,
  Req, Res, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Horse } from '@prisma/client';
import type { Response } from 'express';
import type { AuthRequest } from '../auth/auth.types';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { HorsesQueryDto } from './dto/horses-query.dto';
import { setRefineTotalHeaders } from '../common/refine';
import { CreateHorseDto } from './dto/create-horse.dto';
import { UpdateHorseDto } from './dto/update-horse.dto';
import { HorsesService } from './horses.service';
import { ModuleAccessGuard, RequireModule } from '../auth/module-access.guard';

@ApiTags('Horses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard)
@Controller('horses')
export class HorsesController {
  constructor(private readonly horsesService: HorsesService) {}

  @Get()
  @Roles(Role.ADMIN, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER, Role.VET)
  async findAll(@Query() query: HorsesQueryDto, @Res({ passthrough: true }) res: Response, @Req() req: AuthRequest) {
    const vetOnly = req.user?.role === Role.VET;
    const { data, total } = await this.horsesService.findAll(query, vetOnly);
    setRefineTotalHeaders(res, total);
    return vetOnly ? data.map(({ id, name, breed, healthStatus, quarantineUntil }) => ({ id, name, breed, healthStatus, quarantineUntil })) : data;
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER, Role.VET)
  findOne(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: AuthRequest) {
    return req.user?.role === Role.VET ? this.horsesService.findVetSummary(id) : this.horsesService.findOne(id);
  }

  @Post()
  @RequireModule('STABLES')
  @Roles(Role.ADMIN, Role.MANAGER)
  create(@Body() dto: CreateHorseDto): Promise<Horse> {
    return this.horsesService.create(dto);
  }

  @Patch(':id')
  @RequireModule('STABLES')
  @Roles(Role.ADMIN, Role.MANAGER)
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateHorseDto): Promise<Horse> {
    return this.horsesService.update(id, dto);
  }

  @Delete(':id')
  @RequireModule('STABLES')
  @Roles(Role.ADMIN, Role.MANAGER)
  remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<Horse> {
    return this.horsesService.remove(id);
  }
}
