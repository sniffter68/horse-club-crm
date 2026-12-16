import { MonthlyClosingService } from './monthly-closing.service';
import { PeriodClosingService } from './period-closing.service';
import { PeriodClosingDto } from './dto/period-closing.dto';
import { ConfirmCashAdjustmentDto, MonthlyClosingDto, MonthlyExpenseDetailsDto, SaveMonthlyReconciliationDto } from './dto/monthly-closing.dto';
import { MonthlyReconciliationService } from './monthly-reconciliation.service';
import { ModuleAccessGuard, RequireModule } from '../auth/module-access.guard';
import { Body, ConflictException, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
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
  constructor(private readonly service: FinanceService, private readonly monthlyClosing: MonthlyClosingService, private readonly periods: PeriodClosingService,
    private readonly reconciliation: MonthlyReconciliationService) {}
  @Get('closed-periods')
  @RequireModule('SCHEDULE')
  @Roles(...Object.values(Role))
  closedPeriods() { return this.monthlyClosing.closedPeriods(); }
  @Get('closing-preview')
  periodPreview(@Query() dto: PeriodClosingDto) { return this.periods.preview(dto); }
  @Post('close-period')
  closePeriod(@Body() dto: PeriodClosingDto, @Req() req: { user: { id: string; email: string } }) {
    if (dto.type === 'MONTH') throw new ConflictException('Для месяца используйте сверку остатков');
    return this.periods.close(dto, req.user);
  }
  @Get('monthly-closing/status')
  closingStatus(@Query() dto: MonthlyClosingDto) { return this.monthlyClosing.status(dto); }
  @Get('monthly-closing/preview')
  closingPreview(@Query() dto: MonthlyClosingDto) { return this.monthlyClosing.status(dto); }
  @Post(['monthly-closing/confirm', 'monthly-closing/close'])
  closeMonth() { throw new ConflictException('Для месяца используйте сверку остатков'); }
  @Get('monthly-reconciliation')
  monthlyReconciliation(@Query() dto: MonthlyClosingDto) { return this.reconciliation.report(dto); }
  @Get('monthly-reconciliation/expenses')
  monthlyExpenses(@Query() dto: MonthlyExpenseDetailsDto) { return this.reconciliation.expenseDetails(dto); }
  @Post('monthly-reconciliation')
  @Roles(Role.OWNER, Role.ADMIN)
  saveMonthlyReconciliation(@Body() dto: SaveMonthlyReconciliationDto, @Req() req: { user: { id: string; email: string } }) {
    return this.reconciliation.save(dto, req.user);
  }
  @Post('monthly-reconciliation/adjust')
  @Roles(Role.OWNER)
  adjustMonthlyBalance(@Body() dto: ConfirmCashAdjustmentDto, @Req() req: { user: { id: string; email: string } }) {
    return this.reconciliation.adjust(dto, req.user);
  }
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
