import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';

import { Cron } from '@nestjs/schedule';

import { PrismaService } from '../prisma/prisma.service';
import { lockMatchForPrizeSafeUpdate } from '../tournaments/prizes/match-prize-lock';
import { FootballApiClient } from './football-api.client';
import { ScoringService } from '../predictions/scoring/scoring.service';

@Injectable()
export class FootballApiService {
  private syncInProgress = false;
  private weekImportKey = '';
  private weekImportAt = 0;
  private weekImportJob: Promise<void> | null = null;
  private weekPreviewKey = '';
  private weekPreviewAt = 0;
  private weekPreviewFixtures: any[] = [];
  private weekPreviewJob: Promise<any[]> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: FootballApiClient,
    private readonly scoringService: ScoringService,
  ) {}

  @Cron('*/10 * * * *', {
    name: 'pollamix-results-sync',
    disabled: process.env.POLLAMIX_DISABLE_SYNC === '1',
  })
  async syncActiveTournamentResults() {
    if (this.syncInProgress) {
      console.warn(
        '[CRON] Sincronización omitida: ya existe una sincronización en progreso.',
      );

      return {
        success: false,
        skipped: true,
        message:
          'Ya existe una sincronización en progreso.',
      };
    }

    this.syncInProgress = true;

    const startedAt =
      new Date();

    try {
      const now =
        new Date();
      const graceStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const tournaments =
        await this.prisma.tournament.findMany({
          where: {
            active: true,
            OR: [
              { endsAt: { gte: now } },
              {
                endsAt: { gte: graceStart },
                tournamentMatches: {
                  some: { match: { finished: false } },
                },
              },
            ],
          },

          select: {
            id: true,
            name: true,
            leagueId: true,
            season: true,
          },

          orderBy: {
            startsAt: 'asc',
          },
        });

      if (
        tournaments.length ===
        0
      ) {
        console.log(
          '[CRON] No existen Pollas activas para sincronizar.',
        );

        return {
          success: true,
          skipped: false,
          tournamentsFound: 0,
          competitions: 0,
          results: [],
          startedAt,
          finishedAt:
            new Date(),
        };
      }

      const selected =
        await this.prisma.tournamentMatch.findMany({
          where: {
            tournamentId: {
              in: tournaments.map(
                (tournament) => tournament.id,
              ),
            },
            match: {
              finished: false,
            },
          },
          select: {
            match: {
              select: {
                apiId: true,
                date: true,
              },
            },
          },
        });

      const pending = selected
        .map((row) => row.match)
        .filter(
          (match) =>
            Number.isSafeInteger(match.apiId) &&
            match.apiId > 0,
        );

      const horizon =
        now.getTime() + 2 * 60 * 60 * 1000;

      const due = pending.filter(
        (match) => match.date.getTime() <= horizon,
      );

      const apiIds = [...new Set(due.map((match) => match.apiId))];

      console.log(
        '[CRON] Pollas activas:',
        tournaments.length,
      );

      console.log(
        '[CRON] Partidos pendientes en juego:',
        due.length,
      );

      const results: Array<{
        date: string;
        success: boolean;
        result?: any;
        error?: string;
      }> = [];

      for (let index = 0; index < apiIds.length; index += 20) {
        const batch = apiIds.slice(index, index + 20);
        const label = batch.join('-');
        try {
          const result =
            await this.updateResults(
              0,
              0,
              { date: label, apiIds: batch },
            );

          console.log(
            '[CRON] Marcadores de',
            batch.length,
            'partidos:',
            result.updated,
            'actualizados,',
            result.scored,
            'puntuados.',
          );

          results.push({
            date: label,
            success: true,
            result,
          });
        } catch (
          error
        ) {
          const message =
            error instanceof Error
              ? error.message
              : String(error);

          console.warn(
            '[CRON] No se pudieron actualizar los marcadores.',
            message,
          );

          results.push({
            date: label,
            success: false,
            error: message,
          });
        }
      }

      return {
        success: true,
        skipped: false,
        tournamentsFound:
          tournaments.length,

        matches: due.length,

        results,

        startedAt,

        finishedAt:
          new Date(),
      };
    } finally {
      this.syncInProgress =
        false;
    }
  }

  async getLeagues() {
    return {
      ok: true,
    };
  }

  async importLeagues() {
    const data =
      await this.client.get(
        '/leagues',
      );

    const leagues =
      data.response ?? [];

    let imported = 0;

    for (
      const item of
        leagues
    ) {
      await this.prisma.league.upsert({
        where: {
          id:
            item.league.id,
        },

        update: {
          name:
            item.league.name,

          type:
            item.league.type,

          country:
            item.country.name,

          countryCode:
            item.country.code,

          logo:
            item.league.logo,

          season:
            item.seasons.at(-1)
              ?.year ??
            2026,

          active: true,
        },

        create: {
          id:
            item.league.id,

          name:
            item.league.name,

          type:
            item.league.type,

          country:
            item.country.name,

          countryCode:
            item.country.code,

          logo:
            item.league.logo,

          season:
            item.seasons.at(-1)
              ?.year ??
            2026,

          active: true,
        },
      });

      imported++;
    }

    return {
      success: true,
      imported,
    };
  }

  async importTeams(
    leagueId: number,
    season: number,
  ) {
    const response =
      await this.client.get(
        '/teams',
        {
          league: leagueId,
          season,
        },
      );

    if (
      response.errors &&
      Object.keys(
        response.errors,
      ).length > 0
    ) {
      throw new BadRequestException({
        message:
          'Error al consultar API-Sports.',

        errors:
          response.errors,

        leagueId,
        season,
      });
    }

    const teams =
      response.response ?? [];

    for (
      const item of
        teams
    ) {
      await this.prisma.team.upsert({
        where: {
          id:
            item.team.id,
        },

        update: {
          name:
            item.team.name,

          shortName:
            item.team.code ??
            item.team.name
              .substring(
                0,
                3,
              )
              .toUpperCase(),

          logo:
            item.team.logo,

          leagueId,
        },

        create: {
          id:
            item.team.id,

          name:
            item.team.name,

          shortName:
            item.team.code ??
            item.team.name
              .substring(
                0,
                3,
              )
              .toUpperCase(),

          logo:
            item.team.logo,

          leagueId,
        },
      });
    }

    return {
      success: true,
      imported:
        teams.length,
    };
  }

  async importMatches(
    leagueId: number,
    season: number,
  ) {
    const response =
      await this.client.get(
        '/fixtures',
        {
          league: leagueId,
          season,
        },
      );

    if (
      response.errors &&
      Object.keys(
        response.errors,
      ).length > 0
    ) {
      throw new BadRequestException({
        message:
          'Error al consultar API-Sports.',

        errors:
          response.errors,

        leagueId,
        season,
      });
    }

    const fixtures =
      response.response ?? [];

    if (
      fixtures.length ===
      0
    ) {
      return {
        success: true,
        imported: 0,
        updated: 0,
        matchdaysCreated: 0,
        skipped: 0,
        total: 0,
        fixturesReceived: 0,
        leagueId,
        season,
      };
    }

    let imported = 0;
    let updated = 0;
    let matchdaysCreated =
      0;

    let skipped = 0;

    const skippedReason = {
      round: 0,
      fixtureId: 0,
      date: 0,
      teams: 0,
    };

    const finishedStatuses = [
      'FT',
      'AET',
      'PEN',
    ];

    for (
      const fixture of
        fixtures
    ) {
      const fixtureId =
        fixture.fixture?.id;

      const fixtureDate =
        fixture.fixture?.date
          ? new Date(
              fixture.fixture.date,
            )
          : null;

      const homeTeamId =
        fixture.teams?.home?.id;

      const awayTeamId =
        fixture.teams?.away?.id;

      // POLLAMIX_API_FOOTBALL_REGULATION_GUARD
      const status = fixture.fixture?.status?.short;

      const finished = finishedStatuses.includes(status);

      const requiresFulltimeScore =
        status === 'AET' || status === 'PEN';

      const rawHomeScore = requiresFulltimeScore
        ? fixture.score?.fulltime?.home
        : fixture.goals?.home;

      const rawAwayScore = requiresFulltimeScore
        ? fixture.score?.fulltime?.away
        : fixture.goals?.away;

      const isValidScore = (value: unknown): value is number =>
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value >= 0;

      const homeScore = isValidScore(rawHomeScore)
        ? rawHomeScore
        : null;

      const awayScore = isValidScore(rawAwayScore)
        ? rawAwayScore
        : null;

      if (
        finished &&
        (homeScore === null || awayScore === null)
      ) {
        skipped++;
        console.warn(
          `[Total Gol] Partido ${fixtureId}: marcador ` +
          `reglamentario inválido para estado ${status}. ` +
          'Se omite la actualización.'
        );
        continue;
      }

      const round =
        String(
          fixture.league?.round ??
            'Regular Season',
        ).trim();

      if (
        !fixtureId
      ) {
        skipped++;
        skippedReason.fixtureId++;
        continue;
      }

      if (
        !fixtureDate ||
        Number.isNaN(
          fixtureDate.getTime(),
        )
      ) {
        skipped++;
        skippedReason.date++;
        continue;
      }

      if (
        !homeTeamId ||
        !awayTeamId
      ) {
        skipped++;
        skippedReason.teams++;
        continue;
      }

      const parsedRound =
        this.parseRound(
          round,
        );

      if (
        parsedRound.type !==
          'REGULAR' ||
        parsedRound.number ===
          null
      ) {
        skipped++;
        skippedReason.round++;
        continue;
      }

      const [
        homeTeam,
        awayTeam,
      ] =
        await Promise.all([
          this.prisma.team.findUnique({
            where: {
              id:
                homeTeamId,
            },
          }),

          this.prisma.team.findUnique({
            where: {
              id:
                awayTeamId,
            },
          }),
        ]);

      if (
        !homeTeam ||
        !awayTeam
      ) {
        skipped++;
        skippedReason.teams++;
        continue;
      }

      let matchday =
        await this.prisma.matchday.findFirst({
          where: {
            leagueId,
            season,
            tournament:
              'Liga MX',

            roundName:
              parsedRound.name,
          },
        });

      if (
        !matchday
      ) {
        matchday =
          await this.prisma.matchday.create({
            data: {
              leagueId,

              number:
                parsedRound.number,

              tournament:
                'Liga MX',

              roundName:
                parsedRound.name,

              season,

              startDate:
                fixtureDate,

              endDate:
                fixtureDate,

              active: false,
            },
          });

        matchdaysCreated++;
      } else {
        const startDate =
          fixtureDate <
          matchday.startDate
            ? fixtureDate
            : matchday.startDate;

        const endDate =
          fixtureDate >
          matchday.endDate
            ? fixtureDate
            : matchday.endDate;

        if (
          startDate.getTime() !==
            matchday.startDate.getTime() ||
          endDate.getTime() !==
            matchday.endDate.getTime()
        ) {
          matchday =
            await this.prisma.matchday.update({
              where: {
                id:
                  matchday.id,
              },

              data: {
                startDate,
                endDate,
              },
            });
        }
      }

      const { savedMatch, existingMatch } = await this.prisma.$transaction(async (tx) => {
      const existingMatch =
        await tx.match.findUnique({
          where: {
            apiId:
              fixtureId,
          },
        });

      if (existingMatch) {
        await lockMatchForPrizeSafeUpdate(tx, existingMatch.id);
      }
      const recordedResult =
        existingMatch !== null &&
        existingMatch.finished &&
        existingMatch.scoredAt !== null &&
        existingMatch.homeScore !== null &&
        existingMatch.awayScore !== null &&
        !finished
          ? existingMatch
          : null;
      const savedMatch =
        await tx.match.upsert({
          where: {
            apiId:
              fixtureId,
          },

          update: {
            date: recordedResult
              ? recordedResult.date
              : fixtureDate,

            homeScore: recordedResult
              ? recordedResult.homeScore
              : homeScore,
            awayScore: recordedResult
              ? recordedResult.awayScore
              : awayScore,

            finished: recordedResult
              ? true
              : finished,

            homeTeamId,
            awayTeamId,

            matchdayId:
              matchday.id,

            leagueId,
          },

          create: {
            apiId:
              fixtureId,

            date:
              fixtureDate,

            homeScore,
            awayScore,

            finished,

            homeTeamId,
            awayTeamId,

            matchdayId:
              matchday.id,

            leagueId,
          },
        });

      if (
        savedMatch.finished &&
        savedMatch.homeScore !==
          null &&
        savedMatch.awayScore !==
          null
      ) {
        await this.scoringService.scoreMatchInTransaction(
          tx,
          savedMatch.id,
        );
      }

      return { savedMatch, existingMatch };
      }, { timeout: 20000 });

      if (
        existingMatch
      ) {
        updated++;
      } else {
        imported++;
      }
    }

    return {
      success: true,
      imported,
      updated,
      matchdaysCreated,
      skipped,
      skippedReason,
      total:
        imported +
        updated,

      fixturesReceived:
        fixtures.length,

      leagueId,
      season,
    };
  }

  async updateResults(
    leagueId: number,
    season: number,
    scope?: {
      date: string;
      apiIds: number[];
    },
  ) {
    const requestedIds = scope
      ? [...new Set(
          scope.apiIds.filter((id) => Number.isSafeInteger(id) && id > 0),
        )].slice(0, 20)
      : [];

    const response =
      await this.client.get(
        '/fixtures',
        requestedIds.length > 0
          ? { ids: requestedIds.join('-') }
          : scope
            ? { date: scope.date }
            : {
                league: leagueId,
                season,
              },
      );

    if (
      response.errors &&
      Object.keys(
        response.errors,
      ).length > 0
    ) {
      throw new BadRequestException({
        message:
          'Error al consultar API-Sports.',

        errors:
          response.errors,

        leagueId,
        season,
      });
    }

    const fixtures =
      response.response ?? [];

    if (
      fixtures.length ===
      0
    ) {
      return {
        success: true,
        updated: 0,
        scored: 0,
        ignored: 0,
        total: 0,
        leagueId,
        season,
      };
    }

    const finishedStatuses = [
      'FT',
      'AET',
      'PEN',
    ];

    let updated = 0;
    let scored = 0;
    let ignored = 0;
    const wanted = scope
      ? new Set(scope.apiIds)
      : null;

    for (
      const fixture of
        fixtures
    ) {
      const fixtureId =
        fixture.fixture?.id;

      if (
        !fixtureId ||
        (wanted && !wanted.has(fixtureId))
      ) {
        if (!fixtureId) ignored++;
        continue;
      }

      const existingMatch =
        await this.prisma.match.findUnique({
          where: {
            apiId:
              fixtureId,
          },
        });

      if (
        !existingMatch
      ) {
        ignored++;
        continue;
      }

      // POLLAMIX_API_FOOTBALL_REGULATION_GUARD
      const status = fixture.fixture?.status?.short;

      const finished = finishedStatuses.includes(status);

      const requiresFulltimeScore =
        status === 'AET' || status === 'PEN';

      const rawHomeScore = requiresFulltimeScore
        ? fixture.score?.fulltime?.home
        : fixture.goals?.home;

      const rawAwayScore = requiresFulltimeScore
        ? fixture.score?.fulltime?.away
        : fixture.goals?.away;

      const isValidScore = (value: unknown): value is number =>
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value >= 0;

      const homeScore = isValidScore(rawHomeScore)
        ? rawHomeScore
        : null;

      const awayScore = isValidScore(rawAwayScore)
        ? rawAwayScore
        : null;

      if (
        finished &&
        (homeScore === null || awayScore === null)
      ) {
        console.warn(
          `[Total Gol] Partido ${fixtureId}: marcador ` +
          `reglamentario inválido para estado ${status}. ` +
          'Se omite la actualización.'
        );
        continue;
      }

      const fixtureDate =
        fixture.fixture?.date
          ? new Date(
              fixture.fixture.date,
            )
          : existingMatch.date;

      const live = this.readLiveClock(fixture);
      const recordedResult =
        existingMatch.finished &&
        existingMatch.scoredAt !== null &&
        existingMatch.homeScore !== null &&
        existingMatch.awayScore !== null &&
        !finished;

      if (recordedResult) {
        ignored++;
        continue;
      }

      const committedScoring = await this.prisma.$transaction(async (tx) => {
      await lockMatchForPrizeSafeUpdate(tx, existingMatch.id);
      const match =
        await tx.match.update({
          where: {
            id:
              existingMatch.id,
          },

          data: {
            date:
              fixtureDate,

            homeScore,
            awayScore,
            finished,
            statusShort: live.statusShort,
            elapsed: live.elapsed,
            extraTime: live.extraTime,
            liveAt: live.liveAt,
          },
        });


      if (
        finished &&
        homeScore !==
          null &&
        awayScore !==
          null
      ) {
        await this.scoringService.scoreMatchInTransaction(
          tx,
          match.id,
        );

      }
      return finished && homeScore !== null && awayScore !== null;
      }, { timeout: 120000 });
      updated++;
      if (committedScoring) scored++;

    }

    return {
      success: true,
      updated,
      scored,
      ignored,
      total:
        fixtures.length,
      leagueId,
      season,
    };
  }

  private readLiveClock(fixture: any): {
    statusShort: string | null;
    elapsed: number | null;
    extraTime: number | null;
    liveAt: Date | null;
  } {
    const rawStatus = fixture?.fixture?.status?.short;
    const statusShort =
      typeof rawStatus === 'string' &&
      rawStatus.trim().length > 0 &&
      rawStatus.trim().length <= 8
        ? rawStatus.trim().toUpperCase()
        : null;

    const elapsed = this.boundedMinute(
      fixture?.fixture?.status?.elapsed,
      130,
    );
    const extraTime = this.boundedMinute(
      fixture?.fixture?.status?.extra,
      20,
    );
    const inPlay = new Set([
      '1H',
      'HT',
      '2H',
      'ET',
      'BT',
      'P',
      'LIVE',
      'INT',
      'SUSP',
    ]);

    return {
      statusShort,
      elapsed,
      extraTime,
      liveAt:
        statusShort && inPlay.has(statusShort)
          ? new Date()
          : null,
    };
  }

  private boundedMinute(
    value: unknown,
    max: number,
  ): number | null {
    return typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= 0 &&
      value <= max
      ? value
      : null;
  }

  private parseRound(
    round: string,
  ) {
    if (!round) {
      return {
        type: 'OTHER',
        number: null,
        name: round,
        phase: null,
      };
    }

    const normalized =
      round.trim();

    const regularMatch =
      normalized.match(
        /^(Apertura|Clausura)\s*-\s*(\d+)$/i,
      );

    if (
      regularMatch
    ) {
      const phase =
        regularMatch[1]
          .toLowerCase() ===
        'apertura'
          ? 'APERTURA'
          : 'CLAUSURA';

      return {
        type:
          'REGULAR',

        number:
          Number(
            regularMatch[2],
          ),

        name:
          normalized,

        phase,
      };
    }

    const playoffKeywords = [
      'final',
      'semi-final',
      'semi-finals',
      'semifinal',
      'semifinales',
      'quarter-final',
      'quarter-finals',
      'cuartos',
      'play-off',
      'play-offs',
      'playoff',
      'playoffs',
      'reclasificacion',
      'reclasificación',
    ];

    const lower =
      normalized.toLowerCase();

    if (
      playoffKeywords.some(
        (keyword) =>
          lower.includes(
            keyword,
          ),
      )
    ) {
      return {
        type:
          'PLAYOFF',

        number:
          null,

        name:
          normalized,

        phase:
          null,
      };
    }

    return {
      type:
        'OTHER',

      number:
        null,

      name:
        normalized,

      phase:
        null,
    };
  }

  private getLigaMxTournament(
    fixtureDate: Date,
    season: number,
  ): string {
    if (
      season !==
      2024
    ) {
      throw new BadRequestException(
        `No existe una regla configurada para Liga MX season ${season}`,
      );
    }

    const month =
      fixtureDate.getUTCMonth() +
      1;

    return month >= 7 &&
      month <= 12
      ? 'Apertura'
      : 'Clausura';
  }

  async previewWeekFixtures(
    from: string,
    to: string,
    start: Date,
    end: Date,
  ) {
    const key = `${from}:${to}`;
    if (
      this.weekPreviewKey === key &&
      Date.now() - this.weekPreviewAt < 10 * 60 * 1000
    ) {
      return this.weekPreviewFixtures;
    }
    if (this.weekPreviewJob) {
      return this.weekPreviewJob;
    }

    this.weekPreviewJob = this.collectWeekFixtures(from, to, start, end)
      .then((fixtures) => {
        if (!fixtures) return [];
        this.weekPreviewKey = key;
        this.weekPreviewAt = Date.now();
        this.weekPreviewFixtures = fixtures;
        return fixtures;
      })
      .finally(() => {
        this.weekPreviewJob = null;
      });

    return this.weekPreviewJob;
  }

  async findPreviewedFixtures(
    apiIds: number[],
    from: string,
    to: string,
    start: Date,
    end: Date,
  ) {
    const preview = await this.previewWeekFixtures(from, to, start, end);
    const byApi = new Map<number, any>();

    for (const fixture of preview) {
      const id = Number(fixture?.fixture?.id);
      if (Number.isSafeInteger(id)) byApi.set(id, fixture);
    }

    const chosen = apiIds.map((id) => byApi.get(id));
    if (chosen.some((fixture) => !fixture)) {
      throw new BadRequestException(
        'Uno o más partidos ya no están disponibles.',
      );
    }

    return chosen as any[];
  }

  async saveSelectedFixtures(
    apiIds: number[],
    from: string,
    to: string,
    start: Date,
    end: Date,
  ) {
    const chosen = await this.findPreviewedFixtures(
      apiIds,
      from,
      to,
      start,
      end,
    );

    for (const fixture of chosen) {
      const saved = await this.saveAvailableFixture(fixture);
      if (saved === 'skipped') {
        throw new BadRequestException(
          'Uno o más partidos ya no están disponibles.',
        );
      }
    }

    const stored = await this.prisma.match.findMany({
      where: { apiId: { in: apiIds } },
      include: { matchday: true },
    });
    const storedByApi = new Map(stored.map((match) => [match.apiId, match]));
    const ordered = apiIds.map((id) => storedByApi.get(id));

    if (ordered.some((match) => !match)) {
      throw new BadRequestException(
        'Uno o más partidos ya no están disponibles.',
      );
    }

    return ordered as Array<(typeof stored)[number]>;
  }

  async ensureWeekFixtures(
    from: string,
    to: string,
    start: Date,
    end: Date,
  ) {
    const key = `${from}:${to}`;
    if (
      this.weekImportKey === key &&
      Date.now() - this.weekImportAt < 10 * 60 * 1000
    ) {
      return;
    }
    if (await this.weekIsStored(start, end)) {
      this.weekImportKey = key;
      this.weekImportAt = Date.now();
      return;
    }
    if (this.weekImportJob) {
      return this.weekImportJob;
    }

    this.weekImportJob = this.loadWeekFixtures(key, from, to, start, end)
      .finally(() => {
        this.weekImportJob = null;
      });
    return this.weekImportJob;
  }

  private async loadWeekFixtures(
    key: string,
    from: string,
    to: string,
    start: Date,
    end: Date,
  ) {

    const weekFixtures = await this.collectWeekFixtures(from, to, start, end);
    if (!weekFixtures) return;

    for (let index = 0; index < weekFixtures.length; index += 12) {
      await Promise.all(
        weekFixtures.slice(index, index + 12).map((fixture) =>
          this.saveAvailableFixture(fixture).catch(() => 'skipped'),
        ),
      );
    }

    this.weekImportKey = key;
    this.weekImportAt = Date.now();
  }

  private async collectWeekFixtures(
    from: string,
    to: string,
    start: Date,
    end: Date,
  ) {
    const dates: string[] = [];
    const cursor = new Date(`${from}T12:00:00.000Z`);
    const last = new Date(`${to}T12:00:00.000Z`);
    last.setUTCDate(last.getUTCDate() + 1);

    while (cursor <= last) {
      dates.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const weekFixtures: any[] = [];

    for (const date of dates) {
      const loaded = await this.loadFixturesByDate(date);
      if (loaded.errors) {
        console.warn(
          '[Total Gol] No se pudo consultar la semana de partidos.',
        );
        return null;
      }

      for (const fixture of loaded.fixtures) {
        const rawDate = fixture?.fixture?.date;
        const kickoff = typeof rawDate === 'string' ? new Date(rawDate) : null;
        if (
          kickoff &&
          !Number.isNaN(kickoff.getTime()) &&
          kickoff >= start &&
          kickoff < end
        ) {
          weekFixtures.push(fixture);
        }
      }
    }

    return weekFixtures;
  }

  private async weekIsStored(start: Date, end: Date) {
    const earlyEnd = new Date(start.getTime() + 30 * 60 * 60 * 1000);
    const lateStart = new Date(end.getTime() - 30 * 60 * 60 * 1000);
    const [early, late] = await Promise.all([
      this.prisma.match.count({
        where: { date: { gte: start, lt: earlyEnd } },
      }),
      this.prisma.match.count({
        where: { date: { gte: lateStart, lt: end } },
      }),
    ]);

    return early > 0 && late > 0;
  }

  async importAvailableMatches(
    from?: string,
    to?: string,
  ) {
    const start = this.parseImportDate(
      from,
      this.utcToday(),
    );
    const defaultEnd = new Date(start);
    defaultEnd.setUTCDate(
      defaultEnd.getUTCDate() + 13,
    );
    const end = this.parseImportDate(
      to,
      defaultEnd,
    );

    if (end < start) {
      throw new BadRequestException(
        'La fecha final no puede ser anterior a la inicial',
      );
    }

    const spanDays =
      Math.round(
        (end.getTime() - start.getTime()) /
          86_400_000,
      ) + 1;

    if (spanDays > 14) {
      throw new BadRequestException(
        'El rango máximo es de 14 días para no agotar la cuota de la API',
      );
    }

    let dates = this.eachUtcDate(start, end);
    let seasonAdjusted = false;
    let byDate: Array<{
      date: string;
      fixtures: number;
      imported: number;
      updated: number;
      skipped: number;
      error?: string;
    }> = [];
    let dateWindowApplied = false;
    const byLeague = new Map<
      number,
      { name: string; matches: number }
    >();

    let imported = 0;
    let updated = 0;
    let skipped = 0;

    for (let index = 0; index < dates.length; index++) {
      if (index > 0) {
        await this.sleep(6500);
      }

      const date = dates[index];
      const loaded = await this.loadFixturesByDate(date);

      if (
        !seasonAdjusted &&
        this.isPlanSeasonError(loaded.errors)
      ) {
        dates = dates.map((value) =>
          this.shiftYear(value, -2),
        );
        seasonAdjusted = true;
        index = -1;
        continue;
      }

      if (this.hasApiErrors(loaded.errors)) {
        const window = this.planDateWindow(loaded.errors);
        if (window && !dateWindowApplied) {
          dateWindowApplied = true;
          const allowed = this.eachUtcDate(
            this.parseImportDate(window.from, start),
            this.parseImportDate(window.to, end),
          );
          const done = new Set(
            byDate
              .filter((day) => !day.error)
              .map((day) => day.date),
          );
          const pending = allowed.filter((value) => !done.has(value));
          byDate = byDate.filter(
            (day) => allowed.includes(day.date) && !day.error,
          );
          dates = [
            ...allowed.filter((value) => done.has(value)),
            ...pending,
          ];
          index = dates.length - pending.length - 1;
          continue;
        }

        byDate.push({
          date,
          fixtures: 0,
          imported: 0,
          updated: 0,
          skipped: 0,
          error: JSON.stringify(loaded.errors).slice(0, 300),
        });
        continue;
      }

      const fixtures = loaded.fixtures;
      let dayImported = 0;
      let dayUpdated = 0;
      let daySkipped = 0;

      for (const fixture of fixtures) {
        let result: 'imported' | 'updated' | 'skipped';
        try {
          result = await this.saveAvailableFixture(fixture);
        } catch {
          result = 'skipped';
        }
        if (result === 'imported') {
          dayImported++;
          imported++;
        } else if (result === 'updated') {
          dayUpdated++;
          updated++;
        } else {
          daySkipped++;
          skipped++;
          continue;
        }

        const leagueId = Number(fixture?.league?.id);
        const leagueName = String(
          fixture?.league?.name ?? leagueId,
        );
        const current = byLeague.get(leagueId) ?? {
          name: leagueName,
          matches: 0,
        };
        current.matches++;
        byLeague.set(leagueId, current);
      }

      byDate.push({
        date,
        fixtures: fixtures.length,
        imported: dayImported,
        updated: dayUpdated,
        skipped: daySkipped,
      });
    }

    return {
      success: true,
      from: dates[0],
      to: dates[dates.length - 1],
      seasonAdjusted,
      imported,
      updated,
      skipped,
      fixturesReceived: byDate.reduce(
        (sum, day) => sum + day.fixtures,
        0,
      ),
      championships: [...byLeague.entries()]
        .map(([id, value]) => ({
          id,
          name: value.name,
          matches: value.matches,
        }))
        .sort((a, b) => b.matches - a.matches),
      dates: byDate,
    };
  }

  private async saveAvailableFixture(
    fixture: any,
  ): Promise<'imported' | 'updated' | 'skipped'> {
    const fixtureId = Number(fixture?.fixture?.id);
    const leagueId = Number(fixture?.league?.id);
    const season = Number(fixture?.league?.season);
    const homeTeamId = Number(fixture?.teams?.home?.id);
    const awayTeamId = Number(fixture?.teams?.away?.id);
    const rawDate = fixture?.fixture?.date;

    if (
      !Number.isSafeInteger(fixtureId) ||
      !Number.isSafeInteger(leagueId) ||
      !Number.isSafeInteger(season) ||
      !Number.isSafeInteger(homeTeamId) ||
      !Number.isSafeInteger(awayTeamId) ||
      homeTeamId === awayTeamId ||
      typeof rawDate !== 'string'
    ) {
      return 'skipped';
    }

    const fixtureDate = new Date(rawDate);
    if (Number.isNaN(fixtureDate.getTime())) {
      return 'skipped';
    }

    const leagueName = String(
      fixture?.league?.name || `Liga ${leagueId}`,
    ).slice(0, 180);
    const roundName = String(
      fixture?.league?.round || 'Fecha',
    ).slice(0, 180);
    const roundNumber = this.extractRoundNumber(roundName);

    await this.prisma.league.upsert({
      where: { id: leagueId },
      create: {
        id: leagueId,
        name: leagueName,
        type: 'League',
        country: String(
          fixture?.league?.country || 'Desconocido',
        ).slice(0, 120),
        logo: fixture?.league?.logo ?? null,
        season,
      },
      update: {
        name: leagueName,
        logo: fixture?.league?.logo ?? null,
      },
    });

    await this.upsertFixtureTeam(
      fixture?.teams?.home,
      leagueId,
    );
    await this.upsertFixtureTeam(
      fixture?.teams?.away,
      leagueId,
    );

    let matchday = await this.prisma.matchday.findFirst({
      where: {
        leagueId,
        season,
        tournament: leagueName,
        roundName,
      },
    });

    if (!matchday) {
      matchday = await this.prisma.matchday.create({
        data: {
          leagueId,
          season,
          tournament: leagueName,
          roundName,
          number: roundNumber,
          startDate: fixtureDate,
          endDate: fixtureDate,
          active: false,
        },
      });
    } else {
      const startDate =
        fixtureDate < matchday.startDate
          ? fixtureDate
          : matchday.startDate;
      const endDate =
        fixtureDate > matchday.endDate
          ? fixtureDate
          : matchday.endDate;

      if (
        startDate.getTime() !== matchday.startDate.getTime() ||
        endDate.getTime() !== matchday.endDate.getTime()
      ) {
        matchday = await this.prisma.matchday.update({
          where: { id: matchday.id },
          data: { startDate, endDate },
        });
      }
    }

    const status = fixture?.fixture?.status?.short;
    const live = this.readLiveClock(fixture);
    const finished = ['FT', 'AET', 'PEN'].includes(status);
    const homeGoals = fixture?.goals?.home;
    const awayGoals = fixture?.goals?.away;
    const homeScore =
      finished &&
      Number.isInteger(homeGoals) &&
      homeGoals >= 0 &&
      homeGoals <= 30
        ? homeGoals
        : null;
    const awayScore =
      finished &&
      Number.isInteger(awayGoals) &&
      awayGoals >= 0 &&
      awayGoals <= 30
        ? awayGoals
        : null;

    const { existingMatch } = await this.prisma.$transaction(
      async (tx) => {
        const existingMatch = await tx.match.findUnique({
          where: { apiId: fixtureId },
        });

        if (existingMatch) {
          await lockMatchForPrizeSafeUpdate(tx, existingMatch.id);
        }

        const apiFinished =
          finished && homeScore !== null && awayScore !== null;
        const recordedResult =
          existingMatch !== null &&
          existingMatch.finished &&
          existingMatch.scoredAt !== null &&
          existingMatch.homeScore !== null &&
          existingMatch.awayScore !== null &&
          !apiFinished
            ? existingMatch
            : null;

        const savedMatch = await tx.match.upsert({
          where: { apiId: fixtureId },
          update: {
            date: recordedResult ? recordedResult.date : fixtureDate,
            homeScore: recordedResult ? recordedResult.homeScore : homeScore,
            awayScore: recordedResult ? recordedResult.awayScore : awayScore,
            finished: recordedResult ? true : apiFinished,
            homeTeamId,
            awayTeamId,
            matchdayId: matchday.id,
            leagueId,
            statusShort: recordedResult
              ? recordedResult.statusShort
              : live.statusShort,
            elapsed: recordedResult
              ? recordedResult.elapsed
              : live.elapsed,
            extraTime: recordedResult
              ? recordedResult.extraTime
              : live.extraTime,
            liveAt: recordedResult
              ? recordedResult.liveAt
              : live.liveAt,
          },
          create: {
            apiId: fixtureId,
            date: fixtureDate,
            homeScore,
            awayScore,
            finished: finished && homeScore !== null && awayScore !== null,
            homeTeamId,
            awayTeamId,
            matchdayId: matchday.id,
            leagueId,
            statusShort: live.statusShort,
            elapsed: live.elapsed,
            extraTime: live.extraTime,
            liveAt: live.liveAt,
          },
        });

        if (
          savedMatch.finished &&
          savedMatch.homeScore !== null &&
          savedMatch.awayScore !== null
        ) {
          await this.scoringService.scoreMatchInTransaction(
            tx,
            savedMatch.id,
          );
        }

        return { existingMatch };
      },
      { timeout: 20000 },
    );

    return existingMatch ? 'updated' : 'imported';
  }

  private async upsertFixtureTeam(
    team: any,
    leagueId: number,
  ) {
    const id = Number(team?.id);
    const name = String(team?.name || '').trim();

    if (!Number.isSafeInteger(id) || !name) {
      throw new BadRequestException(
        'El partido no trae un equipo válido',
      );
    }

    const shortName = String(
      team?.code || name.slice(0, 3),
    )
      .trim()
      .slice(0, 12)
      .toUpperCase();

    await this.prisma.team.upsert({
      where: { id },
      create: {
        id,
        name: name.slice(0, 180),
        shortName: shortName || 'EQP',
        logo: team?.logo || '',
        leagueId,
      },
      update: {
        name: name.slice(0, 180),
        shortName: shortName || 'EQP',
        logo: team?.logo || '',
      },
    });
  }

  private parseImportDate(
    value: string | undefined,
    fallback: Date,
  ) {
    if (!value) {
      return fallback;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException(
        'Las fechas deben usar el formato YYYY-MM-DD',
      );
    }

    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value
    ) {
      throw new BadRequestException(
        'La fecha indicada no existe',
      );
    }

    return parsed;
  }

  private utcToday() {
    const now = new Date();
    return new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
      ),
    );
  }

  private eachUtcDate(start: Date, end: Date) {
    const dates: string[] = [];
    const cursor = new Date(start);

    while (cursor <= end) {
      dates.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return dates;
  }

  private shiftYear(date: string, years: number) {
    const [year, month, day] = date.split('-').map(Number);
    const shifted = new Date(Date.UTC(year + years, month - 1, day));
    return shifted.toISOString().slice(0, 10);
  }

  private extractRoundNumber(roundName: string) {
    const numbers = roundName.match(/\d+/g);
    if (!numbers) {
      return null;
    }

    const value = Number(numbers[numbers.length - 1]);
    return Number.isSafeInteger(value) && value > 0 && value <= 200
      ? value
      : null;
  }

  private hasApiErrors(errors: unknown) {
    if (!errors) {
      return false;
    }

    if (Array.isArray(errors)) {
      return errors.length > 0;
    }

    if (typeof errors === 'object') {
      return Object.keys(errors).length > 0;
    }

    return true;
  }

  private async loadFixturesBetween(from: string, to: string) {
    const fixtures: any[] = [];
    let page = 1;
    let total = 1;

    while (page <= total && page <= 40) {
      const response = await this.client.get('/fixtures', {
        from,
        to,
        page,
      });

      if (this.hasApiErrors(response?.errors)) {
        console.warn(
          '[Total Gol] No se pudo consultar la semana de partidos.',
        );
        return { ok: false, fixtures };
      }

      const batch = Array.isArray(response?.response)
        ? response.response
        : [];
      fixtures.push(...batch);
      const reported = Number(response?.paging?.total);
      total = Number.isInteger(reported) && reported > 0 ? reported : 1;
      if (batch.length === 0) break;
      page++;
    }

    return { ok: true, fixtures };
  }

  private async loadFixturesByDate(date: string) {
    const response = await this.client.get('/fixtures', {
      date,
    });

    if (this.hasApiErrors(response?.errors)) {
      return {
        fixtures: [] as any[],
        errors: response.errors,
      };
    }

    return {
      fixtures: Array.isArray(response?.response)
        ? response.response
        : [],
      errors: null,
    };
  }

  private planDateWindow(errors: unknown) {
    const match = JSON.stringify(errors ?? '').match(
      /try from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/i,
    );

    if (!match) {
      return null;
    }

    return {
      from: match[1],
      to: match[2],
    };
  }

  private isPlanSeasonError(errors: unknown) {
    return /free plans do not have access to this season/i.test(
      JSON.stringify(errors ?? ''),
    );
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}