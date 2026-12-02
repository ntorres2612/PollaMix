"use client";

import { useEffect, useState } from "react";

import Header from "@/components/layout/Header";
import TournamentRanking from "@/components/tournaments/TournamentRanking";

import { getCurrentUser } from "@/lib/auth";
import GuestPitch from "@/components/home/GuestPitch";
import {
  getCurrentPlayerTournament,
  getJornadas,
  JornadaOption,
} from "@/lib/tournaments";

function formatJornadaDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export default function ClasificacionPage() {
  const [jornadas, setJornadas] = useState<JornadaOption[]>([]);
  const [tournament, setTournament] =
    useState<JornadaOption | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [currentUserId, setCurrentUserId] =
    useState<number | undefined>(undefined);
  const [viewer, setViewer] = useState<ReturnType<typeof getCurrentUser> | undefined>(undefined);

  useEffect(() => {
    const user = getCurrentUser();
    setViewer(user);

    if (!user) {
      setLoading(false);
      return;
    }

    async function load() {
      try {
        setLoading(true);
        setError("");

        setCurrentUserId(user?.id);

        const [currentTournament, available] = await Promise.all([
          getCurrentPlayerTournament(),
          getJornadas(),
        ]);

        setJornadas(available);
        setTournament(
          available.find((item) => item.id === currentTournament?.id) ??
            available[0] ??
            null,
        );
      } catch (err) {
        console.error(
          "Error cargando clasificación:",
          err,
        );

        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar la clasificación.",
        );
      } finally {
        setLoading(false);
      }
    }

    load();
  }, []);

  if (viewer === null) {
    return (
      <main className="min-h-screen bg-[#071321] text-white">
        <Header />
        <div className="pt-[calc(5rem+env(safe-area-inset-top))]">
          <GuestPitch
            title="La clasificación es para los jugadores"
            lead="Inicia sesión para ver las posiciones y los puntos. Sin cuenta no mostramos quién va ganando."
          />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#071321] text-white">
      <Header />

      <div className="mx-auto max-w-7xl px-4 pb-16 pt-[calc(7rem+env(safe-area-inset-top))] sm:px-6">
        <section className="mb-6">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-red-400">
            Clasificación
          </p>

          <h1 className="mt-1 text-xl font-black lg:mt-2 lg:text-4xl">
            Ranking de la Polla
          </h1>

          <p className="mt-3 max-w-2xl text-slate-400">
            Consulta la posición, el pronóstico de cada partido y los puntos de los participantes.
          </p>
        </section>

        {loading && (
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-10 text-center">
            <p className="text-slate-400">
              Cargando clasificación...
            </p>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-red-500/30 bg-red-950/30 p-6 text-red-300">
            {error}
          </div>
        )}

        {!loading &&
          !error &&
          !tournament && (
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-10 text-center">
              <h2 className="text-xl font-bold text-white">
                No hay jornadas
              </h2>

              <p className="mt-2 text-slate-400">
                Todavía no hay una jornada para mostrar la clasificación.
              </p>
            </div>
          )}

        {!loading &&
          !error &&
          tournament && (
            <section>
              <div className="mb-4 rounded-2xl border border-white/15 bg-slate-900/60 p-4">
                <label className="block max-w-xl" htmlFor="jornada">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    Jornada
                  </span>
                  <select
                    id="jornada"
                    value={tournament.id}
                    onChange={(event) => {
                      const next = jornadas.find(
                        (item) => item.id === Number(event.target.value),
                      );
                      if (next) setTournament(next);
                    }}
                    className="mt-2 w-full rounded-xl border border-white/30 bg-slate-950 px-3 py-2.5 text-sm font-bold text-white outline-none focus:border-red-500"
                  >
                    {jornadas.map((jornada) => (
                      <option key={jornada.id} value={jornada.id}>
                        {jornada.name}
                        {formatJornadaDate(jornada.firstMatchAt)
                          ? ` · ${formatJornadaDate(jornada.firstMatchAt)}`
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <p className="mt-3 text-sm text-slate-400">
                  Temporada {tournament.season}
                </p>
              </div>

              <TournamentRanking
                tournamentId={tournament.id}
                currentUserId={currentUserId}
                showHeading={false}
              />
            </section>
          )}
      </div>

    </main>
  );
}