import { Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, Role } from '@prisma/client';
import type { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleAccessGuard, RequireModule } from '../auth/module-access.guard';
import { RequirePermission, RoleAccessGuard } from '../auth/role-access.guard';
import { VetSpecialistContacts } from '../common/decorators/sanitize-trainer-fields.decorator';
import { parseRefineQuery, setRefineTotalHeaders } from '../common/refine';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateVetMedicationCatalogDto, UpdateVetProcedureCatalogDto, UpdateVetSpecialistDto, VetCatalogQueryDto, VetMedicationCatalogDto, VetProcedureCatalogDto, VetSpecialistDto } from './vet-catalog.dto';
import { catalogRecordType } from './vet-procedure';

function catalogError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') throw new NotFoundException('Запись справочника не найдена');
    if (error.code === 'P2002') throw new ConflictException('Такая запись уже есть в справочнике');
    if (error.code === 'P2003') throw new ConflictException('Запись используется в ветжурнале. Её можно отключить в справочнике.');
  }
  throw error;
}

function catalogQuery(query: VetCatalogQueryDto, extra: string) {
  const { skip, take, sort, order, search } = parseRefineQuery(query, ['name', 'category', extra]);
  return {
    skip, take, orderBy: [{ [sort]: order }, { id: 'asc' }] as const,
    isActive: query.active === undefined ? undefined : query.active === 'true',
    search: search ? { contains: search, mode: 'insensitive' as const } : undefined,
  };
}

@ApiTags('Veterinary catalogs') @ApiBearerAuth()
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard, RoleAccessGuard)
@Roles(Role.ADMIN, Role.VET, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER)
@RequireModule('VETERINARY') @RequirePermission('healthRead') @Controller('vet')
export class VetCatalogController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('procedures')
  async procedures(@Query() query: VetCatalogQueryDto, @Res({ passthrough: true }) res: Response) {
    const { isActive, search, orderBy, skip, take } = catalogQuery(query, 'code');
    const where = { isActive, OR: search ? [{ name: search }, { category: search }, { code: search }] : undefined };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.vetProcedure.findMany({ where, orderBy: [...orderBy], skip, take }),
      this.prisma.vetProcedure.count({ where }),
    ]);
    setRefineTotalHeaders(res, total);
    return data.map(item => ({ ...item, recordType: catalogRecordType(item.code) }));
  }

  @Get('procedures/:id')
  procedure(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.prisma.vetProcedure.findUniqueOrThrow({ where: { id } }).catch(catalogError);
  }

  @Post('procedures') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  createProcedure(@Body() data: VetProcedureCatalogDto) {
    return this.prisma.vetProcedure.create({ data }).catch(catalogError);
  }

  @Patch('procedures/:id') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  updateProcedure(@Param('id', new ParseUUIDPipe()) id: string, @Body() data: UpdateVetProcedureCatalogDto) {
    return this.prisma.vetProcedure.update({ where: { id }, data }).catch(catalogError);
  }

  @Delete('procedures/:id') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  deleteProcedure(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.prisma.vetProcedure.delete({ where: { id } }).catch(catalogError);
  }

  @Get('medications')
  async medications(@Query() query: VetCatalogQueryDto, @Res({ passthrough: true }) res: Response) {
    const { isActive, search, orderBy, skip, take } = catalogQuery(query, 'dopingStatus');
    const where = { isActive, OR: search ? [{ name: search }, { category: search }, { tradeNames: search }] : undefined };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.vetMedication.findMany({ where, orderBy: [...orderBy], skip, take }),
      this.prisma.vetMedication.count({ where }),
    ]);
    setRefineTotalHeaders(res, total);
    return data;
  }

  @Get('medications/:id')
  medication(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.prisma.vetMedication.findUniqueOrThrow({ where: { id } }).catch(catalogError);
  }

  @Post('medications') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  createMedication(@Body() data: VetMedicationCatalogDto) {
    return this.prisma.vetMedication.create({ data }).catch(catalogError);
  }

  @Patch('medications/:id') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  updateMedication(@Param('id', new ParseUUIDPipe()) id: string, @Body() data: UpdateVetMedicationCatalogDto) {
    return this.prisma.vetMedication.update({ where: { id }, data }).catch(catalogError);
  }

  @Delete('medications/:id') @Roles(Role.ADMIN, Role.VET) @RequirePermission('healthWrite')
  deleteMedication(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.prisma.vetMedication.delete({ where: { id } }).catch(catalogError);
  }
}

@ApiTags('Veterinary specialists') @ApiBearerAuth()
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard, RoleAccessGuard)
@RequireModule('VETERINARY') @RequirePermission('healthRead') @Controller('vet-specialists')
@VetSpecialistContacts('catalog')
export class VetSpecialistController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query() query: VetCatalogQueryDto, @Res({ passthrough: true }) res: Response) {
    const { skip, take, sort, order, search } = parseRefineQuery(query, ['name', 'role']);
    const where: Prisma.VetSpecialistWhereInput = {
      isActive: query.active === undefined ? undefined : query.active === 'true',
      name: search ? { contains: search, mode: 'insensitive' } : undefined,
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.vetSpecialist.findMany({ where, orderBy: [{ [sort]: order }, { id: 'asc' }], skip, take }),
      this.prisma.vetSpecialist.count({ where }),
    ]);
    setRefineTotalHeaders(res, total);
    return data;
  }

  @Get(':id')
  find(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.prisma.vetSpecialist.findUniqueOrThrow({ where: { id } }).catch(catalogError);
  }

  @Post() @Roles(Role.ADMIN, Role.OWNER, Role.VET) @RequirePermission('healthWrite')
  create(@Body() data: VetSpecialistDto) {
    return this.prisma.vetSpecialist.create({ data }).catch(catalogError);
  }

  @Patch(':id') @Roles(Role.ADMIN, Role.OWNER, Role.VET) @RequirePermission('healthWrite')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() data: UpdateVetSpecialistDto) {
    return this.prisma.vetSpecialist.update({ where: { id }, data }).catch(catalogError);
  }

  @Delete(':id') @Roles(Role.ADMIN, Role.OWNER, Role.VET) @RequirePermission('healthWrite')
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.prisma.vetSpecialist.delete({ where: { id } }).catch(catalogError);
  }
}
