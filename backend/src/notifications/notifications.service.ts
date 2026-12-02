import {
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service';

type PrizePaidNotice = {
  userId: number;
  tournamentId: number;
  entryId: number;
  payoutId: number;
  tournamentName: string;
  position: number | null;
  amountCOP: number;
  balanceCOP?: number;
  paidAt: Date;
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async notifyPrizePaid(notice: PrizePaidNotice) {
    const title = notice.balanceCOP && notice.balanceCOP > 0
      ? 'Recibiste un abono de tu premio'
      : 'Tu premio fue pagado';
    const body = this.prizePaidText(notice);
    const existing = await this.prisma.notification.findUnique({
      where: { payoutId: notice.payoutId },
      select: { id: true },
    });

    if (!existing) {
      await this.prisma.notification.create({
        data: {
          userId: notice.userId,
          kind: 'PRIZE_PAID',
          title,
          body,
          tournamentId: notice.tournamentId,
          entryId: notice.entryId,
          payoutId: notice.payoutId,
        },
      });
    }

    await this.sendMail(
      notice.userId,
      title,
      body,
      'No se pudo enviar el correo del premio pagado.',
    );
  }

  async notifySlipPaid(notice: {
    userId: number;
    incomingId: number;
    tournamentId: number;
    entryId: number;
    amountCOP: number;
  }) {
    const title = 'Apuesta habilitada';
    const body = 'Tu apuesta ya se encuentra habilitada para participar.';

    try {
      await this.prisma.notification.create({
        data: {
          userId: notice.userId,
          kind: 'SLIP_PAID',
          title,
          body,
          tournamentId: notice.tournamentId,
          entryId: notice.entryId,
          incomingId: notice.incomingId,
        },
      });
    } catch {
      try {
        await this.prisma.notification.create({
          data: {
            userId: notice.userId,
            kind: 'SLIP_PAID',
            title,
            body,
            tournamentId: notice.tournamentId,
            entryId: notice.entryId,
          },
        });
      } catch {
        return;
      }
    }

    await this.sendMail(
      notice.userId,
      title,
      body,
      'No se pudo enviar el correo de polla habilitada.',
    );
  }

  async notifyPaymentReceived(notice: {
    userId: number;
    incomingId: number;
    tournamentId: number;
    entryId: number;
    amountCOP: number;
    currency?: 'COP' | 'USD';
  }) {
    const player = await this.prisma.user.findUnique({
      where: { id: notice.userId },
      select: { name: true },
    });
    const dollars = notice.currency === 'USD' || !Number.isInteger(notice.amountCOP);
    const amount = new Intl.NumberFormat(dollars ? 'en-US' : 'es-CO', {
      style: 'currency',
      currency: dollars ? 'USD' : 'COP',
      minimumFractionDigits: dollars ? 2 : 0,
      maximumFractionDigits: dollars ? 2 : 0,
    }).format(notice.amountCOP);
    const who = player?.name?.trim() || 'Un jugador';

    await this.notifyIncoming({
      incomingId: notice.incomingId,
      kind: 'PAYMENT_ASIGNADO',
      title: 'Llegó un pago',
      body: `Entró ${amount}. ${who} ya quedó habilitado para apostar.`,
    });
    await this.notifySlipPaid(notice);
  }

  async notifyPaymentReview(notice: {
    paymentId: number;
    playerName: string;
    amount: number;
    currency: string;
    tournamentId: number;
    tournamentName: string;
    entryId: number | null;
  }) {
    const dollars = notice.currency === 'USD' || !Number.isInteger(notice.amount);
    const amount = new Intl.NumberFormat(dollars ? 'en-US' : 'es-CO', {
      style: 'currency',
      currency: dollars ? 'USD' : 'COP',
      minimumFractionDigits: dollars ? 2 : 0,
      maximumFractionDigits: dollars ? 2 : 0,
    }).format(notice.amount);
    const title = 'Verifica y aprueba un pago';
    const body =
      `${notice.playerName} dice que ya pagó ${amount} de ${notice.tournamentName}. ` +
      `Código GP${notice.paymentId}. Verifica el pago y apruébalo.`;
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });

    for (const admin of admins) {
      const existing = await this.prisma.notification.findFirst({
        where: {
          userId: admin.id,
          kind: 'PAYMENT_REVIEW',
          readAt: null,
          body: { contains: `GP${notice.paymentId}` },
        },
        select: { id: true },
      });
      if (existing) continue;

      try {
        await this.prisma.notification.create({
          data: {
            userId: admin.id,
            kind: 'PAYMENT_REVIEW',
            title,
            body,
            tournamentId: notice.tournamentId,
            entryId: notice.entryId,
          },
        });
      } catch {
        continue;
      }

      await this.sendMail(
        admin.id,
        title,
        body,
        'No se pudo enviar el correo para verificar el pago.',
      );
    }
  }

  async notifyWalletReview(notice: {
    topUpId: number;
    playerName: string;
    amount: number;
  }) {
    const amount = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(notice.amount);
    const title = 'Verifica una recarga de saldo';
    const body =
      `${notice.playerName} dice que ya transfirió ${amount} desde su banco. ` +
      `Código WR${notice.topUpId}. Confirma la recarga cuando el dinero esté en la cuenta.`;
    await this.notifyAdmins('WALLET_RECHARGE_REVIEW', title, body, `WR${notice.topUpId}`);
  }

  async notifyWalletStake(notice: {
    stakeId: number;
    playerName: string;
    amount: number;
    tournamentName: string;
  }) {
    const amount = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(notice.amount);
    const title = 'Aprueba un descuento de saldo';
    const body =
      `${notice.playerName} pide descontar ${amount} de su saldo para pagar ${notice.tournamentName}. ` +
      `Aprueba el descuento ${notice.stakeId}.`;
    await this.notifyAdmins('WALLET_STAKE', title, body, `descuento ${notice.stakeId}`);
  }

  async notifyWalletWithdrawal(notice: {
    withdrawalId: number;
    playerName: string;
    amount: number;
    method: string;
    account: string;
    holder: string;
  }) {
    const amount = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(notice.amount);
    const title = 'Envía un retiro a una cuenta bancaria';
    const body =
      `${notice.playerName} retira ${amount} por ${notice.method}. ` +
      `Titular ${notice.holder}. Cuenta ${notice.account}. ` +
      `Envía la transferencia y confirma el retiro ${notice.withdrawalId}.`;
    await this.notifyAdmins('WALLET_WITHDRAWAL', title, body, `retiro ${notice.withdrawalId}`);
  }

  async notifyWalletPayoutTest(notice: {
    withdrawalId: number;
    playerName: string;
    amount: number;
    method: string;
    account: string;
    holder: string;
  }) {
    const amount = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(notice.amount);
    const title = 'Retiro de prueba enviado';
    const body =
      `En QA, ${notice.playerName} retiró ${amount} por ${notice.method}. ` +
      `Titular ${notice.holder}. Cuenta ${notice.account}. ` +
      `El envío ${notice.withdrawalId} es simulado: no tienes que transferir.`;
    await this.notifyAdmins('WALLET_WITHDRAWAL', title, body, `retiro ${notice.withdrawalId}`);
  }

  private async notifyAdmins(kind: string, title: string, body: string, marker: string) {
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });

    for (const admin of admins) {
      const existing = await this.prisma.notification.findFirst({
        where: { userId: admin.id, kind, readAt: null, body: { contains: marker } },
        select: { id: true },
      });
      if (existing) continue;

      try {
        await this.prisma.notification.create({
          data: { userId: admin.id, kind, title, body },
        });
      } catch {
        continue;
      }

      await this.sendMail(admin.id, title, body, 'No se pudo enviar el correo del saldo.');
    }
  }

  async notifyIncoming(notice: {
    incomingId: number;
    kind: string;
    title: string;
    body: string;
  }) {
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });

    for (const admin of admins) {
      try {
        await this.prisma.notification.create({
          data: {
            userId: admin.id,
            kind: notice.kind,
            title: notice.title,
            body: notice.body,
            incomingId: notice.incomingId,
          },
        });
      } catch {
        continue;
      }

      await this.sendMail(
        admin.id,
        notice.title,
        notice.body,
        'No se pudo enviar el correo del abono.',
      );
    }
  }

  async list(userId: number) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId, kind: { not: 'PAYMENT_NUEVO' } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          kind: true,
          title: true,
          body: true,
          tournamentId: true,
          readAt: true,
          createdAt: true,
        },
      }),
      this.prisma.notification.count({
        where: { userId, readAt: null, kind: { not: 'PAYMENT_NUEVO' } },
      }),
    ]);

    return { unreadCount, items };
  }

  async markRead(userId: number, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new NotFoundException('La notificación no existe.');
    }

    const updated = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });

    if (updated.count === 0) {
      const own = await this.prisma.notification.findFirst({
        where: { id, userId },
        select: { id: true },
      });
      if (!own) {
        throw new NotFoundException('La notificación no existe.');
      }
    }

    return { read: true };
  }

  private prizePaidText(notice: PrizePaidNotice) {
    const money = (value: number) => {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
    };
    const amount = money(notice.amountCOP);
    const balance = money(notice.balanceCOP ?? 0);
    const when = new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'America/Bogota',
    }).format(notice.paidAt);
    const place = notice.position
      ? `, puesto ${notice.position},`
      : '';

    const settlement = notice.balanceCOP && notice.balanceCOP > 0
      ? `Quedó un saldo de ${balance}.`
      : 'El saldo de este premio quedó en cero.';

    return (
      `Se registró un pago de ${amount} por tu premio de ${notice.tournamentName}${place} ` +
      `el ${when}. ${settlement}`
    );
  }

  private async sendMail(
    userId: number,
    subject: string,
    text: string,
    failure: string,
  ) {
    const host = process.env.SMTP_HOST;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASSWORD;
    const from = process.env.SMTP_FROM;
    if (!host || !user || !pass || !from) return;

    const port = Number(process.env.SMTP_PORT || '465');
    if (!Number.isInteger(port) || port < 1 || port > 65535) return;

    const account = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!account?.email) return;

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
      await transporter.sendMail({
        from,
        to: account.email,
        subject: `Total Gol - ${subject}`,
        text,
      });
    } catch {
      this.logger.warn(failure);
    }
  }
}
