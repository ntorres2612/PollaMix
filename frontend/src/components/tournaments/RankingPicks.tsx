import { teamNameEs } from "@/lib/team-name";
import { RankingPick } from "@/lib/tournaments";

function selectionLabel(selection: RankingPick["selection"]) {
  if (selection === "HOME") return "Local";
  if (selection === "AWAY") return "Visitante";
  if (selection === "DRAW") return "Empate";
  return "Sin pronóstico";
}

export default function RankingPicks({
  picks,
}: {
  picks: RankingPick[];
}) {
  if (picks.length === 0) {
    return (
      <p className="text-sm text-slate-400">
        Sin pronóstico
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {picks.map((pick) => (
        <li
          key={pick.matchId}
          className="flex items-center justify-between gap-3 rounded-xl bg-slate-950/60 px-3 py-2"
        >
          <div className="min-w-0">
            <p className="truncate text-sm text-white">
              {teamNameEs(pick.homeTeam)} vs {teamNameEs(pick.awayTeam)}
            </p>
            <p className="text-xs font-semibold text-slate-300">
              {selectionLabel(pick.selection)}
            </p>
          </div>
          <p className="shrink-0 text-sm font-black text-white">
            {pick.points}
            <span className="ml-1 text-xs font-bold text-slate-400">
              pts
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}
