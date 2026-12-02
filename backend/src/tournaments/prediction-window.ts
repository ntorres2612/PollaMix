export const PREDICTION_CLOSE_LEAD_MS = 10 * 60 * 1000;

export function closeAtFromKickoffs(kickoffs: Date[]): Date | null {
  const times = kickoffs
    .map((kickoff) => kickoff.getTime())
    .filter((time) => Number.isFinite(time));

  if (times.length === 0) {
    return null;
  }

  return new Date(Math.min(...times) - PREDICTION_CLOSE_LEAD_MS);
}
