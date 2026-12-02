import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { WalletService } from './wallet.service';

@Controller('wallet')
@UseGuards(JwtAuthGuard)
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  summary(@CurrentUser() user: { id: number }) {
    return this.wallet.summary(user.id);
  }

  @Get('activity')
  activity(@CurrentUser() user: { id: number }) {
    return this.wallet.activity(user.id);
  }

  @Get('banks')
  banks() {
    return this.wallet.banks();
  }

  @Post('withdraw')
  withdraw(@CurrentUser() user: { id: number }, @Body() body: unknown) {
    return this.wallet.withdraw(user.id, this.amount(body), this.object(body));
  }

  @Post('recharge')
  recharge(@CurrentUser() user: { id: number }, @Body() body: unknown) {
    const country = this.object(body).country === 'CO' ? 'CO' : 'US';
    return this.wallet.recharge(user.id, this.amount(body), country);
  }

  @Post('topups/:id/cancel')
  cancelTopUp(@CurrentUser() user: { id: number }, @Param('id') id: string) {
    return this.wallet.cancelTopUp(user.id, Number(id));
  }

  @Get('desk')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  desk(@CurrentUser() user: { id: number }) {
    return this.wallet.listBankDesk(user.id);
  }

  @Post('topups/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  approveTopUp(@CurrentUser() user: { id: number }, @Param('id') id: string) {
    return this.wallet.approveTopUp(user.id, Number(id));
  }

  @Post('withdrawals/:id/sent')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  markSent(@CurrentUser() user: { id: number }, @Param('id') id: string) {
    return this.wallet.markWithdrawalSent(user.id, Number(id));
  }

  @Post('withdrawals/:id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  reject(@CurrentUser() user: { id: number }, @Param('id') id: string) {
    return this.wallet.rejectWithdrawal(user.id, Number(id));
  }

  @Post('stake')
  stake(@CurrentUser() user: { id: number }, @Body() body: unknown) {
    const paymentId = this.object(body).paymentId;
    return this.wallet.requestStake(
      user.id,
      typeof paymentId === 'number' ? paymentId : undefined,
    );
  }

  @Post('stakes/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  approveStake(@CurrentUser() user: { id: number }, @Param('id') id: string) {
    return this.wallet.approveStake(user.id, Number(id));
  }

  private object(body: unknown) {
    return body !== null && typeof body === 'object' && !Array.isArray(body)
      ? body as Record<string, unknown>
      : {};
  }

  private amount(body: unknown) {
    const value = this.object(body).amount;
    return typeof value === 'number' ? value : Number(value);
  }
}
