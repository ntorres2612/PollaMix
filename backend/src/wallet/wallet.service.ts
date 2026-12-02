import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { timingSafeEqual } from 'crypto';

import { PrismaService } from '../prisma/prisma.service';
import { TournamentsService } from '../tournaments/tournaments.service';
import { NotificationsService } from '../notifications/notifications.service';
import { isLedgerAmount } from '../tournaments/inscription-amount';
import { pesosFromStoredUsd, stakePesos, storedUsdForDisplayDollars } from '../tournaments/prizes/prize-pesos';
import { OnepayClient, OnepayError, onepaySecret } from './onepay.client';
import { rememberWiseDeposit, WiseClient, WiseError, wiseDepositDetails, wiseToken } from './wise.client';
import { closeAtFromKickoffs } from '../tournaments/prediction-window';
import { planDebit, type PrizeSlice } from './wallet-split';
import { COP_PER_USD, readBankDestination, readOnepayPayout, readUsPayout, walletBankAmountMatches } from './wallet-bank';

const RECHARGE_CAP_CENTS = 10_000;
const AVAILABLE_CAP_CENTS = 50_000;
let bankCatalog: { at: number; banks: Array<{ id: string; name: string }> } | null = null;

type PrizeRow = {
  tournamentId: number;
  entryId: number | null;
  amountCOP: number;
  balanceCOP: number;
};

@Injectable()
export class WalletService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
    private readonly notifications: NotificationsService,
  ) {}

  async activity(userId: number) {
    this.assertEnabled();
    await this.walletRole(userId);
    const [topUps, withdrawals, stakes] = await Promise.all([
      this.prisma.walletTopUp.findMany({
        where: { userId },
        orderBy: { id: 'desc' },
        take: 40,
        select: { id: true, amount: true, status: true, createdAt: true, provider: true },
      }),
      this.prisma.walletWithdrawal.findMany({
        where: { userId },
        orderBy: { id: 'desc' },
        take: 40,
        select: { id: true, amount: true, status: true, createdAt: true, method: true },
      }),
      this.prisma.walletStake.findMany({
        where: { userId },
        orderBy: { id: 'desc' },
        take: 40,
        select: { id: true, amount: true, status: true, createdAt: true },
      }),
    ]);
    const items = [
      ...topUps.map((item) => ({
        id: `recarga-${item.id}`,
        kind: 'RECHARGE' as const,
        amount: item.amount,
        amountPesos: Math.round(pesosFromStoredUsd(item.amount)),
        status: item.status,
        createdAt: item.createdAt,
        detail: item.provider === 'onepay' ? 'Bre-B' : item.provider === 'wise' ? 'Banco de Estados Unidos' : 'Recarga',
      })),
      ...withdrawals.map((item) => ({
        id: `retiro-${item.id}`,
        kind: 'WITHDRAWAL' as const,
        amount: item.amount,
        amountPesos: Math.round(pesosFromStoredUsd(item.amount)),
        status: item.status,
        createdAt: item.createdAt,
        detail: item.method === 'BREB' ? 'Bre-B' : item.method === 'ACH' ? 'Banco de Estados Unidos' : item.method,
      })),
      ...stakes.map((item) => ({
        id: `descuento-${item.id}`,
        kind: 'STAKE' as const,
        amount: item.amount,
        amountPesos: Math.round(pesosFromStoredUsd(item.amount)),
        status: item.status,
        createdAt: item.createdAt,
        detail: 'Descuento para una Polla',
      })),
    ].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
    return { items };
  }

  async summary(userId: number) {
    this.assertEnabled();
    await this.refreshWiseDeposit();
    const role = await this.walletRole(userId);
    if (role === 'ADMIN') return this.adminSummary(userId);
    const prizes = await this.playerPrizes(userId);
    const credit = await this.creditOf(userId);
    const stake = await this.findStakeTarget(userId);
    const available = this.money(this.cents(prizes.balanceCOP) + this.cents(credit));
    const [pendingTopUp, pendingWithdrawal] = await Promise.all([
      this.prisma.walletTopUp.findFirst({
        where: { userId, status: { in: ['PENDING', 'PROCESSING'] } },
        orderBy: { id: 'desc' },
      }),
      this.prisma.walletWithdrawal.findFirst({
        where: { userId, status: { in: ['PENDING', 'PROCESSING'] } },
        orderBy: { id: 'desc' },
      }),
    ]);

    return {
      enabled: true,
      prizeBalance: prizes.balanceCOP,
      credit,
      available,
      inscription: stake?.inscription ?? null,
      tournamentId: stake?.tournamentId ?? null,
      tournamentName: stake?.tournamentName ?? null,
      entryId: stake?.entryId ?? null,
      canStake: stake !== null && this.cents(available) >= this.cents(stake.inscription),
      pendingTopUp: pendingTopUp ? this.topUpView(pendingTopUp) : null,
      pendingWithdrawal: pendingWithdrawal ? this.withdrawalView(pendingWithdrawal) : null,
      ...this.payoutFields(available),
    };
  }

  async recharge(userId: number, amount: number, country: 'CO' | 'US') {
    this.assertEnabled();
    const role = await this.walletRole(userId);
    const collect = this.collectRail(country);
    const manual = collect === 'manual';
    const ledger = amount;
    const amountCents = this.requireCents(ledger);
    if (collect === 'qa' && amountCents > RECHARGE_CAP_CENTS) {
      throw new BadRequestException('En QA puedes recargar hasta $100.00 por vez.');
    }

    const existing = await this.prisma.walletTopUp.findFirst({
      where: { userId, status: 'PENDING' },
      orderBy: { id: 'desc' },
    });
    if (existing) {
      const existingRail = existing.provider === 'onepay' || existing.provider === 'wise'
        ? existing.provider
        : 'qa';
      if (existingRail !== 'qa' && existingRail !== collect) {
        throw new BadRequestException('Cancela la recarga pendiente para probar el otro país.');
      }
      if (!manual && collect === 'qa' && existingRail === 'qa' && this.qaPayoutEnabled()) await this.creditTopUp(existing.id);
      const fresh = await this.prisma.walletTopUp.findUnique({ where: { id: existing.id } });
      const summary = await this.summary(userId);
      return { amount: existing.amount, topUp: this.topUpView(fresh ?? existing), ...summary };
    }

    const available = role === 'ADMIN'
      ? await this.adminAvailableCents(userId)
      : await this.availableCents(userId);
    if (collect === 'qa' && available + amountCents > AVAILABLE_CAP_CENTS) {
      throw new BadRequestException('El saldo no puede pasar de $500.00.');
    }

    const saved = await this.prisma.walletTopUp.create({
      data: {
        userId,
        amount: this.money(amountCents),
        status: 'PENDING',
        provider: collect === 'onepay' ? 'onepay' : null,
      },
    });
    if (collect === 'onepay') {
      await this.openOnepayRecharge(saved.id, this.money(amountCents));
    } else if (!manual && collect === 'qa' && this.qaPayoutEnabled()) {
      await this.creditTopUp(saved.id);
    }
    const fresh = await this.prisma.walletTopUp.findUnique({ where: { id: saved.id } });
    const summary = await this.summary(userId);
    return { amount: saved.amount, topUp: this.topUpView(fresh ?? saved), ...summary };
  }

  async cancelTopUp(userId: number, topUpId: number) {
    this.assertEnabled();
    await this.walletRole(userId);
    const topUp = await this.ownedTopUp(userId, topUpId);
    if (topUp.status !== 'PENDING') {
      throw new BadRequestException('Esa recarga ya no se puede cancelar.');
    }
    await this.prisma.walletTopUp.update({
      where: { id: topUp.id },
      data: { status: 'CANCELLED' },
    });
    return this.summary(userId);
  }

  async verifyTopUp(userId: number, topUpId: number) {
    this.assertEnabled();
    await this.assertPlayer(userId);
    const topUp = await this.ownedTopUp(userId, topUpId);
    if (topUp.status === 'APPROVED') return { approved: true, notified: false };

    const player = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    await this.notifications.notifyWalletReview({
      topUpId: topUp.id,
      playerName: player?.name?.trim() || 'Un jugador',
      amount: topUp.amount,
    });
    return { approved: false, notified: true };
  }

  async applyBankNotice(input: {
    topUpId: number;
    incomingAmount: number;
    allowlisted: boolean;
    authenticated: boolean;
    referenceAlreadyUsed: boolean;
  }) {
    this.assertEnabled();
    if (input.referenceAlreadyUsed) {
      return { status: 'DUPLICADO' as const, reason: 'Ese abono ya se había registrado.' };
    }
    if (!input.authenticated || !input.allowlisted) {
      return {
        status: 'REVISAR' as const,
        reason: 'El aviso trae una recarga, pero el banco no lo firmó.',
      };
    }

    const topUp = await this.prisma.walletTopUp.findUnique({ where: { id: input.topUpId } });
    if (!topUp || topUp.status === 'CANCELLED') {
      return { status: 'REVISAR' as const, reason: 'El código no corresponde a una recarga pendiente.' };
    }
    if (topUp.status === 'APPROVED') {
      return { status: 'DUPLICADO' as const, reason: 'Esa recarga ya estaba acreditada.' };
    }
    if (!walletBankAmountMatches(input.incomingAmount, topUp.amount)) {
      return { status: 'REVISAR' as const, reason: 'El valor que entró no coincide con la recarga.' };
    }

    try {
      await this.creditTopUp(topUp.id);
    } catch {
      return { status: 'DUPLICADO' as const, reason: 'Esa recarga ya estaba acreditada.' };
    }
    return { status: 'ASIGNADO' as const, reason: 'La recarga quedó en el saldo.' };
  }

  async approveTopUp(adminId: number, topUpId: number) {
    this.assertEnabled();
    await this.assertAdmin(adminId);
    await this.creditTopUp(topUpId);
    return { approved: true };
  }

  async withdraw(userId: number, amount: number, destination: Record<string, unknown>) {
    this.assertEnabled();
    const role = await this.walletRole(userId);
    const country = destination.country === 'CO' ? 'CO' : 'US';
    const collect = this.collectRail(country);
    const manual = collect === 'manual';
    const rail = (collect === 'onepay' ? 'onepay' : 'qa') as 'onepay' | 'qa' | 'wise';
    const onepay = rail === 'onepay' ? readOnepayPayout(destination) : null;
    const bank = rail === 'wise' || rail === 'onepay' ? null : readBankDestination(destination);
    const usBank = rail === 'wise' ? readUsPayout(destination) : null;
    if (rail === 'wise' && !usBank) {
      throw new BadRequestException('Escribe el routing, la cuenta, el titular y la dirección del banco en Estados Unidos.');
    }
    if (rail === 'onepay' && !onepay) {
      throw new BadRequestException('Elige Bre-B, Turbo o ACH y completa el destino, el banco, el documento y el titular.');
    }
    if (rail !== 'wise' && rail !== 'onepay' && !bank) {
      throw new BadRequestException('Escribe el medio, la cuenta bancaria y el titular.');
    }
    const amountCents = this.requireCents(amount);
    const open = await this.prisma.walletWithdrawal.findFirst({
      where: { userId, status: { in: ['PENDING', 'PROCESSING'] } },
      select: { id: true },
    });
    if (open) {
      throw new BadRequestException('Ya tienes un retiro pendiente de envío.');
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, userId);
      if (role === 'ADMIN') await this.debitAdmin(tx, userId, amountCents);
      else await this.applyDebit(tx, userId, amountCents, 'WITHDRAW');
      return tx.walletWithdrawal.create({
        data: {
          userId,
          amount: this.money(amountCents),
          method: rail === 'wise' ? 'ACH' : rail === 'onepay' ? onepay!.method : bank!.method,
          account: rail === 'wise' ? `${usBank!.routing} ${usBank!.account}` : rail === 'onepay' ? onepay!.account : bank!.account,
          holder: rail === 'wise' ? usBank!.holder : rail === 'onepay' ? onepay!.holder : bank!.holder,
          provider: manual || rail === 'qa' ? null : rail,
          status: manual || rail === 'qa' ? (manual || !this.qaPayoutEnabled() ? 'PENDING' : 'SENT') : 'PROCESSING',
          sentAt: !manual && rail === 'qa' && this.qaPayoutEnabled() ? new Date() : null,
        },
      });
    });

    if (rail === 'onepay' && onepay) {
      try {
        await this.sendOnepayWithdrawal(saved.id, saved.amount, onepay, userId);
      } catch (error) {
        await this.refundWithdrawal(saved.id);
        throw error;
      }
    }
    if (rail === 'wise' && usBank) {
      try {
        await this.sendWiseWithdrawal(saved.id, saved.amount, usBank);
      } catch (error) {
        await this.refundWithdrawal(saved.id);
        throw error;
      }
    }

    const player = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    const notice = {
      withdrawalId: saved.id,
      playerName: player?.name?.trim() || 'Un jugador',
      amount: saved.amount,
      method: saved.method,
      account: saved.account,
      holder: saved.holder,
    };
    if (manual || rail !== 'qa' || !this.qaPayoutEnabled()) {
      if (manual || rail === 'qa') await this.notifications.notifyWalletWithdrawal(notice);
    } else await this.notifications.notifyWalletPayoutTest(notice);
    const summary = await this.summary(userId);
    return {
      amount: saved.amount,
      withdrawal: this.withdrawalView(saved),
      dispatched: false,
      ...summary,
    };
  }

  async listBankDesk(adminId: number) {
    this.assertEnabled();
    await this.assertAdmin(adminId);
    const [topUps, withdrawals, stakes] = await Promise.all([
      this.prisma.walletTopUp.findMany({
        where: { status: 'PENDING' },
        orderBy: { id: 'asc' },
        include: { user: { select: { name: true } } },
      }),
      this.prisma.walletWithdrawal.findMany({
        where: { status: 'PENDING' },
        orderBy: { id: 'asc' },
        include: { user: { select: { name: true } } },
      }),
      this.prisma.walletStake.findMany({
        where: { status: 'PENDING' },
        orderBy: { id: 'asc' },
        include: {
          user: { select: { name: true } },
        },
      }),
    ]);
    const tournaments = await this.prisma.tournament.findMany({
      where: { id: { in: [...new Set(stakes.map((item) => item.tournamentId))] } },
      select: { id: true, inscription: true, inscriptionCop: true },
    });
    const inscriptionByTournament = new Map(tournaments.map((item) => [item.id, item]));
    const balances = await this.tournaments.prizeBalances(withdrawals.map((item) => item.userId));
    const withdrawalPesos = new Map<number, number>();
    await Promise.all(withdrawals.map(async (item) => {
      const balance = balances.get(item.userId) ?? { pesos: 0, usd: 0 };
      const fromPrize = balance.usd > 0
        ? Math.round((balance.pesos * item.amount) / balance.usd)
        : 0;
      withdrawalPesos.set(
        item.id,
        fromPrize > 0 ? fromPrize : await this.tournaments.withdrawalPesos(item.amount),
      );
    }));

    return {
      topUps: topUps.map((item) => ({
        ...this.topUpView(item),
        amountPesos: pesosFromStoredUsd(item.amount),
        playerName: item.user.name,
      })),
      withdrawals: withdrawals.map((item) => ({
        ...this.withdrawalView(item),
        amountPesos: withdrawalPesos.get(item.id) ?? 0,
        playerName: item.user.name,
      })),
      stakes: stakes.map((item) => {
        const tournament = inscriptionByTournament.get(item.tournamentId);
        return {
          id: item.id,
          amount: item.amount,
          amountPesos: stakePesos(
            item.amount,
            tournament?.inscription ?? 0,
            tournament?.inscriptionCop ?? null,
          ),
          playerName: item.user.name,
        };
      }),
    };
  }

  async markWithdrawalSent(adminId: number, withdrawalId: number) {
    this.assertEnabled();
    await this.assertAdmin(adminId);
    const current = await this.prisma.walletWithdrawal.findUnique({ where: { id: withdrawalId } });
    if (!current || current.status !== 'PENDING') {
      throw new BadRequestException('Ese retiro no está pendiente.');
    }
    await this.prisma.walletWithdrawal.update({
      where: { id: withdrawalId },
      data: { status: 'SENT', sentAt: new Date() },
    });
    return { sent: true };
  }

  async rejectWithdrawal(adminId: number, withdrawalId: number) {
    this.assertEnabled();
    await this.assertAdmin(adminId);
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.walletWithdrawal.findUnique({ where: { id: withdrawalId } });
      if (!current || current.status !== 'PENDING') {
        throw new BadRequestException('Ese retiro no está pendiente.');
      }
      await tx.walletWithdrawal.update({
        where: { id: withdrawalId },
        data: { status: 'REJECTED' },
      });
      await tx.walletMovement.create({
        data: {
          userId: current.userId,
          amount: current.amount,
          kind: 'RELEASE',
        },
      });
    });
    return { rejected: true };
  }

  async requestStake(userId: number, paymentId?: number) {
    this.assertEnabled();
    await this.assertPlayer(userId);
    const payment = await this.pendingStakePayment(userId, paymentId);
    const available = await this.availableCents(userId);
    const prizePesos = await this.tournaments.prizeBalancePesos(userId);
    if (prizePesos <= 0 && available < this.cents(payment.amount)) {
      throw new BadRequestException('El saldo no alcanza para esta inscripción.');
    }

    const existing = await this.prisma.walletStake.findFirst({
      where: { paymentId: payment.id, status: 'PENDING' },
    });
    const stake = existing ?? await this.prisma.walletStake.create({
      data: {
        userId,
        paymentId: payment.id,
        entryId: payment.entryId,
        tournamentId: payment.tournamentId,
        amount: payment.amount,
        status: 'PENDING',
      },
    });
    const player = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    if (this.qaPayoutEnabled()) {
      const admin = await this.prisma.user.findFirst({
        where: { role: 'ADMIN' },
        select: { id: true },
      });
      if (!admin) throw new BadRequestException('En QA no hay administrador para cerrar el pago.');
      const settled = await this.approveStake(admin.id, stake.id);
      return { requested: true, stakeId: stake.id, settled: settled.covered };
    }
    await this.notifications.notifyWalletStake({
      stakeId: stake.id,
      playerName: player?.name?.trim() || 'Un jugador',
      amount: stake.amount,
      tournamentName: payment.tournament.name,
    });
    return { requested: true, stakeId: stake.id, settled: false };
  }

  async approveStake(adminId: number, stakeId: number) {
    this.assertEnabled();
    await this.assertAdmin(adminId);
    if (!Number.isSafeInteger(stakeId) || stakeId <= 0) {
      throw new BadRequestException('El descuento no es válido.');
    }

    const stake = await this.prisma.walletStake.findUnique({ where: { id: stakeId } });
    if (!stake || stake.status !== 'PENDING') {
      throw new BadRequestException('Ese descuento no está pendiente.');
    }

    let covered = true;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "Tournament"
        WHERE id = ${stake.tournamentId}
        FOR UPDATE
      `;
      await this.lockUser(tx, stake.userId);
      const fresh = await tx.walletStake.findUnique({ where: { id: stakeId } });
      if (!fresh || fresh.status !== 'PENDING') {
        throw new BadRequestException('Ese descuento no está pendiente.');
      }

      const payment = await tx.payment.findFirst({
        where: {
          id: fresh.paymentId,
          userId: fresh.userId,
          status: 'PENDING',
          entryId: fresh.entryId,
        },
      });
      if (!payment?.entryId || !payment.participantId) {
        throw new BadRequestException('Ese pago ya no se puede descontar del saldo.');
      }

      let cover: Awaited<ReturnType<TournamentsService['planInscriptionCover']>> | null = null;
      try {
        cover = await this.tournaments.planInscriptionCover(fresh.userId, fresh.tournamentId);
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
      }

      if (cover) {
        for (const payout of cover.payouts) {
          await tx.prizePayout.create({
            data: {
              tournamentId: payout.tournamentId,
              entryId: payout.entryId,
              userId: fresh.userId,
              adminId,
              amountCOP: payout.usd,
            },
          });
        }
      } else {
        await this.applyDebit(tx, fresh.userId, this.cents(fresh.amount), 'STAKE');
      }

      const now = new Date();
      const matchCount = await tx.tournamentMatch.count({
        where: { tournamentId: fresh.tournamentId },
      });
      const predictionCount = await tx.prediction.count({
        where: { entryId: payment.entryId },
      });

      const coveredNow = !cover || cover.fullyCovered;
      covered = coveredNow;
      const appliedPesos = cover && !cover.fullyCovered ? cover.appliedPesos : null;
      await tx.payment.update({
        where: { id: payment.id },
        data: coveredNow
          ? { status: 'APPROVED', method: 'SALDO', paidAt: now }
          : { appliedPesos: appliedPesos ?? 0 },
      });
      if (coveredNow) {
        await tx.pollEntry.update({
          where: { id: payment.entryId },
          data: {
            paid: true,
            ...(matchCount > 0 && predictionCount === matchCount
              ? { predictionsSubmittedAt: now }
              : {}),
          },
        });
        await tx.tournamentParticipant.update({
          where: { id: payment.participantId },
          data: { paid: true },
        });
      }
      await tx.walletStake.update({
        where: { id: fresh.id },
        data: { status: 'APPROVED' },
      });
    });

    return { approved: true, covered };
  }

  private async debit(userId: number, amountCents: number, kind: 'WITHDRAW' | 'STAKE') {
    await this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, userId);
      await this.applyDebit(tx, userId, amountCents, kind);
    });
  }

  private async applyDebit(
    tx: Pick<PrismaService, 'walletMovement' | 'prizePayout'>,
    userId: number,
    amountCents: number,
    kind: 'WITHDRAW' | 'STAKE',
  ) {
    const prizes = await this.playerPrizes(userId);
    const slices: PrizeSlice[] = [];

    for (const prize of prizes.rows) {
      if (prize.entryId === null) continue;
      const paid = await tx.prizePayout.aggregate({
        where: { tournamentId: prize.tournamentId, entryId: prize.entryId },
        _sum: { amountCOP: true },
      });
      const balanceCents = this.cents(prize.amountCOP) - this.cents(paid._sum.amountCOP ?? 0);
      if (balanceCents > 0) {
        slices.push({
          tournamentId: prize.tournamentId,
          entryId: prize.entryId,
          balanceCents,
        });
      }
    }

    const plan = planDebit({
      amountCents,
      creditCents: await this.creditCents(tx, userId),
      prizes: slices,
    });
    if (!plan) {
      throw new BadRequestException(
        'El valor debe ser mayor que cero y no puede superar el saldo disponible.',
      );
    }

    if (plan.fromCreditCents > 0) {
      await tx.walletMovement.create({
        data: {
          userId,
          amount: this.money(-plan.fromCreditCents),
          kind,
        },
      });
    }

    for (const payout of plan.payouts) {
      await tx.prizePayout.create({
        data: {
          tournamentId: payout.tournamentId,
          entryId: payout.entryId,
          userId,
          amountCOP: this.money(payout.cents),
          adminId: userId,
        },
      });
    }
  }

  private async creditTopUp(topUpId: number) {
    await this.prisma.$transaction(async (tx) => {
      const topUp = await tx.walletTopUp.findUnique({ where: { id: topUpId } });
      if (!topUp || topUp.status !== 'PENDING') {
        throw new BadRequestException('Esa recarga no está pendiente.');
      }
      await this.lockUser(tx, topUp.userId);
      const fresh = await tx.walletTopUp.findUnique({ where: { id: topUpId } });
      if (!fresh || fresh.status !== 'PENDING') {
        throw new BadRequestException('Esa recarga no está pendiente.');
      }
      const credited = fresh.provider === 'wise'
        ? storedUsdForDisplayDollars(fresh.amount, COP_PER_USD) || fresh.amount
        : fresh.amount;
      await tx.walletMovement.create({
        data: {
          userId: fresh.userId,
          amount: credited,
          kind: 'RECHARGE',
        },
      });
      await tx.walletTopUp.update({
        where: { id: fresh.id },
        data: { status: 'APPROVED', paidAt: new Date() },
      });
    });
  }

  private async ownedTopUp(userId: number, topUpId: number) {
    if (!Number.isSafeInteger(topUpId) || topUpId <= 0) {
      throw new BadRequestException('La recarga no es válida.');
    }
    const topUp = await this.prisma.walletTopUp.findUnique({ where: { id: topUpId } });
    if (!topUp || topUp.userId !== userId) {
      throw new NotFoundException('La recarga no existe.');
    }
    return topUp;
  }

  private topUpView(topUp: {
    id: number;
    amount: number;
    status: string;
    checkoutQr?: string | null;
    provider?: string | null;
  }) {
    return {
      id: topUp.id,
      amount: topUp.amount,
      status: topUp.status,
      concept: `WR${topUp.id}`,
      qr: topUp.checkoutQr ?? null,
      amountCop: topUp.provider === 'onepay' ? Math.round(pesosFromStoredUsd(topUp.amount)) : null,
      provider: topUp.provider ?? null,
      deposit: topUp.provider === 'wise' ? wiseDepositDetails() : null,
    };
  }

  private withdrawalView(withdrawal: {
    id: number;
    amount: number;
    method: string;
    account: string;
    holder: string;
    status: string;
  }) {
    return {
      id: withdrawal.id,
      amount: withdrawal.amount,
      method: withdrawal.method,
      account: withdrawal.account,
      holder: withdrawal.holder,
      status: withdrawal.status,
    };
  }

  private async movementResult(userId: number, amount: number) {
    const summary = await this.summary(userId);
    return { amount, ...summary };
  }

  private async playerPrizes(userId: number) {
    const prizes = await this.tournaments.getMyPrizes(userId);
    if (prizes.balanceKind !== 'winnings') {
      throw new ForbiddenException('Cada jugador administra su propio saldo desde su cuenta.');
    }

    const rows: PrizeRow[] = prizes.history.flatMap((item) => {
      if (!('balanceCOP' in item) || typeof item.balanceCOP !== 'number') return [];
      return [{
        tournamentId: item.tournamentId,
        entryId: 'entryId' in item && typeof item.entryId === 'number' ? item.entryId : null,
        amountCOP: item.amountCOP,
        balanceCOP: item.balanceCOP,
      }];
    });

    return { balanceCOP: prizes.balanceCOP, rows };
  }

  private async pendingStakePayment(userId: number, paymentId?: number) {
    if (paymentId !== undefined && (!Number.isSafeInteger(paymentId) || paymentId <= 0)) {
      throw new BadRequestException('El pago no es válido.');
    }

    const payment = paymentId
      ? await this.prisma.payment.findFirst({
          where: { id: paymentId, userId, status: 'PENDING' },
          select: {
            id: true,
            amount: true,
            entryId: true,
            tournamentId: true,
            tournament: { select: { name: true } },
          },
        })
      : await this.paymentForOpenEntry(userId);
    if (paymentId && !payment?.entryId) {
      throw new BadRequestException('Ese pago no está pendiente.');
    }
    const target = payment;
    if (!target?.entryId) {
      throw new BadRequestException('Guarda el pronóstico antes de descontar el saldo.');
    }
    return {
      id: target.id,
      amount: target.amount,
      entryId: target.entryId,
      tournamentId: target.tournamentId,
      tournament: target.tournament,
    };
  }

  private async paymentForOpenEntry(userId: number) {
    const target = await this.findStakeTarget(userId);
    if (!target) return null;
    return this.prisma.payment.findFirst({
      where: {
        userId,
        entryId: target.entryId,
        status: 'PENDING',
      },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        amount: true,
        entryId: true,
        tournamentId: true,
        tournament: { select: { name: true } },
      },
    });
  }

  private async availableCents(userId: number) {
    const prizes = await this.playerPrizes(userId);
    const credit = await this.creditOf(userId);
    return this.cents(prizes.balanceCOP) + this.cents(credit);
  }

  private async findStakeTarget(userId: number) {
    const entry = await this.prisma.pollEntry.findFirst({
      where: {
        userId,
        paid: false,
        tournament: {
          active: true,
          prizeClosure: { is: null },
        },
      },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        tournament: {
          select: {
            id: true,
            name: true,
            inscription: true,
            currency: true,
            endsAt: true,
            tournamentMatches: {
              select: { match: { select: { date: true } } },
            },
          },
        },
      },
    });

    if (!entry) return null;

    const closeAt = closeAtFromKickoffs(
      entry.tournament.tournamentMatches.map((row) => row.match.date),
    );
    const now = new Date();
    if (!closeAt || now >= closeAt || now >= entry.tournament.endsAt) return null;
    if (!isLedgerAmount(entry.tournament.inscription) || entry.tournament.inscription <= 0) {
      return null;
    }

    return {
      entryId: entry.id,
      tournamentId: entry.tournament.id,
      tournamentName: entry.tournament.name,
      inscription: entry.tournament.inscription,
      currency: entry.tournament.currency,
    };
  }

  private async creditOf(userId: number) {
    return this.money(await this.creditCents(this.prisma, userId));
  }

  private async creditCents(
    tx: Pick<PrismaService, 'walletMovement'>,
    userId: number,
  ) {
    const rows = await tx.walletMovement.findMany({
      where: { userId },
      select: { amount: true },
    });
    return rows.reduce((sum, row) => sum + this.cents(row.amount), 0);
  }

  private async lockUser(tx: Pick<PrismaService, '$queryRaw'>, userId: number) {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  }

  private qaPayoutEnabled() {
    return process.env.WALLET_QA_PAYOUT === 'true';
  }

  private async openOnepayRecharge(topUpId: number, amountUsd: number) {
    const pesos = Math.round(pesosFromStoredUsd(amountUsd));
    if (pesos < 1000) {
      await this.prisma.walletTopUp.update({
        where: { id: topUpId },
        data: { status: 'CANCELLED' },
      });
      throw new BadRequestException('La recarga mínima por Bre-B es $1.000.');
    }
    try {
      const qr = await new OnepayClient(onepaySecret()).createBrebQr({
        amountCop: pesos,
        externalId: `topup-${topUpId}`,
        title: 'Recarga Total Gol',
      });
      if (qr.amount !== pesos) {
        await this.prisma.walletTopUp.update({
          where: { id: topUpId },
          data: { status: 'CANCELLED', provider: 'onepay', providerRef: qr.id || null },
        });
        const shown = qr.amount === null ? 'sin valor' : qr.amount.toLocaleString('es-CO');
        throw new BadRequestException(
          `OnePay no aceptó el cobro de ${pesos.toLocaleString('es-CO')} pesos. Respondió ${shown}.`,
        );
      }
      const coded = emvAmount(qr.payload);
      await this.prisma.walletTopUp.update({
        where: { id: topUpId },
        data: {
          provider: 'onepay',
          providerRef: qr.id || null,
          checkoutQr: coded === pesos && qr.payload ? qr.payload : null,
        },
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      await this.prisma.walletTopUp.update({
        where: { id: topUpId },
        data: { status: 'CANCELLED' },
      });
      throw new BadRequestException(
        error instanceof OnepayError ? error.message : 'No fue posible abrir el cobro.',
      );
    }
  }

  async banks() {
    this.assertEnabled();
    if (!onepaySecret()) return { banks: [] as Array<{ id: string; name: string }> };
    if (bankCatalog && Date.now() - bankCatalog.at < 10 * 60 * 1000) {
      return { banks: bankCatalog.banks };
    }
    const banks = await new OnepayClient(onepaySecret()).listBanks();
    bankCatalog = { at: Date.now(), banks };
    return { banks };
  }

  private async sendOnepayWithdrawal(
    id: number,
    amountUsd: number,
    payout: NonNullable<ReturnType<typeof readOnepayPayout>>,
    userId: number,
  ) {
    const pesos = Math.round(pesosFromStoredUsd(amountUsd));
    if (pesos < 1000 || pesos > 10_000_000) {
      throw new BadRequestException('El retiro por OnePay va de $1.000 a $10.000.000.');
    }
    const client = new OnepayClient(onepaySecret());
    const cashout = payout.kind === 'BREB'
      ? await client.createBrebCashout({
        key: payout.account,
        amountCop: pesos,
        externalId: `withdrawal-${id}`,
      })
      : await this.sendOnepayBank(client, id, pesos, payout, userId);
    if (cashout.status === 'failed' || cashout.status === 'cancelled') {
      throw new OnepayError('OnePay no pudo enviar el retiro.');
    }
    await this.prisma.walletWithdrawal.update({
      where: { id },
      data: { provider: 'onepay', providerRef: cashout.id || null, method: payout.method },
    });
  }

  private async sendOnepayBank(
    client: OnepayClient,
    id: number,
    pesos: number,
    payout: Extract<NonNullable<ReturnType<typeof readOnepayPayout>>, { kind: 'BANK' }>,
    userId: number,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, phone: true },
    });
    const phone = user?.phone?.trim() ?? '';
    if (!user?.email || !phone.startsWith('+')) {
      throw new BadRequestException('Actualiza tu celular en Mi perfil antes de retirar a un banco.');
    }
    const names = payout.holder.split(' ');
    const firstName = names[0] ?? payout.holder;
    const lastName = names.slice(1).join(' ') || firstName;
    const customerId = await client.createCustomer({
      firstName,
      lastName,
      email: user.email,
      phone,
      documentType: payout.documentType,
      documentNumber: payout.documentNumber,
      externalId: `withdrawal-${id}`,
    });
    if (!customerId) throw new OnepayError('OnePay no registró al titular.');
    const accountId = await client.createAccount({
      customerId,
      bankId: payout.bankId,
      subtype: payout.accountSubtype,
      accountNumber: payout.account,
      externalId: `withdrawal-${id}`,
    });
    if (!accountId) throw new OnepayError('OnePay no registró la cuenta.');
    return client.createCashout({
      customerId,
      accountId,
      amountCop: pesos,
      method: payout.method,
      externalId: `withdrawal-${id}`,
    });
  }

  private async sendWiseWithdrawal(
    id: number,
    amountUsd: number,
    bank: NonNullable<ReturnType<typeof readUsPayout>>,
  ) {
    const pesos = Math.round(pesosFromStoredUsd(amountUsd));
    const realUsd = Math.round((pesos / COP_PER_USD) * 100) / 100;
    if (realUsd < 1) throw new BadRequestException('El retiro mínimo a un banco de Estados Unidos es $1.00.');
    try {
      const sent = await new WiseClient().sendUsd({
        holder: bank.holder,
        routing: bank.routing,
        account: bank.account,
        accountType: bank.accountType === 'SAVINGS' ? 'SAVINGS' : 'CHECKING',
        addressLine: bank.addressLine,
        city: bank.city,
        state: bank.state,
        postCode: bank.postCode,
        amountUsd: realUsd,
        reference: `TG${id}`,
      });
      const done = sent.status === 'COMPLETED' || sent.status === 'outgoing_payment_sent';
      await this.prisma.walletWithdrawal.update({
        where: { id },
        data: {
          provider: 'wise',
          providerRef: sent.id,
          status: done ? 'SENT' : 'PROCESSING',
          sentAt: done ? new Date() : null,
        },
      });
    } catch (error) {
      throw error instanceof WiseError || error instanceof BadRequestException
        ? error instanceof WiseError
          ? new BadRequestException(error.message)
          : error
        : new BadRequestException('No fue posible enviar el retiro por Wise.');
    }
  }

  private async refundWithdrawal(id: number) {
    const current = await this.prisma.walletWithdrawal.findUnique({ where: { id } });
    if (!current) return;
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.walletWithdrawal.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'FAILED' },
      });
      if (changed.count !== 1) return;
      await tx.walletMovement.create({
        data: {
          userId: current.userId,
          amount: current.amount,
          kind: 'REFUND',
        },
      });
    });
  }

  async applyOnepayWebhook(
    headers: Record<string, string | string[] | undefined>,
    body: unknown,
  ) {
    const expected = [
      process.env.ONEPAY_WEBHOOK_TOKEN?.trim() ?? '',
      process.env.ONEPAY_WEBHOOK_SECRET?.trim() ?? '',
    ].filter((value) => value.length > 0);
    if (expected.length === 0) throw new ForbiddenException('OnePay no está configurado.');
    const token = firstHeader(headers, 'x-webhook-token');
    if (!expected.some((value) => sameSecret(token, value))) {
      throw new ForbiddenException('El aviso no es de OnePay.');
    }
    await this.applyOnepayEvent(body);
    return { received: true };
  }

  private async applyOnepayEvent(body: unknown) {
    const root = asRecord(body);
    const event = asRecord(root.event);
    const type = typeof event.type === 'string' ? event.type : '';
    const payment = asRecord(root.payment);
    const charge = asRecord(root.charge);
    const source = asRecord(charge.source);
    const cashout = asRecord(root.cashout);
    const external = firstString(payment.external_id, charge.external_id, source.external_id, cashout.external_id);

    if (type === 'payment.approved' || type === 'charge.paid') {
      const topUpId = localId(external, 'topup-');
      if (!topUpId) return;
      try {
        await this.creditTopUp(topUpId);
      } catch {
        return;
      }
      return;
    }
    if (type === 'payment.rejected' || type === 'payment.expired' || type === 'charge.failed') {
      const topUpId = localId(external, 'topup-');
      if (!topUpId) return;
      await this.prisma.walletTopUp.updateMany({
        where: { id: topUpId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      return;
    }
    if (type === 'cashout.completed') {
      const withdrawalId = localId(external, 'withdrawal-');
      if (!withdrawalId) return;
      await this.prisma.walletWithdrawal.updateMany({
        where: { id: withdrawalId, status: 'PROCESSING' },
        data: { status: 'SENT', sentAt: new Date() },
      });
      return;
    }
    if (type === 'cashout.rejected' || type === 'cashout.cancelled') {
      const withdrawalId = localId(external, 'withdrawal-');
      if (withdrawalId) await this.refundWithdrawal(withdrawalId);
    }
  }

  async applyWiseWebhook(token: string, body: unknown) {
    const expected = process.env.WISE_WEBHOOK_TOKEN?.trim() ?? '';
    if (!wiseToken()) throw new ForbiddenException('Wise no está configurado.');
    if (expected && !sameSecret(token, expected)) {
      throw new ForbiddenException('El aviso no es de Wise.');
    }
    const root = asRecord(body);
    const data = asRecord(root.data);
    const event = typeof root.event_type === 'string' ? root.event_type : '';
    const state = typeof data.current_state === 'string' ? data.current_state : '';
    const resource = asRecord(data.resource);
    const transferId = resource.id === undefined || resource.id === null ? '' : String(resource.id);

    if (event === 'transfers#state-change' && transferId) {
      if (state === 'outgoing_payment_sent') {
        await this.prisma.walletWithdrawal.updateMany({
          where: { provider: 'wise', providerRef: transferId, status: 'PROCESSING' },
          data: { status: 'SENT', sentAt: new Date() },
        });
      }
      if (state === 'cancelled' || state === 'funds_refunded' || state === 'bounced_back') {
        const withdrawal = await this.prisma.walletWithdrawal.findFirst({
          where: { provider: 'wise', providerRef: transferId, status: 'PROCESSING' },
        });
        if (withdrawal) await this.refundWithdrawal(withdrawal.id);
      }
      return { received: true };
    }

    if (event === 'balances#credit') {
      const match = JSON.stringify(body).match(/WR(\d+)/);
      const topUpId = match ? Number(match[1]) : 0;
      const amountField = data.amount;
      const amount = typeof amountField === 'number'
        ? amountField
        : amountField && typeof amountField === 'object' && typeof (amountField as { value?: unknown }).value === 'number'
          ? (amountField as { value: number }).value
          : Number(amountField);
      if (!topUpId || !Number.isFinite(amount)) return { received: true };
      const topUp = await this.prisma.walletTopUp.findUnique({ where: { id: topUpId } });
      if (topUp?.status === 'PENDING' && Math.round(topUp.amount * 100) === Math.round(amount * 100)) {
        try {
          await this.creditTopUp(topUp.id);
        } catch {
          return { received: true };
        }
      }
    }
    return { received: true };
  }

  private async refreshWiseDeposit() {
    if (!wiseToken()) return;
    if (wiseDepositDetails().account && wiseDepositDetails().routing) return;
    try {
      rememberWiseDeposit(await new WiseClient().usdDeposit());
    } catch {
      return;
    }
  }

  private collectRail(country: 'CO' | 'US'): 'onepay' | 'qa' | 'manual' {
    if (country === 'CO' && onepaySecret()) return 'onepay';
    if (country === 'CO' && this.qaPayoutEnabled()) return 'qa';
    return 'manual';
  }

  private payoutFields(available: number) {
    const selfService = process.env.WALLET_SELF_SERVICE === 'true';
    if (!onepaySecret() && !wiseToken() && !this.qaPayoutEnabled() && !selfService) return {};
    const co = onepaySecret() ? 'onepay' as const : this.qaPayoutEnabled() ? 'qa' as const : 'manual' as const;
    return {
      payout: co === 'onepay' ? 'onepay' as const : wiseToken() ? 'wise' as const : co,
      rails: {
        co,
        us: 'manual' as const,
      },
      collect: {
        co,
        us: 'manual' as const,
      },
      availablePesos: pesosFromStoredUsd(available),
    };
  }

  private async adminSummary(userId: number) {
    const available = this.money(await this.adminAvailableCents(userId));
    const prizes = await this.tournaments.getMyPrizes(userId);
    const profit = prizes.balanceKind === 'profit' ? prizes.balanceCOP : 0;
    const [pendingTopUp, pendingWithdrawal] = await Promise.all([
      this.prisma.walletTopUp.findFirst({
        where: { userId, status: { in: ['PENDING', 'PROCESSING'] } },
        orderBy: { id: 'desc' },
      }),
      this.prisma.walletWithdrawal.findFirst({
        where: { userId, status: { in: ['PENDING', 'PROCESSING'] } },
        orderBy: { id: 'desc' },
      }),
    ]);
    return {
      enabled: true,
      prizeBalance: profit,
      credit: await this.creditOf(userId),
      available,
      inscription: null,
      tournamentId: null,
      tournamentName: null,
      entryId: null,
      canStake: false,
      pendingTopUp: pendingTopUp ? this.topUpView(pendingTopUp) : null,
      pendingWithdrawal: pendingWithdrawal ? this.withdrawalView(pendingWithdrawal) : null,
      ...this.payoutFields(available),
    };
  }

  private async adminAvailableCents(userId: number) {
    const prizes = await this.tournaments.getMyPrizes(userId);
    const profit = prizes.balanceKind === 'profit' ? this.cents(prizes.balanceCOP) : 0;
    return Math.max(0, profit + await this.creditCents(this.prisma, userId));
  }

  private async debitAdmin(
    tx: Pick<PrismaService, 'walletMovement'>,
    userId: number,
    amountCents: number,
  ) {
    const available = await this.adminAvailableCents(userId);
    if (amountCents > available) {
      throw new BadRequestException(
        'El valor debe ser mayor que cero y no puede superar el saldo disponible.',
      );
    }
    await tx.walletMovement.create({
      data: {
        userId,
        amount: this.money(-amountCents),
        kind: 'WITHDRAW',
      },
    });
  }

  private async walletRole(userId: number) {
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new BadRequestException('Usuario inválido.');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado.');
    if (user.role === 'PLAYER') return 'PLAYER' as const;
    if (user.role === 'ADMIN' && (this.qaPayoutEnabled() || Boolean(onepaySecret()) || Boolean(wiseToken()) || process.env.WALLET_SELF_SERVICE === 'true')) {
      return 'ADMIN' as const;
    }
    throw new ForbiddenException('Cada jugador administra su propio saldo desde su cuenta.');
  }

  private async assertAdmin(userId: number) {
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new BadRequestException('Usuario inválido.');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user || user.role !== 'ADMIN') {
      throw new ForbiddenException('Solo el administrador confirma el movimiento bancario.');
    }
  }

  private async assertPlayer(userId: number) {
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new BadRequestException('Usuario inválido.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado.');
    if (user.role !== 'PLAYER') {
      throw new ForbiddenException('Cada jugador administra su propio saldo desde su cuenta.');
    }
  }

  private assertEnabled() {
    if (onepaySecret() || wiseToken()) return;
    if (process.env.WALLET_SELF_SERVICE !== 'true') {
      throw new ForbiddenException('Esta operación solo está disponible en QA.');
    }
  }

  private requireCents(amount: number) {
    if (!isLedgerAmount(amount) || amount <= 0) {
      throw new BadRequestException('Escribe un valor mayor que cero.');
    }
    return this.cents(amount);
  }

  private cents(amount: number) {
    return Math.round(amount * 100);
  }

  private money(cents: number) {
    return cents / 100;
  }
}

function emvAmount(payload: string) {
  let index = 0;
  while (index + 4 <= payload.length) {
    const tag = payload.slice(index, index + 2);
    const length = Number(payload.slice(index + 2, index + 4));
    if (!Number.isInteger(length) || length < 0 || index + 4 + length > payload.length) return null;
    const value = payload.slice(index + 4, index + 4 + length);
    if (tag === '54') {
      const amount = Number(value);
      return Number.isFinite(amount) ? Math.round(amount) : null;
    }
    index += 4 + length;
  }
  return null;
}

function asRecord(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function localId(external: string, prefix: string) {
  if (!external.startsWith(prefix)) return 0;
  const id = Number(external.slice(prefix.length));
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

function firstHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
) {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
}

function sameSecret(received: string, expected: string) {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}
