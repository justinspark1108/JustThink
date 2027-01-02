// Browser-side helpers for the daily puzzle: saved progress, results, streaks
// and the shareable result text. Everything lives in localStorage, so it's
// per device and needs no accounts.

export type GameMode = 'easy' | 'hard';

export interface ChatMessage {
  id: string;
  /** 'result' is a judged answer whose text wasn't saved. */
  type: 'question' | 'answer' | 'error' | 'hint' | 'guess' | 'result';
  content: string;
  /** For answers: the server's id for this question, used to report a wrong answer. */
  eventId?: string;
  /** For answers: what the player reported it should have been. */
  flagged?: string;
  /** For answers to the puzzle itself: how they were judged. */
  result?: SolutionResult;
}

export interface SolutionResult {
  status: 'correct' | 'partial' | 'incorrect';
  accuracy: number;
  feedback: string;
}

/** Everything needed to resume a puzzle where the player left off. */
export interface SavedGame {
  /** Random id for this game in the server's game log. Older saves have none. */
  playId?: string;
  mode: GameMode;
  messages: ChatMessage[];
  history: { question: string; answer: string }[];
  questionCount: number;
  guesses: number;
  solutionResult: SolutionResult | null;
  /** Closest answer so far, 0 to 100, so the bulb never dims. Older saves have none. */
  bestAccuracy?: number;
  revealedSolution: string | null;
  showSolution: boolean;
  gaveUp: boolean;
  rating?: SavedRating | null;
  /** Older saves only say that a rating was sent, not which one. */
  ratingSubmitted?: boolean;
}

export interface SavedRating {
  /** 1 to 5, or 0 if an older save didn't keep it. */
  stars: number;
  commented: boolean;
}

export interface DailyResult {
  outcome: 'solved' | 'gave-up';
  questions: number;
  guesses: number;
  mode: GameMode;
  /** True if finished on the puzzle's own day (only those count for streaks). */
  onDay: boolean;
}

const GAME_PREFIX = 'justthink:game:';
export const PLAYER_KEY = 'justthink:player';
const RESULTS_KEY = 'justthink:daily-results';

function read<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or disabled: progress just won't persist.
  }
}

/** A random UUID (version 4), with a fallback for browsers without crypto.randomUUID. */
export function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Anonymous id for this browser, kept across games. It holds no personal
 * data; it lets the server count return visits and one rating per player.
 * Clearing site data or switching browsers gives a new one.
 */
export function getPlayerId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    let id = window.localStorage.getItem(PLAYER_KEY);
    if (!id) {
      id = randomId();
      window.localStorage.setItem(PLAYER_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export function loadGame(puzzleId: string): SavedGame | null {
  return read<SavedGame>(GAME_PREFIX + puzzleId);
}

/** How bright the bulb is: 0 before any answer, 4 once solved. Only judged answers count. */
export function bulbLevel(game: Pick<SavedGame, 'solutionResult' | 'bestAccuracy'> | null): number {
  if (!game?.solutionResult) return 0;
  if (game.solutionResult.status === 'correct') return 4;
  const best = Math.max(game.bestAccuracy ?? 0, game.solutionResult.accuracy);
  return best >= 65 ? 3 : best >= 50 ? 2 : 1;
}

/** What each bulb level is called where a judged answer is shown. */
export const BRIGHTNESS = ['Off', 'Low', 'Medium', 'High', 'Full'] as const;

export function saveGame(puzzleId: string, game: SavedGame) {
  write(GAME_PREFIX + puzzleId, game);
}

export function savedRating(game: SavedGame | null): SavedRating | null {
  return game?.rating ?? (game?.ratingSubmitted ? { stars: 0, commented: true } : null);
}

export function loadResults(): Record<string, DailyResult> {
  return read<Record<string, DailyResult>>(RESULTS_KEY) ?? {};
}

export function saveResult(date: string, result: DailyResult) {
  const results = loadResults();
  // Keep the first finish for a day; replaying doesn't change the record.
  if (results[date]) return;
  results[date] = result;
  write(RESULTS_KEY, results);
}

function previousDay(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Consecutive days solved, ending today (or yesterday, if today isn't solved
 * yet, so the streak doesn't look broken before you've played).
 */
export function currentStreak(today: string, results = loadResults()): number {
  let day = today;
  let streak = 0;
  const counts = (d: string) => results[d]?.outcome === 'solved' && results[d]?.onDay !== false;
  if (!counts(today)) day = previousDay(today);
  while (counts(day)) {
    streak++;
    day = previousDay(day);
  }
  return streak;
}

export function shareText(opts: {
  number: number;
  theme: string;
  result: DailyResult;
  streak: number;
  url: string;
}): string {
  const { number, theme, result, streak, url } = opts;
  const q = `${result.questions} question${result.questions === 1 ? '' : 's'}`;
  const g = `${result.guesses} guess${result.guesses === 1 ? '' : 'es'}`;
  const line = result.outcome === 'solved'
    ? `🧠 Solved in ${q}, ${g}`
    : `🏳️ Gave up after ${q}`;
  const modeLabel = result.mode === 'easy' ? 'Easy' : 'Hard';
  const theme_ = theme.replace(/\b\w/g, c => c.toUpperCase());

  return [
    `just think #${number} · ${theme_} · ${modeLabel}`,
    line,
    streak > 1 ? `🔥 ${streak}-day streak` : null,
    url,
  ].filter(Boolean).join('\n');
}
