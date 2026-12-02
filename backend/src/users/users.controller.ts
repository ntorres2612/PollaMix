import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UsePipes,
  ValidationPipe,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UsersService } from './users.service';
import { UpdatePhoneDto } from './dto/update-phone.dto';

type AuthenticatedUser = {
  id: number;
};

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  listRegistered() {
    return this.usersService.listRegistered();
  }

  @Post(':id/deduct-balance')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  deductBalance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const raw = body !== null && typeof body === 'object' && !Array.isArray(body)
      ? (body as { pesos?: unknown }).pesos
      : undefined;
    const pesos = typeof raw === 'number' ? raw : Number(raw);
    return this.usersService.deductPrizeBalance(user.id, Number(id), pesos);
  }

  @Get('me')
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getMe(user.id);
  }

  @UsePipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }))
  @Patch('me/phone')
  updatePhone(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePhoneDto,
  ) {
    return this.usersService.updatePhone(user.id, dto.phone);
  }
}
