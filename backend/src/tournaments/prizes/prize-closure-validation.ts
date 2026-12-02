export interface ClosureMatch {
  finished: boolean;
  scoredAt: Date | null;
  homeScore: number | null;
  awayScore: number | null;
}

export interface ClosurePayment {
  userId: number;
  participantId: number | null;
  entryId?: number | null;
  amount: number;
  currency: string;
}

export interface ClosureParticipant {
  id: number;
  userId: number;
  paid: boolean;
}

export interface ClosureValidationInput {
  tournamentEnded: boolean;
  inscriptionCOP: number;
  currency?: 'COP' | 'USD';
  matches: ClosureMatch[];
  payments: ClosurePayment[];
  participants: ClosureParticipant[];
}

export interface ClosureValidationResult {
  ready: boolean;
  errors: string[];
  paidPlayers: number;
  revenueCOP: number;
}

export function validatePrizeClosure(
  input: ClosureValidationInput,
): ClosureValidationResult {
  const errors: string[] = [];

  if (!input.tournamentEnded) {
    errors.push('El torneo todavía no ha finalizado.');
  }

  if (
    !Number.isSafeInteger(input.inscriptionCOP) ||
    input.inscriptionCOP <= 0
  ) {
    errors.push('La inscripción no es válida.');
  }

  if (input.matches.length < 1) {
    errors.push(
      'La Polla no tiene partidos seleccionados.',
    );
  }

  if (
    input.matches.some((match) =>
      !match.finished ||
      match.scoredAt === null ||
      !Number.isSafeInteger(match.homeScore) ||
      !Number.isSafeInteger(match.awayScore) ||
      (match.homeScore ?? -1) < 0 ||
      (match.awayScore ?? -1) < 0
    )
  ) {
    errors.push(
      'Existen partidos sin terminar, sin marcador o sin puntuar.',
    );
  }

  if (input.payments.length === 0) {
    errors.push('No existen pagos aprobados.');
  }

  const participantById = new Map(
    input.participants.map((p) => [p.id, p]),
  );

  const userIds = new Set<number>();
  const slipKeys = new Set<string>();
  const participantIds = new Set<number>();

  let revenueCOP = 0;

  for (const payment of input.payments) {
    const entryId = payment.entryId;
    const hasEntry =
      entryId !== undefined && entryId !== null;

    if (hasEntry) {
      if (
        !Number.isSafeInteger(payment.userId) ||
        payment.userId <= 0 ||
        !Number.isSafeInteger(entryId) ||
        entryId <= 0 ||
        slipKeys.has(`entry:${entryId}`)
      ) {
        errors.push('Existen pagos aprobados duplicados o inválidos.');
      }

      slipKeys.add(`entry:${entryId}`);
      userIds.add(payment.userId);
    } else if (
      !Number.isSafeInteger(payment.userId) ||
      payment.userId <= 0 ||
      userIds.has(payment.userId)
    ) {
      errors.push('Existen pagos aprobados duplicados o inválidos.');
      userIds.add(payment.userId);
    } else {
      userIds.add(payment.userId);
      slipKeys.add(`user:${payment.userId}`);
    }

    if (
      payment.currency !== (input.currency ?? 'COP') ||
      !Number.isSafeInteger(payment.amount) ||
      payment.amount !== input.inscriptionCOP
    ) {
      errors.push('Existe un pago aprobado con importe incorrecto.');
    }

    if (hasEntry) {
      if (payment.participantId === null) {
        errors.push('Existe un participante de pago inválido o duplicado.');
      } else {
        const participant = participantById.get(payment.participantId);

        if (
          !participant ||
          participant.userId !== payment.userId ||
          !participant.paid
        ) {
          errors.push(
            'El pago no corresponde a un participante pagado válido.',
          );
        }
      }
    } else if (
      payment.participantId === null ||
      participantIds.has(payment.participantId)
    ) {
      errors.push('Existe un participante de pago inválido o duplicado.');
    } else {
      participantIds.add(payment.participantId);

      const participant = participantById.get(payment.participantId);

      if (
        !participant ||
        participant.userId !== payment.userId ||
        !participant.paid
      ) {
        errors.push(
          'El pago no corresponde a un participante pagado válido.',
        );
      }
    }

    revenueCOP += payment.amount;
  }

  if (!Number.isSafeInteger(revenueCOP) || revenueCOP < 0) {
    errors.push('La recaudación COP no es válida.');
  }

  return {
    ready: errors.length === 0,
    errors: [...new Set(errors)],
    paidPlayers: slipKeys.size,
    revenueCOP,
  };
}
