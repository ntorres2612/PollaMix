'use client';

import { useEffect, useState } from 'react';

import RankingSheet from '@/components/tournaments/RankingSheet';
import {
  getTournamentRanking,
  TournamentRankingEntry,
} from '@/lib/tournaments';

interface TournamentRankingProps {
  tournamentId: number;
  currentUserId?: number;
  showHeading?: boolean;
}

export default function TournamentRanking({
  tournamentId,
  currentUserId,
  showHeading = true,
}: TournamentRankingProps) {
  const [ranking, setRanking] = useState<TournamentRankingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadRanking() {
      try {
        setLoading(true);
        setError('');

        const data = await getTournamentRanking(tournamentId);

        setRanking(data);
      } catch (loadError) {
        console.error('Error cargando ranking:', loadError);

        setError(
          loadError instanceof Error
            ? loadError.message
            : 'No fue posible cargar el ranking.',
        );
      } finally {
        setLoading(false);
      }
    }

    loadRanking();
  }, [tournamentId]);

  if (loading) {
    return (
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-6">
        <p className="text-center text-slate-400">
          Cargando ranking...
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rounded-2xl border border-red-500/20 bg-red-950/20 p-6">
        <p className="text-sm text-red-400">
          {error}
        </p>
      </section>
    );
  }

  const mine = currentUserId
    ? ranking.find((player) => currentUserId === (player.userId ?? player.id))
    : undefined;

  return (
    <section className="space-y-4">
      <div>
        {showHeading && (
          <>
            <p className="text-sm font-semibold uppercase tracking-wider text-red-400">
              Clasificación
            </p>

            <h2 className="mt-1 text-2xl font-black text-white">
              Ranking de la Polla
            </h2>
          </>
        )}

        {mine && (
          <a
            href={`#ranking-${mine.id}`}
            className="mt-2 inline-block text-sm font-bold text-red-400 hover:text-red-300"
          >
            Ir a tu posición
          </a>
        )}
      </div>

      <RankingSheet ranking={ranking} currentUserId={currentUserId} />
    </section>
  );
}
