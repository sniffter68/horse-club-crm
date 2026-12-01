import { MonthlyClosingService } from './monthly-closing.service';
import { PeriodClosingService } from './period-closing.service';
import { PeriodClosingDto } from './dto/period-closing.dto';
import { ConfirmMonthlyClosingDto, MonthlyClosingDto } from './dto/monthly-closing.dto';
import { ModuleAccessGuard, RequireModule } from '../auth/module-access.guard';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateExpenseDto, ExpenseQueryDto, UpdateExpenseDto } from './dto/expense.dto';
import { CashJournalQueryDto, CashSummaryQueryDto } from './dto/cash-desk.dto';
import { FinanceService } from './finance.service';

@ApiTags('Finance')
@ApiBearerAuth()
@RequireModule('CASHBOX')
@Controller('finance')
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard)
@Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
export class FinanceController {
  constructor(private readonly service: FinanceService, private readonly monthlyClosing: MonthlyClosingService, private readonly periods: PeriodClosingService) {}
  @Get('closed-periods')
  @RequireModule('SCHEDULE')
  @Roles(...Object.values(Role))
  closedPeriods() { return this.monthlyClosing.closedPeriods(); }
  @Get('closing-preview')
  periodPreview(@Query() dto: PeriodClosingDto) { return this.periods.preview(dto); }
  @Post('close-period')
  closePeriod(@Body() dto: PeriodClosingDto, @Req() req: { user: { id: string; email: string } }) { return this.periods.close(dto, req.user); }
  @Get('monthly-closing/status')
  closingStatus(@Query() dto: MonthlyClosingDto) { return this.monthlyClosing.status(dto); }
  @Get('monthly-closing/preview')
  closingPreview(@Query() dto: MonthlyClosingDto) { return this.monthlyClosing.status(dto); }
  @Post('monthly-closing/confirm')
  @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  confirmMonth(@Body() dto: ConfirmMonthlyClosingDto, @Req() req: { user: { id: string } }) { return this.monthlyClosing.close(dto, req.user.id); }
  @Post('monthly-closing/close')
  @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  closeMonth(@Body() dto: ConfirmMonthlyClosingDto, @Req() req: { user: { id: string } }) { return this.monthlyClosing.close(dto, req.user.id); }
  @Post('expenses')
  create(@Body() dto: CreateExpenseDto, @Req() req: { user: { id: string; role: Role } }) { return this.service.create(dto, req.user.id, req.user.role); }
  @Patch('expenses/:id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateExpenseDto, @Req() req: { user: { id: string; role: Role; email: string } }) { return this.service.update(id, dto, req.user); }
  @Get('expenses')
  list(@Query() query: ExpenseQueryDto) { return this.service.list(query); }
  @Delete('expenses/:id')
  @Roles(Role.ADMIN)
  cancel(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: { id: string; role: Role } }) { return this.service.cancel(id, req.user); }
  @Get('summary')
  summary(@Query() query: CashSummaryQueryDto) { return this.service.summary(query); }
  @Get('journal')
  journal(@Query() query: CashJournalQueryDto) { return this.service.journal(query); }
}
