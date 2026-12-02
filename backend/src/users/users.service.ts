import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TournamentsService } from '../tournaments/tournaments.service';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
  ) {}

  private readonly safeFields = {
    id: true,
    name: true,
    email: true,
    phone: true,
    role: true,
    rulesAcceptedAt: true,
    rulesVersion: true,
  } as const;

  async listRegistered() {
    const users = await this.prisma.user.findMany({
      where: { role: 'PLAYER' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        createdAt: true,
        participants: {
          select: {
            tournament: {
              select: { id: true, name: true },
            },
          },
        },
      },
    });

    const balances = await this.tournaments.prizeBalances(users.map((user) => user.id));
    const withdrawals = await this.prisma.walletWithdrawal.findMany({
      where: {
        status: 'PENDING',
        userId: { in: users.map((user) => user.id) },
      },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        userId: true,
        amount: true,
        method: true,
        account: true,
        holder: true,
        status: true,
      },
    });
    const pending = new Map<number, (typeof withdrawals)[number]>();
    for (const withdrawal of withdrawals) {
      if (!pending.has(withdrawal.userId)) pending.set(withdrawal.userId, withdrawal);
    }

    const amountPesos = new Map<number, number>();
    await Promise.all([...pending.values()].map(async (withdrawal) => {
      const balance = balances.get(withdrawal.userId) ?? { pesos: 0, usd: 0 };
      const fromPrize = balance.usd > 0
        ? Math.round((balance.pesos * withdrawal.amount) / balance.usd)
        : 0;
      amountPesos.set(
        withdrawal.id,
        fromPrize > 0 ? fromPrize : await this.tournaments.withdrawalPesos(withdrawal.amount),
      );
    }));

    return users.map((user) => {
      const balance = balances.get(user.id) ?? { pesos: 0, usd: 0 };
      const withdrawal = pending.get(user.id) ?? null;
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        createdAt: user.createdAt,
        tournaments: user.participants.map((entry) => entry.tournament),
        prizeBalancePesos: balance.pesos,
        withdrawal: withdrawal
          ? {
              id: withdrawal.id,
              amount: withdrawal.amount,
              amountPesos: amountPesos.get(withdrawal.id) ?? 0,
              method: withdrawal.method,
              account: withdrawal.account,
              holder: withdrawal.holder,
              status: withdrawal.status,
            }
          : null,
      };
    });
  }

  async deductPrizeBalance(adminId: number, playerId: number, pesos: number) {
    if (!Number.isSafeInteger(adminId) || adminId <= 0 || !Number.isSafeInteger(playerId) || playerId <= 0) {
      throw new BadRequestException('El jugador no es válido.');
    }

    const [admin, player] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: adminId }, select: { role: true } }),
      this.prisma.user.findUnique({ where: { id: playerId }, select: { role: true } }),
    ]);
    if (!admin || admin.role !== 'ADMIN') {
      throw new ForbiddenException('Solo el administrador descuenta el saldo.');
    }
    if (!player || player.role !== 'PLAYER') {
      throw new NotFoundException('Jugador no encontrado.');
    }

    return this.tournaments.deductPlayerPrizes(adminId, playerId, pesos);
  }

  async getMe(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: this.safeFields,
    });

    if (!user) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    return user;
  }

  async updatePhone(userId: number, phone: string) {
    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: { phone },
        select: this.safeFields,
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Usuario no encontrado.');
      }

      throw error;
    }
  }
}
