import TeamLogo from "@/components/match/TeamLogo";
import { teamNameEs } from "@/lib/team-name";
import {
  RankingPick,
  TournamentRankingEntry,
} from "@/lib/tournaments";

function signLetter(sign: RankingPick["selection"] | RankingPick["result"]) {
  if (sign === "HOME") return "L";
  if (sign === "DRAW") return "E";
  if (sign === "AWAY") return "V";
  return "";
}

function shortName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return parts;
  return [parts[0], parts[1]];
}

export default function RankingSheet({
  ranking,
  currentUserId,
}: {
  ranking: TournamentRankingEntry[];
  currentUserId?: number;
}) {
  const matches = ranking[0]?.picks ?? [];

  if (ranking.length === 0) {
    return (
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-10 text-center text-slate-400">
        Todavía no hay pronósticos pagados.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[10px] font-medium text-slate-300 lg:text-sm">
        L local, E empate, V visitante. La celda roja es un acierto.
      </p>
      <div className="overflow-x-auto rounded-2xl border border-white/15 bg-[#071321]">
        <table className="w-max border-collapse text-[10px] lg:w-full lg:min-w-[880px] lg:text-sm">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th className="sticky left-0 z-20 w-[4.5rem] bg-slate-900 px-1.5 py-1.5 text-left align-bottom text-[9px] font-bold uppercase tracking-wider text-slate-300 lg:w-56 lg:px-4 lg:py-3 lg:text-xs">
                Jugador
              </th>
              {matches.map((match) => {
                const home = teamNameEs(match.homeTeam);
                const away = teamNameEs(match.awayTeam);

                return (
                  <th
                    key={match.matchId}
                    className="w-9 border-l border-white/10 px-0.5 py-1 text-center align-bottom lg:w-28 lg:px-2 lg:py-3"
                    title={`${home} vs ${away}`}
                  >
                    <div className="flex h-4 items-center justify-center gap-0.5 lg:h-8 lg:gap-1">
                      <TeamLogo src={match.homeLogo} name={home} size="h-3.5 w-3.5 lg:h-7 lg:w-7" />
                      <TeamLogo src={match.awayLogo} name={away} size="h-3.5 w-3.5 lg:h-7 lg:w-7" />
                    </div>
                    <p className="mt-1 hidden truncate text-xs font-semibold leading-4 text-white lg:block" title={home}>
                      {home}
                    </p>
                    <p className="hidden truncate text-xs font-semibold leading-4 text-slate-300 lg:block" title={away}>
                      {away}
                    </p>
                    <p className="mt-0.5 text-[10px] font-black leading-3 text-red-300 lg:mt-1 lg:text-sm lg:leading-4">
                      {match.score ?? "vs"}
                    </p>
                  </th>
                );
              })}
              <th className="sticky right-0 z-20 w-8 border-l border-white/10 bg-slate-900 px-0.5 py-1.5 text-center align-bottom text-[9px] font-bold uppercase tracking-wider text-slate-300 lg:w-16 lg:px-2 lg:py-3 lg:text-xs">
                Pts
              </th>
            </tr>
            <tr className="border-t border-white/10 bg-[#071321] text-white">
              <th className="sticky left-0 z-20 h-8 bg-[#071321] px-1.5 text-left align-middle text-[9px] font-bold uppercase tracking-wider text-red-400 lg:h-12 lg:px-4 lg:text-xs">
                Resultado
              </th>
              {matches.map((match) => (
                <th
                  key={match.matchId}
                  className="h-8 border-l border-white/10 text-center align-middle text-[11px] font-black leading-none text-white lg:h-12 lg:text-base"
                >
                  {signLetter(match.result) || "—"}
                </th>
              ))}
              <th className="sticky right-0 z-20 h-8 border-l border-white/10 bg-[#071321] lg:h-12" />
            </tr>
          </thead>
          <tbody>
            {ranking.map((player) => {
              const isCurrentUser =
                currentUserId === (player.userId ?? player.id);
              const picks = player.picks ?? [];
              const rowBg = isCurrentUser ? "bg-[#2a1216]" : "bg-[#071321]";
              const [givenName, surname] = shortName(player.name);

              return (
                <tr
                  key={player.id}
                  id={`ranking-${player.id}`}
                  className={`border-t border-white/10 ${rowBg}`}
                >
                  <th className={`sticky left-0 z-10 h-9 px-1.5 text-left align-middle font-bold lg:h-14 lg:px-4 ${rowBg}`} title={player.name}>
                    <span className="flex items-center gap-1 lg:gap-3">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-black leading-none lg:h-7 lg:w-7 lg:text-xs ${
                          player.position <= 3
                            ? "bg-red-600 text-white"
                            : "bg-white/10 text-slate-300"
                        }`}
                      >
                        {player.position}
                      </span>
                      <span className="min-w-0 text-left">
                        <span className="block truncate text-[10px] leading-3 text-white lg:hidden">
                          {givenName}
                        </span>
                        {surname && (
                          <span className="block truncate text-[10px] leading-3 text-slate-200 lg:hidden">
                            {surname}
                          </span>
                        )}
                        <span className="hidden truncate text-sm leading-5 text-white lg:block">
                          {[givenName, surname].filter(Boolean).join(" ")}
                        </span>
                        {isCurrentUser && (
                          <span className="block text-[9px] font-semibold leading-3 text-red-400 lg:text-[11px] lg:leading-4">
                            Tú
                          </span>
                        )}
                      </span>
                    </span>
                  </th>
                  {picks.map((pick) => {
                    const letter = signLetter(pick.selection);
                    const hit = Boolean(
                      pick.result && pick.selection === pick.result,
                    );

                    return (
                      <td
                        key={pick.matchId}
                        className="h-9 border-l border-white/10 text-center align-middle lg:h-14"
                      >
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-black leading-none lg:h-8 lg:w-8 lg:rounded-lg lg:text-sm ${
                            hit
                              ? "bg-red-600 text-white"
                              : "bg-slate-800 text-white ring-1 ring-white/25"
                          }`}
                        >
                          {letter || "·"}
                        </span>
                      </td>
                    );
                  })}
                  <td className={`sticky right-0 z-10 h-9 border-l border-white/10 text-center align-middle text-[11px] font-black tabular-nums leading-none text-white lg:h-14 lg:text-base ${rowBg}`}>
                    {player.points}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
