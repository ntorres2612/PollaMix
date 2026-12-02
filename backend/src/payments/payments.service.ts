
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { randomUUID } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { inscriptionIsValid } from '../tournaments/inscription-amount';
import { closeAtFromKickoffs } from '../tournaments/prediction-window';

import { CreatePaymentDto } from './dto/create-payment.dto';
import { UpdatePaymentStatusDto } from './dto/update-payment-status.dto';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(userId: number, dto: CreatePaymentDto) {
    return this.prisma.$transaction(async (tx) => {
      const tournament = await tx.tournament.findUnique({
        where: {
          id: dto.tournamentId,
        },
      });

      if (!tournament) {
        throw new NotFoundException(
          'La Polla no existe.',
        );
      }

      const now = new Date();
      const selectedMatches = await tx.tournamentMatch.findMany({
        where: { tournamentId: dto.tournamentId },
        select: { match: { select: { date: true } } },
      });
      const closeAt = closeAtFromKickoffs(
        selectedMatches.map((row) => row.match.date),
      );
      const registrationEndsAt = closeAt ?? tournament.registrationEndsAt;

      if (
        !tournament.active ||
        now < tournament.registrationStartsAt ||
        now >= registrationEndsAt
      ) {
        throw new BadRequestException(
          'Las inscripciones no están abiertas.',
        );
      }

      if (!inscriptionIsValid(tournament.inscription, tournament.currency)) {
        throw new BadRequestException(
          'El valor de inscripción no está configurado correctamente.',
        );
      }

      const participant =
        await tx.tournamentParticipant.findUnique({
          where: {
            tournamentId_userId: {
              tournamentId: dto.tournamentId,
              userId,
            },
          },
        });

      if (!participant) {
        throw new BadRequestException(
          'Primero debes inscribirte en la Polla.',
        );
      }

      const entry = dto.entryId
        ? await tx.pollEntry.findFirst({
            where: {
              id: dto.entryId,
              tournamentId: dto.tournamentId,
              userId,
              participantId: participant.id,
            },
          })
        : null;

      if (dto.entryId && !entry) {
        throw new BadRequestException(
          'El pronóstico que vas a pagar no existe.',
        );
      }

      const existingPayment = await tx.payment.findFirst({
        where: {
          tournamentId: dto.tournamentId,
          userId,
          ...(entry ? { entryId: entry.id } : {}),
          status: {
            in: ['PENDING', 'APPROVED'],
          },
        },
        orderBy: {
          id: 'desc',
        },
      });

      if (existingPayment && !entry) {
        return existingPayment;
      }

      if (existingPayment && entry) {
        return existingPayment;
      }

      if (!entry && participant.paid) {
        throw new BadRequestException(
          'Esta participación ya está marcada como pagada.',
        );
      }

      if (entry?.paid) {
        throw new BadRequestException(
          'Este pronóstico ya está pagado.',
        );
      }

      return tx.payment.create({
        data: {
          amount: tournament.inscription,
          currency: tournament.currency,
          reference: `PNT-${dto.tournamentId}-${userId}-${randomUUID()}`,
          status: 'PENDING',
          method: null,
          userId,
          tournamentId: dto.tournamentId,
          participantId: participant.id,
          ...(entry ? { entryId: entry.id } : {}),
        },
        include: {
          tournament: true,
          participant: true,
        },
      });
    });
  }

  async statusesForUser(userId: number, paymentIds: number[]) {
    const ids = [...new Set(
      paymentIds.filter((id) => Number.isSafeInteger(id) && id > 0),
    )].slice(0, 20);

    const payments = await this.prisma.payment.findMany({
      where: {
        userId,
        ...(ids.length > 0 ? { id: { in: ids } } : { status: 'PENDING' }),
      },
      select: {
        id: true,
        status: true,
        amount: true,
        currency: true,
        tournamentId: true,
        entryId: true,
        user: { select: { name: true } },
        tournament: { select: { name: true } },
      },
      orderBy: { id: 'desc' },
      take: 20,
    });

    const pending = payments.filter((payment) => payment.status === 'PENDING');
    await Promise.all(pending.map((payment) => this.notifications.notifyPaymentReview({
      paymentId: payment.id,
      playerName: payment.user.name?.trim() || 'Un jugador',
      amount: payment.amount,
      currency: payment.currency,
      tournamentId: payment.tournamentId,
      tournamentName: payment.tournament.name,
      entryId: payment.entryId,
    })));

    return {
      payments: payments.map((payment) => ({
        id: payment.id,
        status: payment.status,
        approved: payment.status === 'APPROVED',
      })),
      notified: pending.length > 0,
    };
  }

  async findMyPayments(userId: number) {
    return this.prisma.payment.findMany({
      where: {
        userId,
      },
      include: {
        tournament: true,
        participant: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async findByTournament(tournamentId: number) {
    const tournament =
      await this.prisma.tournament.findUnique({
        where: {
          id: tournamentId,
        },
      });

    if (!tournament) {
      throw new NotFoundException(
        'La Polla no existe.',
      );
    }

    return this.prisma.payment.findMany({
      where: {
        tournamentId,
      },
      include: {
        participant: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
    });
  }

  async findOne(id: number, userId: number) {
    const payment = await this.prisma.payment.findFirst({
      where: {
        id,
        userId,
      },
      include: {
        tournament: true,
        participant: true,
      },
    });

    if (!payment) {
      throw new NotFoundException(
        'El pago no existe.',
      );
    }

    return payment;
  }

  /*
   * Aprobación manual exclusiva del administrador.
   * Se conservará para pruebas controladas.
   *
   * Una pasarela real necesitará una confirmación
   * autenticada desde su servidor.
   */
  async updateStatus(
    id: number,
    dto: UpdatePaymentStatusDto,
  ) {
    const validStatuses = [
      'PENDING',
      'APPROVED',
      'REJECTED',
      'CANCELLED',
    ];

    if (!validStatuses.includes(dto.status)) {
      throw new BadRequestException(
        'Estado de pago no válido.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { id },
      });

      if (!payment) {
        throw new NotFoundException(
          'El pago no existe.',
        );
      }

      // Compartir el bloqueo del torneo con el cierre definitivo.
      // Ningún cambio de estado puede continuar después del cierre.
      await tx.$queryRaw`
        SELECT id FROM "Tournament"
        WHERE id = ${payment.tournamentId}
        FOR UPDATE
      `;

      const prizeClosure =
        await tx.tournamentPrizeClosure.findUnique({
          where: { tournamentId: payment.tournamentId },
          select: { id: true },
        });

      if (prizeClosure) {
        throw new BadRequestException(
          'Los premios de esta Polla están cerrados. No se permiten cambios de pago.',
        );
      }

      if (!payment.entryId && dto.status === 'APPROVED') {
        throw new BadRequestException(
          'Este pago no tiene un pronóstico. Guarda el pronóstico antes de aprobarlo.',
        );
      }

      if (payment.status === 'APPROVED') {
        if (dto.status === 'APPROVED') {
          return payment;
        }

        throw new BadRequestException(
          'Un pago aprobado no puede cambiar de estado desde esta operación.',
        );
      }

      if (
        payment.status === 'REJECTED' ||
        payment.status === 'CANCELLED'
      ) {
        throw new BadRequestException(
          'Este pago ya tiene un estado final.',
        );
      }

      const updated = await tx.payment.update({
        where: { id },
        data: {
          status: dto.status,
          paidAt:
            dto.status === 'APPROVED'
              ? new Date()
              : null,
        },
      });

      if (payment.participantId) {
        const matchCount =
          dto.status === 'APPROVED'
            ? await tx.tournamentMatch.count({
                where: { tournamentId: payment.tournamentId },
              })
            : 0;

        if (payment.entryId && dto.status === 'APPROVED') {
          const entryPredictions = await tx.prediction.count({
            where: { entryId: payment.entryId },
          });

          await tx.pollEntry.update({
            where: { id: payment.entryId },
            data: {
              paid: true,
              ...(matchCount > 0 && entryPredictions === matchCount
                ? { predictionsSubmittedAt: new Date() }
                : {}),
            },
          });
        }

        const savedPredictions =
          !payment.entryId && dto.status === 'APPROVED'
            ? await tx.prediction.count({
                where: {
                  tournamentId: payment.tournamentId,
                  userId: payment.userId,
                },
              })
            : 0;

        await tx.tournamentParticipant.update({
          where: {
            id: payment.participantId,
          },
          data: {
            paid: dto.status === 'APPROVED',
            ...(!payment.entryId &&
            dto.status === 'APPROVED' &&
            matchCount > 0 &&
            savedPredictions === matchCount
              ? { predictionsSubmittedAt: new Date() }
              : {}),
          },
        });
      }

      return updated;
    });
  }
}
