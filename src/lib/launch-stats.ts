// Where players come from, whether they finish, and whether they come back.
// Shown on /admin. Read-only.

import { db } from '@/lib/db';
import { todayKey } from '@/lib/daily';
import { PLAYED } from '@/lib/learning';

/** An unfinished game counts as left partway once it has been idle this long. */
const IDLE_MS = 60 * 60_000;
/** Players from before source tracking, or whose browser blocked it. */
export const UNKNOWN_SOURCE = 'unknown';

export interface Game {
  id: string;
  playerId: string | null;
  puzzleId: string;
  puzzleDate: string | null;
  outcome: string;
  questions: number;
  startedAt: Date;
  updatedAt: Date;
}

export interface Outcomes {
  /** One game per player per puzzle. */
  games: number;
  solved: number;
  gaveUp: number;
  left: number;
  /** (solved + gave up) / (solved + gave up + left partway). */
  finishRate: number | null;
  /** solved / (solved + gave up). */
  solveRate: number | null;
  /** Average questions in finished games. */
  avgQuestions: number | null;
}

export interface SourceRow extends Outcomes {
  source: string;
  /** Browsers first seen in the period, whether or not they played. */
  visitors: number;
  players: number;
  returned: number;
  /** Players whose first game was before today, so they've had a chance to return. */
  couldReturn: number;
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/** One game per player per puzzle: their first finished one, else their first. */
function onePerPlayer(games: Game[]): Game[] {
  const kept = new Map<string, Game>();
  for (const g of games) {
    const key = `${g.playerId ?? g.id}|${g.puzzleId}`;
    const k = kept.get(key);
    if (!k || (k.outcome === 'playing' && g.outcome !== 'playing')) kept.set(key, g);
  }
  return [...kept.values()];
}

export function outcomes(games: Game[], now: number): Outcomes {
  const one = onePerPlayer(games);
  const finished = one.filter(g => g.outcome !== 'playing');
  const solved = one.filter(g => g.outcome === 'solved').length;
  const left = one.filter(g => g.outcome === 'playing' && now - g.updatedAt.getTime() > IDLE_MS).length;
  const avg = ratio(finished.reduce((n, g) => n + g.questions, 0), finished.length);
  return {
    games: one.length,
    solved,
    gaveUp: finished.length - solved,
    left,
    finishRate: ratio(finished.length, finished.length + left),
    solveRate: ratio(solved, finished.length),
    avgQuestions: avg === null ? null : Math.round(avg * 10) / 10,
  };
}

/** todayKey, remembered per quarter hour: it's slow to work out for every game. */
function dayLookup() {
  const cache = new Map<number, string>();
  return (date: Date) => {
    const slot = Math.floor(date.getTime() / 900_000);
    let day = cache.get(slot);
    if (!day) cache.set(slot, day = todayKey(new Date(slot * 900_000)));
    return day;
  };
}

/** How many players played on 2 or more puzzle days (starting or continuing a game). */
export function returns(games: Game[], now: number) {
  const dayOf = dayLookup();
  const today = dayOf(new Date(now));
  const days = new Map<string, Set<string>>();
  for (const g of games) {
    if (!g.playerId) continue;
    const set = days.get(g.playerId) ?? new Set<string>();
    set.add(dayOf(g.startedAt)).add(dayOf(g.updatedAt));
    days.set(g.playerId, set);
  }
  const eligible = [...days.values()].filter(set => [...set].some(d => d < today));
  return { players: days.size, couldReturn: eligible.length, returned: eligible.filter(set => set.size >= 2).length };
}

export function summarize(games: Game[], visitors: { playerId: string; source: string; firstSeenAt: Date }[], since: Date, now: number) {
  const sourceOf = new Map(visitors.map(v => [v.playerId, v.source]));
  const gamesBy = new Map<string, Game[]>();
  const visitorsBy = new Map<string, number>();
  for (const g of games) {
    const source = (g.playerId && sourceOf.get(g.playerId)) || UNKNOWN_SOURCE;
    const list = gamesBy.get(source);
    if (list) list.push(g); else gamesBy.set(source, [g]);
  }
  for (const v of visitors) {
    if (v.firstSeenAt >= since) visitorsBy.set(v.source, (visitorsBy.get(v.source) ?? 0) + 1);
  }
  const row = (source: string, list: Game[], seen: number): SourceRow =>
    ({ source, visitors: seen, ...outcomes(list, now), ...returns(list, now) });

  const sources = [...new Set([...gamesBy.keys(), ...visitorsBy.keys()])]
    .map(s => row(s, gamesBy.get(s) ?? [], visitorsBy.get(s) ?? 0))
    .sort((a, b) => b.visitors - a.visitors || b.players - a.players);
  const total = row('all', games, [...visitorsBy.values()].reduce((a, b) => a + b, 0));

  const puzzles = (source?: string) => {
    const byDate = new Map<string, Game[]>();
    for (const g of source ? gamesBy.get(source) ?? [] : games) {
      if (!g.puzzleDate) continue;
      const list = byDate.get(g.puzzleDate);
      if (list) list.push(g); else byDate.set(g.puzzleDate, [g]);
    }
    return [...byDate].sort(([a], [b]) => b.localeCompare(a)).map(([date, list]) => ({ date, ...outcomes(list, now) }));
  };
  return { sources, total, puzzles };
}

export async function getLaunchStats(days = 60) {
  const now = Date.now();
  const since = new Date(now - days * 86_400_000);
  let tracking = true;
  const [games, visitors] = await Promise.all([
    db.gamePlay.findMany({
      where: { ...PLAYED, startedAt: { gte: since } },
      orderBy: { startedAt: 'asc' },
      select: {
        id: true, playerId: true, puzzleId: true, puzzleDate: true, outcome: true,
        questions: true, startedAt: true, updatedAt: true,
      },
    }),
    db.visitor.findMany().catch(() => {
      // The table appears the next time the daily job runs.
      tracking = false;
      return [];
    }),
  ]);
  return { tracking, ...summarize(games, visitors, since, now) };
}
