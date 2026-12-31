// Game log: records each game as it's played, so you can review real games on
// /admin and the nightly generator can learn from them (see learning.ts).
//
// The API routes write the log themselves from what they actually answered,
// using the sealed puzzle token for the puzzle's identity, so a player can't
// fake results by editing their browser's saved progress.
//
// Logging must never break the game: writes run after the response is sent,
// and any failure (no database, table not created yet) is only logged.

import { randomUUID } from 'crypto';
import { after } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import type { SealedPuzzle } from '@/lib/puzzle-token';

const PLAY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPlayId(value: unknown): value is string {
  return typeof value === 'string' && PLAY_ID_RE.test(value);
}

export function loggingEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL) && process.env.GAME_LOG !== 'off';
}

/** The date of a daily puzzle id (daily-YYYY-MM-DD), or null for free play. */
export function dailyDateOf(puzzleId: string): string | null {
  const m = /^daily-(\d{4}-\d{2}-\d{2})$/.exec(puzzleId);
  return m ? m[1] : null;
}

type Mode = 'easy' | 'hard';

/** Run `work` after the response is sent. Errors are logged, never thrown. */
function later(label: string, work: () => Promise<unknown>) {
  if (!loggingEnabled()) return;
  const run = () => work().catch(error => console.error(`Game log (${label}) failed:`, error));
  try {
    after(run);
  } catch {
    // Outside a request (tests, scripts): just run it.
    void run();
  }
}

/** The player's anonymous browser id, if it looks like one. */
export function cleanPlayerId(value: unknown): string | null {
  return isPlayId(value) ? value : null;
}

const isMissingColumn = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2022';

/** Create the game row if it isn't there yet. Two requests may race to create it. */
async function ensurePlay(playId: string, puzzle: SealedPuzzle, mode: Mode, playerId: string | null) {
  const data = {
    id: playId,
    puzzleId: puzzle.id,
    puzzleDate: dailyDateOf(puzzle.id),
    theme: puzzle.theme,
    scenario: puzzle.scenario,
    mode,
  };
  const create = (withPlayer: boolean) => db.gamePlay.upsert({
    where: { id: playId },
    create: withPlayer && playerId ? { ...data, playerId } : data,
    update: {},
    select: { id: true },
  });
  try {
    // Until the daily job adds the playerId column, save the game without it.
    await create(true).catch(error => (isMissingColumn(error) ? create(false) : Promise.reject(error)));
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
  }
  // A play id belongs to one puzzle; ignore events that claim another.
  const play = await db.gamePlay.findUnique({ where: { id: playId }, select: { puzzleId: true } });
  return play?.puzzleId === puzzle.id;
}

/** Record a question and the host's answer. Returns the event id (for flagging), or null. */
export function logQuestion(input: {
  playId: unknown;
  playerId?: unknown;
  puzzle: SealedPuzzle;
  mode: Mode;
  question: string;
  answer: string;
  hint: string | null;
}): string | null {
  if (!isPlayId(input.playId) || !loggingEnabled()) return null;
  const playId = input.playId;
  const eventId = randomUUID();
  later('question', async () => {
    if (!(await ensurePlay(playId, input.puzzle, input.mode, cleanPlayerId(input.playerId)))) return;
    await db.gameEvent.create({
      data: { id: eventId, playId, kind: 'question', text: input.question, answer: input.answer, hint: input.hint },
    });
    await db.gamePlay.update({
      where: { id: playId },
      data: { questions: { increment: 1 }, ...(input.hint ? { hints: { increment: 1 } } : {}) },
    });
  });
  return eventId;
}

/** Record a final-answer guess and how it was scored. */
export function logGuess(input: {
  playId: unknown;
  playerId?: unknown;
  puzzle: SealedPuzzle;
  mode: Mode;
  guess: string;
  status: 'correct' | 'partial' | 'incorrect';
  accuracy: number;
  feedback: string;
}) {
  if (!isPlayId(input.playId)) return;
  const playId = input.playId;
  later('guess', async () => {
    if (!(await ensurePlay(playId, input.puzzle, input.mode, cleanPlayerId(input.playerId)))) return;
    await db.gameEvent.create({
      data: {
        id: randomUUID(), playId, kind: 'guess', text: input.guess,
        answer: input.status, accuracy: input.accuracy, feedback: input.feedback,
      },
    });
    await db.gamePlay.update({ where: { id: playId }, data: { guesses: { increment: 1 } } });
    await db.gamePlay.updateMany({
      where: { id: playId, OR: [{ bestAccuracy: null }, { bestAccuracy: { lt: input.accuracy } }] },
      data: { bestAccuracy: input.accuracy },
    });
    if (input.status === 'correct') {
      await db.gamePlay.updateMany({
        where: { id: playId, outcome: 'playing' },
        data: { outcome: 'solved', finishedAt: new Date() },
      });
    }
  });
}

/** Record the player giving up (revealing the solution before solving it). */
export function logReveal(input: { playId: unknown; playerId?: unknown; puzzle: SealedPuzzle; mode: Mode }) {
  if (!isPlayId(input.playId)) return;
  const playId = input.playId;
  later('reveal', async () => {
    if (!(await ensurePlay(playId, input.puzzle, input.mode, cleanPlayerId(input.playerId)))) return;
    const { count } = await db.gamePlay.updateMany({
      where: { id: playId, outcome: 'playing' },
      data: { outcome: 'gave_up', finishedAt: new Date() },
    });
    if (count > 0) {
      await db.gameEvent.create({ data: { id: randomUUID(), playId, kind: 'reveal' } });
    }
  });
}
