// Daily puzzle: one puzzle per day, shared by everyone.
//
// The day flips at 6 AM in DAILY_TIMEZONE (default America/New_York), so
// people playing after midnight still get the same puzzle as that evening.

import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { THEMES, generateBestPuzzle, type PuzzleTheme } from '@/lib/puzzle-gen';
import { isTwistType, type Difficulty, type Tone, type TwistType } from '@/lib/puzzle-prompts';
import { buildGeneratorFeedback } from '@/lib/learning';

export const DAILY_TIMEZONE = process.env.DAILY_TIMEZONE || 'America/New_York';
/** Local hour when the next puzzle goes live. Before it, "today" is still the previous date. */
export const DAILY_SWITCH_HOUR = 6;
/** Date of puzzle #1. Earlier dates are never served. */
export const DAILY_LAUNCH_DATE = process.env.DAILY_LAUNCH_DATE || '2026-12-05';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

/** The puzzle day (YYYY-MM-DD) at `now`. */
export function todayKey(now = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: DAILY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  // Compare the clock hour rather than subtracting 6 hours, which would be an
  // hour off on the days daylight saving starts or ends.
  const hour = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: DAILY_TIMEZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now));
  return hour < DAILY_SWITCH_HOUR ? addDays(date, -1) : date;
}

function dayIndex(key: string): number {
  return Math.floor(Date.parse(`${key}T00:00:00Z`) / 86_400_000);
}

export function addDays(key: string, days: number): string {
  return new Date((dayIndex(key) + days) * 86_400_000).toISOString().slice(0, 10);
}

/** Puzzle number for a date: launch day is #1. */
export function puzzleNumber(key: string): number {
  return dayIndex(key) - dayIndex(DAILY_LAUNCH_DATE) + 1;
}

/** Themes rotate daily: crime, dark horror, logic, crime, ... */
export function themeForDate(key: string): PuzzleTheme {
  const i = ((puzzleNumber(key) - 1) % THEMES.length + THEMES.length) % THEMES.length;
  return THEMES[i];
}

// Difficulty is internal only: players see just the genre (Justin, Dec 10:
// no levels, a genre hint instead). Always medium-to-hard, harder at the end
// of the week. Logic days stay medium: reasoning puzzles are never "hard".
const WEEKDAY_DIFFICULTY: Difficulty[] = [
  'medium', // Sunday
  'medium', // Monday
  'medium', // Tuesday
  'medium', // Wednesday
  'hard',   // Thursday
  'hard',   // Friday
  'hard',   // Saturday
];

export function difficultyForDate(key: string, theme?: PuzzleTheme): Difficulty {
  if (theme === 'logic') return 'medium';
  return WEEKDAY_DIFFICULTY[new Date(`${key}T12:00:00Z`).getUTCDay()];
}

/** Sundays get a warm story for a change, unless it's a dark horror day. */
export function toneForDate(key: string, theme: PuzzleTheme): Tone | undefined {
  return new Date(`${key}T12:00:00Z`).getUTCDay() === 0 && theme !== 'dark horror' ? 'warm' : undefined;
}

/** How many days a twist type must rest before it's used again. */
const TWIST_TYPE_REST_DAYS = 7;

/** A date players may open: between launch and today, inclusive. */
export function isPlayableDate(key: string, today = todayKey()): boolean {
  return isDateKey(key) && key >= DAILY_LAUNCH_DATE && key <= today;
}

// The columns players' requests need. Listed explicitly so loading a puzzle
// never depends on newer columns (e.g. the admin verdict) that may not exist
// yet in the database until the daily job's `prisma db push` has run.
const PLAYER_FIELDS = {
  id: true, date: true, number: true, theme: true, difficulty: true,
  scenario: true, solution: true, judgeScore: true,
} as const;

export async function findDailyPuzzle(key: string) {
  return db.dailyPuzzle.findUnique({ where: { date: key }, select: PLAYER_FIELDS });
}

/**
 * Return the puzzle for `key`, generating and storing it first if needed.
 * Safe to call concurrently: if two requests race, the loser reads the
 * winner's row (the date column is unique).
 */
export async function getOrCreateDailyPuzzle(key: string) {
  const existing = await findDailyPuzzle(key);
  if (existing) return { puzzle: existing, created: false };

  // Steer away from recent puzzles so consecutive days feel different.
  const recent = await db.dailyPuzzle.findMany({
    where: { date: { lt: key } },
    orderBy: { date: 'desc' },
    take: 14,
    select: { scenario: true, twistType: true },
  });
  const avoidTwistTypes = [...new Set(recent
    .slice(0, TWIST_TYPE_REST_DAYS)
    .map(r => r.twistType)
    .filter((t): t is TwistType => isTwistType(t) && t !== 'other'))];

  const theme = themeForDate(key);
  const difficulty = difficultyForDate(key, theme);
  // What players thought of earlier puzzles. Never blocks generation.
  const playerFeedback = await buildGeneratorFeedback().catch(error => {
    console.error('Could not load player feedback:', error);
    return '';
  });
  const { chosen, candidates } = await generateBestPuzzle(theme, {
    count: 3,
    avoid: recent.map(r => r.scenario),
    difficulty,
    tone: toneForDate(key, theme),
    avoidTwistTypes,
    playerFeedback: playerFeedback || undefined,
  });

  try {
    const puzzle = await db.dailyPuzzle.create({
      data: {
        date: key,
        number: puzzleNumber(key),
        theme,
        difficulty,
        twistType: chosen.twistType ?? null,
        scenario: chosen.scenario,
        solution: chosen.solution,
        judgeScore: chosen.score,
        judgeNotes: chosen.notes || null,
        candidates: candidates as unknown as Prisma.InputJsonValue,
        feedbackUsed: playerFeedback || null,
      },
      select: PLAYER_FIELDS,
    });
    return { puzzle, created: true };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await findDailyPuzzle(key);
      if (winner) return { puzzle: winner, created: false };
    }
    throw error;
  }
}
