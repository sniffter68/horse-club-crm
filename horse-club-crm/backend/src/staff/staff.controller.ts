import { ModuleAccessGuard, RequireModule, RequireAdditionalModule, PersonalModuleAccess } from '../auth/module-access.guard';
import { Body, ConflictException, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthUser } from '../auth/auth.types';
import { DutyDto, StaffQueryDto, CreateShiftDto, PayoutDto, PayrollQueryDto, SavePayrollDto, ShiftQueryDto, StaffProfileDto, UpdateShiftDto, UpdateStaffProfileDto } from './staff.dto';
import { StaffService } from './staff.service';
import { TrainerPayoutService } from './trainer-payout.service';
import { GenerateTrainerStatementDto, PayTrainerSalaryDto, ReconcileTrainerStatementsDto, TrainerStatementQueryDto } from './trainer-payout.dto';

@RequireModule('STAFF_PAYROLL')
@Controller('staff')
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard)
@Roles(Role.OWNER, Role.ADMIN, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER, Role.GROOM, Role.VET, Role.OTHER)
export class StaffController {
  constructor(private readonly service: StaffService) {}
  @Get() profiles(@Query() query: StaffQueryDto, @Req() req: { user: AuthUser }) { return this.service.profiles(req.user, query); }
  @Get('candidates') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  candidates(@Req() req: { user: AuthUser }) { return this.service.candidates(req.user); }
  @Post() @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  createProfile(@Body() dto: StaffProfileDto, @Req() req: { user: AuthUser }) { return this.service.saveProfile(dto, req.user); }
  @Patch(':id') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  updateProfile(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateStaffProfileDto, @Req() req: { user: AuthUser }) { return this.service.saveProfile(dto, req.user, id); }
  @Post(':id/archive') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  archive(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: AuthUser }) { return this.service.archive(id, req.user); }
  @Get('shifts') shifts(@Query() query: ShiftQueryDto, @Req() req: { user: AuthUser }) { return this.service.shifts(query, req.user); }
  @Get(':id/paid-periods')
  paidPeriods(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: AuthUser }) { return this.service.paidPeriods(id, req.user); }
  @Post('shifts') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  createShifts(@Body() dto: CreateShiftDto, @Req() req: { user: AuthUser }) { return this.service.createShifts(dto, req.user); }
  @Patch('shifts/:id') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  updateShift(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateShiftDto, @Req() req: { user: AuthUser }) { return this.service.changeShift(id, dto, req.user); }
  @Delete('shifts/:id') @Roles(Role.ADMIN)
  deleteShift(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: AuthUser }) { return this.service.changeShift(id, null, req.user); }
}

@RequireModule('STAFF_PAYROLL')
@Controller('payroll')
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard)
@Roles(Role.OWNER, Role.ADMIN, Role.MANAGER, Role.TRAINER)
export class PayrollController {
  constructor(private readonly service: StaffService, private readonly statements: TrainerPayoutService) {}
  @Get('statements') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  statementsList(@Query() dto: TrainerStatementQueryDto) { return this.statements.list(dto); }
  @Post('statements/generate') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  generateStatements(@Body() dto: GenerateTrainerStatementDto, @Req() req: { user: AuthUser }) { return this.statements.generate(dto, req.user); }
  @Post('statements/manual-advance') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  manualAdvance() { throw new ConflictException('Оформите выплату в пределах начисленной зарплаты'); }
  @Patch('statements/:id/approve') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  approveStatement(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: AuthUser }) { return this.statements.transition(id, false, req.user); }
  @Patch('statements/:id/pay') @Roles(Role.OWNER, Role.ADMIN)
  @RequireAdditionalModule('CASHBOX', 'FULL')
  payStatement(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: AuthUser }) { return this.statements.transition(id, true, req.user); }
  @Get('trainers/:id/settlement') @Roles(Role.OWNER, Role.ADMIN)
  @RequireAdditionalModule('CASHBOX')
  salaryPreview(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: AuthUser }) { return this.statements.salaryPreview(id, req.user); }
  @Post('trainers/:id/settlement') @Roles(Role.OWNER, Role.ADMIN)
  @RequireAdditionalModule('CASHBOX', 'FULL')
  payTrainerSalary(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: PayTrainerSalaryDto, @Req() req: { user: AuthUser }) {
    return this.statements.paySalary(id, dto, req.user);
  }
  @Get('statements/reconciliation-expenses') @Roles(Role.OWNER)
  @RequireAdditionalModule('CASHBOX')
  reconciliationExpenses(@Query() dto: TrainerStatementQueryDto, @Req() req: { user: AuthUser }) { return this.statements.eligibleExpenses(dto, req.user); }
  @Post('statements/reconcile') @Roles(Role.OWNER)
  @RequireAdditionalModule('CASHBOX', 'FULL')
  reconcileStatements(@Body() dto: ReconcileTrainerStatementsDto, @Req() req: { user: AuthUser }) { return this.statements.reconcile(dto, req.user); }
  @Get('calculations')
  list(@Query() query: ShiftQueryDto, @Req() req: { user: AuthUser }) { return this.service.payrolls(query, req.user); }
  @Post('calculations/:id/reopen') @Roles(Role.ADMIN)
  reopen(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: AuthUser }) { return this.service.reopenPayroll(id, req.user); }
  @Get('me') @Roles(Role.TRAINER, Role.STABLE_WORKER) @PersonalModuleAccess()
  mine(@Query() query: PayrollQueryDto, @Req() req: { user: AuthUser }) { return this.service.calculate(query, req.user); }
  @Get('calculate') calculate(@Query() query: PayrollQueryDto, @Req() req: { user: AuthUser }) { return this.service.calculate(query, req.user); }
  @Post('calculations') @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  save(@Body() dto: SavePayrollDto, @Req() req: { user: AuthUser }) { return this.service.savePayroll(dto, req.user); }
  @Post('payout') @Roles(Role.OWNER, Role.ADMIN)
  @RequireAdditionalModule('CASHBOX', 'FULL')
  payout(@Body() dto: PayoutDto, @Req() req: { user: AuthUser }) { return this.service.payout(dto, req.user); }
}

@RequireModule('STAFF_PAYROLL')
@Controller('shifts')
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard)
@Roles(Role.OWNER, Role.ADMIN, Role.MANAGER, Role.TRAINER, Role.STABLE_WORKER, Role.GROOM, Role.VET, Role.OTHER)
export class ShiftsController {
  constructor(private readonly service: StaffService) {}
  @Get('today') today(@Req() req: { user: AuthUser }) { return this.service.today(req.user); }
  @Post('start') start(@Body() dto: DutyDto, @Req() req: { user: AuthUser }) { return this.service.duty('start', dto.staffId, req.user); }
  @Post('end') end(@Body() dto: DutyDto, @Req() req: { user: AuthUser }) { return this.service.duty('end', dto.staffId, req.user); }
}
