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

// Two stages, switched with LEARN_STAGE (set it in Vercel and in the GitHub
// workflow's variables):
//   friends (default): a handful of people you trust. One finished game or
//     one rating counts, and unreviewed "wrong answer" reports count after 3 days.
//   public: strangers, some of whom will troll. A puzzle needs 10 different
//     players before their results count, and only reports you confirm count.
// Each number can also be set on its own (LEARN_MIN_PLAYS, LEARN_MIN_RATINGS,
// FLAG_AUTO_ACCEPT_DAYS), which wins over the stage.
export type LearnStage = 'friends' | 'public';

/**
 * Owner review (LEARN_REQUIRE_REVIEW, on unless set to "off"): lessons drafted
 * from player results wait for your approval on /admin before the puzzle
 * writer sees them, and only "wrong answer" reports you confirm teach the host.
 * Your own Great / Bad verdicts always count straight away.
 */
export const reviewRequired = () => process.env.LEARN_REQUIRE_REVIEW !== 'off';
export const learnStage = (): LearnStage => (process.env.LEARN_STAGE === 'public' ? 'public' : 'friends');
const STAGE_DEFAULTS = {
  friends: { minPlays: 1, minRatings: 1, flagDays: 3 as number | null },
  public: { minPlays: 10, minRatings: 10, flagDays: null as number | null },
};

/** Different players who must finish a puzzle before its solve rate counts. */
export const MIN_PLAYS = () => envInt('LEARN_MIN_PLAYS', STAGE_DEFAULTS[learnStage()].minPlays);
/** Different players who must rate a puzzle before its rating counts. */
export const MIN_RATINGS = () => envInt('LEARN_MIN_RATINGS', STAGE_DEFAULTS[learnStage()].minRatings);
/** How far back to look for lessons. */
const LOOKBACK_DAYS = () => envInt('LEARN_LOOKBACK_DAYS', 90);
/** Days before an unreviewed flag counts; null means only confirmed flags count. */
function flagAutoAcceptDays(): number | null {
  if (reviewRequired()) return null;
  const raw = process.env.FLAG_AUTO_ACCEPT_DAYS;
  if (raw === 'off') return null;
  if (raw === undefined || raw === '') return STAGE_DEFAULTS[learnStage()].flagDays;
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
  lessonApproval: string | null;
  /** Different players who asked, guessed or gave up (one game each; see below). */
  plays: number;
  solved: number;
  gaveUp: number;
  /** solved / (solved + gaveUp), or null if nobody finished. */
  solveRate: number | null;
  /** Average questions asked in solved games. */
  avgQuestionsToSolve: number | null;
  /** Different players who rated it. */
  ratings: number;
  /** The typical (median) rating, so one troll's 1 or 5 can't swing it. */
  avgRating: number | null;
  /** Written comments waiting for your approval. */
  pendingComments: number;
  /** A few written comments you approved, newest first. Only these reach the AI. */
  comments: string[];
  openFlags: number;
}

export type Lesson = 'liked' | 'disliked' | null;

export interface Verdict {
  lesson: Lesson;
  reasons: string[];
  /** Your own verdict decided it, not player stats. */
  byOwner: boolean;
  /** Drafted from player results and waiting for your approval (owner review on). */
  pendingReview?: boolean;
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
      judgeScore: true, ownerVerdict: true, ownerNote: true, lessonApproval: true,
    },
  });
  if (puzzles.length === 0) return [];
  const dates = puzzles.map(p => p.date);
  const ids = dates.map(d => `daily-${d}`);

  const [plays, ratingRows, flags] = await Promise.all([
    db.gamePlay.findMany({
      where: { puzzleDate: { in: dates }, ...PLAYED },
      orderBy: { startedAt: 'asc' },
      select: { id: true, playerId: true, puzzleDate: true, outcome: true, questions: true },
    }),
    db.puzzleRating.findMany({
      where: { puzzleId: { in: ids } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, puzzleId: true, playId: true, playerId: true, rating: true, feedback: true, commentStatus: true },
    }),
    db.gameEvent.findMany({
      where: { flagStatus: 'open', play: { puzzleDate: { in: dates } } },
      select: { play: { select: { puzzleDate: true } } },
    }),
  ]);
  // In the public stage only ratings tied to a finished game count; older
  // ratings from before that rule have no playId.
  const verifiedOnly = learnStage() === 'public';

  return puzzles.map(p => {
    // One game per player: their first finished game, else their first game.
    // Replaying, or playing in several tabs, doesn't add votes.
    const byPlayer = new Map<string, (typeof plays)[number]>();
    for (const g of plays) {
      if (g.puzzleDate !== p.date) continue;
      const key = g.playerId ?? g.id;
      const kept = byPlayer.get(key);
      if (!kept || (kept.outcome === 'playing' && g.outcome !== 'playing')) byPlayer.set(key, g);
    }
    const games = [...byPlayer.values()];
    const solvedGames = games.filter(g => g.outcome === 'solved');
    const solved = solvedGames.length;
    const gaveUp = games.filter(g => g.outcome === 'gave_up').length;

    // One rating per player (their newest).
    const seen = new Set<string>();
    const ratings = ratingRows.filter(r => {
      if (r.puzzleId !== `daily-${p.date}` || (verifiedOnly && !r.playId)) return false;
      const key = r.playerId ?? r.playId ?? r.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return {
      ...p,
      plays: games.length,
      solved,
      gaveUp,
      solveRate: solved + gaveUp > 0 ? solved / (solved + gaveUp) : null,
      avgQuestionsToSolve: solved ? round1(solvedGames.reduce((n, g) => n + g.questions, 0) / solved) : null,
      ratings: ratings.length,
      avgRating: median(ratings.map(r => r.rating)),
      pendingComments: ratings.filter(r => r.feedback && r.commentStatus == null).length,
      comments: ratings
        .filter(r => r.feedback && r.commentStatus === 'approved')
        .slice(0, 3)
        .map(r => `${r.rating}/5: ${r.feedback!.slice(0, 200)}`),
      openFlags: flags.filter(f => f.play.puzzleDate === p.date).length,
    };
  });
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return round1(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * The lesson for a puzzle, including whether it still waits for your review.
 * A drafted lesson you rejected counts as no lesson.
 */
export function verdictFor(s: PuzzleStats): Verdict {
  const v = draftVerdict(s);
  if (v.byOwner || v.lesson === null || !reviewRequired()) return v;
  if (s.lessonApproval === 'rejected') {
    return { lesson: null, reasons: ['You rejected the suggested lesson.', ...v.reasons], byOwner: true, pendingReview: false };
  }
  return { ...v, pendingReview: s.lessonApproval !== 'approved' };
}

/** Decide from your verdict or player results whether a puzzle is a "more like this", an "avoid this", or neither. */
function draftVerdict(s: PuzzleStats): Verdict {
  if (s.ownerVerdict === 'great' || s.ownerVerdict === 'bad') {
    return {
      lesson: s.ownerVerdict === 'great' ? 'liked' : 'disliked',
      reasons: [s.ownerNote ? `The editor's note: ${s.ownerNote}` : `The editor marked it ${s.ownerVerdict}.`],
      byOwner: true,
    };
  }
  if (s.ownerVerdict === 'ok') return { lesson: null, reasons: ['You marked it OK.'], byOwner: true };

  const min = MIN_PLAYS();
  const minRatings = MIN_RATINGS();
  const finished = s.solved + s.gaveUp;
  const enoughGames = finished >= Math.max(1, min);
  const enoughRatings = s.ratings >= Math.max(1, minRatings);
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
    reasons: [enoughGames || enoughRatings
      ? 'Players were lukewarm; not used as an example.'
      : `Not enough players yet (needs ${min} finished games or ${minRatings} ratings from different players).`],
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
  // Lessons waiting for your approval are left out.
  const judged = stats.map(s => ({ s, v: verdictFor(s) })).filter(j => !j.v.pendingReview);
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
