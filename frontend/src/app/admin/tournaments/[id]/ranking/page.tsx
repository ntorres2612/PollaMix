'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';

import RankingSheet from '@/components/tournaments/RankingSheet';
import Container from '@/components/ui/Container';
import { getCurrentUser, isAuthenticated } from '@/lib/auth';
import {
  getTournament,
  getTournamentRanking,
  TournamentDetail,
  TournamentRankingEntry,
} from '@/lib/tournaments';

export default function AdminTournamentRankingPage() {
  const params = useParams();
  const router = useRouter();

  const tournamentId = Number(params.id);

  const [tournament, setTournament] =
    useState<TournamentDetail | null>(null);

  const [ranking, setRanking] =
    useState<TournamentRankingEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const user = getCurrentUser();

    if (!isAuthenticated()) {
      router.replace('/login');
      return;
    }

    if (!user || user.role !== 'ADMIN') {
      router.replace('/');
      return;
    }

    async function loadRanking() {
      try {
        setLoading(true);
        setError('');

        const [detail, rankingData] =
          await Promise.all([
            getTournament(tournamentId),
            getTournamentRanking(tournamentId),
          ]);

        setTournament(detail);
        setRanking(rankingData);
      } catch (error) {
        console.error(
          'Error cargando ranking:',
          error,
        );

        setError(
          error instanceof Error
            ? error.message
            : 'No fue posible cargar el ranking.',
        );
      } finally {
        setLoading(false);
      }
    }

    loadRanking();
  }, [router, tournamentId]);

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-950 py-10 text-white">
        <Container>
          <div className="py-20 text-center text-slate-400">
            Cargando ranking...
          </div>
        </Container>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 py-10 text-white">
      <Container>
        <div className="mx-auto max-w-5xl">
          <button
            type="button"
            onClick={() =>
              router.push(
                `/admin/tournaments/${tournamentId}`,
              )
            }
            className="mb-8 text-sm font-semibold text-slate-400 hover:text-white"
          >
            ← Volver a la Polla
          </button>

          {error ? (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-red-400">
              {error}
            </div>
          ) : (
            <>
              <div className="mb-8">
                <p className="text-sm font-semibold uppercase tracking-wider text-red-400">
                  Ranking
                </p>

                <h1 className="mt-2 text-4xl font-black">
                  {tournament?.name}
                </h1>
              </div>

              <RankingSheet ranking={ranking} />
            </>
          )}
        </div>
      </Container>
    </main>
  );
}
