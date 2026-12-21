import { Body, ConflictException, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleAccessGuard, RequireModule } from '../auth/module-access.guard';
import type { AuthUser } from '../auth/auth.types';
import { CashManagementService } from './cash-management.service';
import { CashboxDistributionDto, CashboxTransferDto, ResetCashDto, WithdrawCashDto } from './dto/cash-management.dto';
import { MonthlyClosingDto } from './dto/monthly-closing.dto';

@ApiTags('Cash')
@ApiBearerAuth()
@Controller('cash')
@UseGuards(JwtAuthGuard, ModuleAccessGuard, RolesGuard)
@RequireModule('CASHBOX')
@Roles(Role.ADMIN)
export class CashController {
  constructor(private readonly service: CashManagementService) {}

  @Post('transfer')
  @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  transfer(@Body() dto: CashboxTransferDto, @Req() req: { user: AuthUser }) {
    return this.service.transfer(dto, req.user);
  }

  @Post('initial-distribution')
  @Roles(Role.OWNER, Role.ADMIN)
  distribute(@Body() dto: CashboxDistributionDto, @Req() req: { user: AuthUser }) {
    return this.service.distribute(dto, req.user);
  }

  @Post('reset')
  reset(@Body() dto: ResetCashDto, @Req() req: { user: AuthUser }) {
    return this.service.reset(dto, req.user);
  }

  @Post('withdraw')
  withdraw(@Body() dto: WithdrawCashDto, @Req() req: { user: AuthUser }) {
    return this.service.withdraw(dto, req.user);
  }

  @Get('withdraw')
  withdrawalPreview(@Req() req: { user: AuthUser }) {
    return this.service.withdrawalPreview(req.user);
  }

  @Get('reconciliation')
  reconciliation(@Req() req: { user: AuthUser }) {
    return this.service.reconciliation(req.user);
  }

  @Get('monthly-transfer')
  @Roles(Role.OWNER, Role.ADMIN, Role.MANAGER)
  monthlyTransferStatus(@Query() dto: MonthlyClosingDto) {
    return this.service.monthlyTransferStatus(dto);
  }

  @Post('monthly-transfer')
  @Roles(Role.ADMIN, Role.MANAGER)
  transferMonthlyRevenue() { throw new ConflictException('Используйте операцию «Выдача владельцу»'); }
}
