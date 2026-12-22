// scoring.js — Grand Prix points and standings.
export const GP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1, 0, 0];

export function pointsFor(position) {
  return GP_POINTS[position - 1] ?? 0;
}

/** Sort cup standings: points desc, then best finish, then name for stability. */
export function cupStandings(entries) {
  return [...entries].sort((a, b) =>
    b.points - a.points || a.bestFinish - b.bestFinish || a.name.localeCompare(b.name));
}
