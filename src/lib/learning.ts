// Learning from real games.
//
// Two feedback loops, both automatic:
//
// 1. Puzzles. Each night, before the generator writes tomorrow's puzzle, it is
//    shown a few earlier daily puzzles that players loved ("more like this")
//    and a few they didn't ("avoid this"), with the reason. The judge that
//    picks the best candidate sees the same lessons. Your own verdict on
//    /admin always wins; otherwise a puzzle only counts once enough people
//    have finished it, so one odd game can't skew things.
//
// 2. The yes/no host. Answers players flagged as wrong are shown to the host
//    as corrections. Flags you confirm on /admin count straight away; flags
//    nobody reviewed count after FLAG_AUTO_ACCEPT_DAYS; dismissed flags never.
//
// Everything here is read-only and cheap; the admin page shows exactly what
// the generator and host will see.

import { db } from '@/lib/db';

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** Finished games (or ratings) a puzzle needs before players' results count. */
// Defaults suit a small group of players: one finished game or one rating is a signal.
export const MIN_PLAYS = () => envInt('LEARN_MIN_PLAYS', 1);
/** How far back to look for lessons. */
const LOOKBACK_DAYS = () => envInt('LEARN_LOOKBACK_DAYS', 90);
/** Days before an unreviewed flag counts. Set FLAG_AUTO_ACCEPT_DAYS=off to only use confirmed flags. */
function flagAutoAcceptDays(): number | null {
  if (process.env.FLAG_AUTO_ACCEPT_DAYS === 'off') return null;
  return envInt('FLAG_AUTO_ACCEPT_DAYS', 3);
}

const MAX_LIKED = 3;
const MAX_DISLIKED = 3;
const MAX_HOST_LESSONS = 6;

export interface PuzzleStats {
  date: string;
  number: number;
  theme: string;
  difficulty: string | null;
  scenario: string;
  solution: string;
  judgeScore: number | null;
  ownerVerdict: string | null;
  ownerNote: string | null;
  /** Games with at least one question, guess or give-up. */
  plays: number;
  solved: number;
  gaveUp: number;
  /** solved / (solved + gaveUp), or null if nobody finished. */
  solveRate: number | null;
  /** Average questions asked in solved games. */
  avgQuestionsToSolve: number | null;
  ratings: number;
  avgRating: number | null;
  /** A few written comments from ratings, newest first. */
  comments: string[];
  openFlags: number;
}

export type Lesson = 'liked' | 'disliked' | null;

export interface Verdict {
  lesson: Lesson;
  reasons: string[];
  /** Your own verdict decided it, not player stats. */
  byOwner: boolean;
}

/** Games where the player did something: asked, guessed or gave up. */
export const PLAYED = {
  OR: [{ questions: { gt: 0 } }, { guesses: { gt: 0 } }, { outcome: { not: 'playing' } }],
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Per-puzzle stats for daily puzzles, newest first. */
export async function getPuzzleStats(opts: { sinceDate?: string; dates?: string[] } = {}): Promise<PuzzleStats[]> {
  const where = opts.dates ? { date: { in: opts.dates } } : opts.sinceDate ? { date: { gte: opts.sinceDate } } : {};
  const puzzles = await db.dailyPuzzle.findMany({
    where,
    orderBy: { date: 'desc' },
    select: {
      date: true, number: true, theme: true, difficulty: true, scenario: true, solution: true,
      judgeScore: true, ownerVerdict: true, ownerNote: true,
    },
  });
  if (puzzles.length === 0) return [];
  const dates = puzzles.map(p => p.date);
  const ids = dates.map(d => `daily-${d}`);

  const [byOutcome, solvedQuestions, ratingAgg, comments, flags] = await Promise.all([
    db.gamePlay.groupBy({
      by: ['puzzleDate', 'outcome'],
      where: { puzzleDate: { in: dates }, ...PLAYED },
      _count: { _all: true },
    }),
    db.gamePlay.groupBy({
      by: ['puzzleDate'],
      where: { puzzleDate: { in: dates }, outcome: 'solved' },
      _avg: { questions: true },
    }),
    db.puzzleRating.groupBy({
      by: ['puzzleId'],
      where: { puzzleId: { in: ids } },
      _count: { _all: true },
      _avg: { rating: true },
    }),
    db.puzzleRating.findMany({
      where: { puzzleId: { in: ids }, feedback: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { puzzleId: true, feedback: true, rating: true },
      take: 500,
    }),
    db.gameEvent.findMany({
      where: { flagStatus: 'open', play: { puzzleDate: { in: dates } } },
      select: { play: { select: { puzzleDate: true } } },
    }),
  ]);

  return puzzles.map(p => {
    const outcomes = byOutcome.filter(o => o.puzzleDate === p.date);
    const count = (outcome: string) => outcomes.find(o => o.outcome === outcome)?._count._all ?? 0;
    const solved = count('solved');
    const gaveUp = count('gave_up');
    const plays = outcomes.reduce((sum, o) => sum + o._count._all, 0);
    const avgQ = solvedQuestions.find(s => s.puzzleDate === p.date)?._avg.questions ?? null;
    const rating = ratingAgg.find(r => r.puzzleId === `daily-${p.date}`);
    return {
      ...p,
      plays,
      solved,
      gaveUp,
      solveRate: solved + gaveUp > 0 ? solved / (solved + gaveUp) : null,
      avgQuestionsToSolve: avgQ === null ? null : round1(avgQ),
      ratings: rating?._count._all ?? 0,
      avgRating: rating?._avg.rating == null ? null : round1(rating._avg.rating),
      comments: comments
        .filter(c => c.puzzleId === `daily-${p.date}` && c.feedback)
        .slice(0, 3)
        .map(c => `${c.rating}/5: ${c.feedback!.slice(0, 200)}`),
      openFlags: flags.filter(f => f.play.puzzleDate === p.date).length,
    };
  });
}

/** Decide whether a puzzle is a "more like this", an "avoid this", or not enough data yet. */
export function verdictFor(s: PuzzleStats): Verdict {
  if (s.ownerVerdict === 'great' || s.ownerVerdict === 'bad') {
    return {
      lesson: s.ownerVerdict === 'great' ? 'liked' : 'disliked',
      reasons: [s.ownerNote ? `The editor's note: ${s.ownerNote}` : `The editor marked it ${s.ownerVerdict}.`],
      byOwner: true,
    };
  }
  if (s.ownerVerdict === 'ok') return { lesson: null, reasons: ['You marked it OK.'], byOwner: true };

  const min = MIN_PLAYS();
  const finished = s.solved + s.gaveUp;
  const enoughGames = finished >= min;
  const enoughRatings = s.ratings >= Math.max(1, Math.ceil(min / 2));
  const bad: string[] = [];
  const good: string[] = [];

  if (enoughRatings && s.avgRating !== null) {
    if (s.avgRating <= 3) bad.push(`players rated it ${s.avgRating}/5`);
    if (s.avgRating >= 4) good.push(`players rated it ${s.avgRating}/5`);
  }
  if (enoughGames && s.solveRate !== null) {
    const pct = Math.round(s.solveRate * 100);
    if (s.solveRate < 0.2) bad.push(`only ${pct}% of players solved it; most gave up, so it was probably unfair or too obscure`);
    else if (s.solveRate >= 0.8 && s.avgQuestionsToSolve !== null && s.avgQuestionsToSolve < 6) {
      bad.push(`players solved it in about ${s.avgQuestionsToSolve} question${s.avgQuestionsToSolve === 1 ? '' : 's'}, so it was too easy`);
    } else if (s.solveRate >= 0.3) {
      good.push(`${pct}% solved it${s.avgQuestionsToSolve !== null ? ` in about ${s.avgQuestionsToSolve} questions` : ''}`);
    }
  }

  // Low ratings or an unsolvable puzzle outweigh anything good.
  if (bad.length) return { lesson: 'disliked', reasons: bad, byOwner: false };
  // "Loved" needs good ratings, not just a fair solve rate.
  if (good.length && enoughRatings && (s.avgRating ?? 0) >= 4) return { lesson: 'liked', reasons: good, byOwner: false };
  return {
    lesson: null,
    reasons: [enoughGames || enoughRatings ? 'Players were lukewarm; not used as an example.' : `Not enough games yet (needs ${min} finished).`],
    byOwner: false,
  };
}

function since(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * The block added to the generator's (and judge's) prompt: puzzles players
 * loved and ones they didn't, with why. Empty until there's enough data.
 */
export async function buildGeneratorFeedback(): Promise<string> {
  const stats = await getPuzzleStats({ sinceDate: since(LOOKBACK_DAYS()) });
  const judged = stats.map(s => ({ s, v: verdictFor(s) }));
  // Your verdicts first, then newest first (stats are already newest first).
  const pick = (lesson: Lesson, max: number) => judged
    .filter(j => j.v.lesson === lesson)
    .sort((a, b) => Number(b.v.byOwner) - Number(a.v.byOwner))
    .slice(0, max);
  const liked = pick('liked', MAX_LIKED);
  const disliked = pick('disliked', MAX_DISLIKED);
  if (liked.length === 0 && disliked.length === 0) return '';

  const entry = ({ s, v }: { s: PuzzleStats; v: Verdict }) => {
    const lines = [
      `- Scenario: ${clip(s.scenario, 400)}`,
      `  Solution: ${clip(s.solution, 400)}`,
      `  Why: ${v.reasons.join('; ').replace(/[.!\s]+$/, '')}.`,
    ];
    if (s.comments.length) lines.push(`  Player comments: ${s.comments.join(' | ')}`);
    return lines.join('\n');
  };

  const parts = ['LESSONS FROM REAL PLAYERS (earlier daily puzzles and how they went):'];
  if (liked.length) {
    parts.push(`Players loved these. Aim for the same quality and kind of aha, but write something new; never reuse their idea:\n${liked.map(entry).join('\n')}`);
  }
  if (disliked.length) {
    parts.push(`Players did not enjoy these. Avoid the problems named:\n${disliked.map(entry).join('\n')}`);
  }
  return parts.join('\n\n');
}

export interface HostCorrection {
  id: string;
  scenario: string;
  question: string;
  answer: string;
  shouldBe: string;
  note: string | null;
  status: string;
  createdAt: Date;
}

/** Flags that count as corrections for the host right now. */
export async function getHostCorrections(): Promise<HostCorrection[]> {
  const autoDays = flagAutoAcceptDays();
  const statusFilter = autoDays === null
    ? [{ flagStatus: 'confirmed' }]
    : [
        { flagStatus: 'confirmed' },
        { flagStatus: 'open', flaggedAt: { lte: new Date(Date.now() - autoDays * 86_400_000) } },
      ];
  const events = await db.gameEvent.findMany({
    where: { kind: 'question', OR: statusFilter },
    // Confirmed first ("confirmed" sorts before "open"), then newest.
    orderBy: [{ flagStatus: 'asc' }, { flaggedAt: 'desc' }],
    take: MAX_HOST_LESSONS,
    select: {
      id: true, text: true, answer: true, flaggedAnswer: true, flagNote: true, flagStatus: true, createdAt: true,
      play: { select: { scenario: true } },
    },
  });
  return events
    .filter(e => e.text && e.answer && e.flaggedAnswer && e.flaggedAnswer !== e.answer)
    .map(e => ({
      id: e.id,
      scenario: e.play.scenario,
      question: e.text!,
      answer: e.answer!,
      shouldBe: e.flaggedAnswer!,
      note: e.flagNote,
      status: e.flagStatus ?? 'open',
      createdAt: e.createdAt,
    }));
}

export function hostLessonsText(corrections: HostCorrection[]): string {
  if (corrections.length === 0) return '';
  const items = corrections.map(c => [
    `- Puzzle: ${clip(c.scenario, 200)}`,
    `  Question: ${c.question}`,
    `  The host said ${c.answer}; it should have been ${c.shouldBe}.${c.note ? ` (${clip(c.note, 200)})` : ''}`,
  ].join('\n'));
  return `PAST MISTAKES TO LEARN FROM (from other puzzles; players reported these answers as wrong). Apply the same judgement, not the same answers:\n${items.join('\n')}`;
}

// The host runs on every question, so cache its lessons briefly per server instance.
let hostCache: { text: string; at: number } | null = null;
const HOST_CACHE_MS = 10 * 60_000;

/** Lessons for the host prompt. Never throws; empty without a database. */
export async function getHostLessons(): Promise<string> {
  if (!process.env.DATABASE_URL || process.env.HOST_LESSONS === 'off') return '';
  if (hostCache && Date.now() - hostCache.at < HOST_CACHE_MS) return hostCache.text;
  try {
    const text = hostLessonsText(await getHostCorrections());
    hostCache = { text, at: Date.now() };
    return text;
  } catch (error) {
    console.error('Could not load host lessons:', error);
    hostCache = { text: '', at: Date.now() };
    return '';
  }
}
