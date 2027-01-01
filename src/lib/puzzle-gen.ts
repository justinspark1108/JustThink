// Puzzle generation and quality judging.
//
// Free play uses generatePuzzle() for one quick puzzle. The daily puzzle uses
// generateBestPuzzle(): several candidates in parallel, then a second AI pass
// scores them for fairness, consistency and "aha", and the best one wins.

import { chatCompletion, extractJson } from '@/lib/ai';
import {
  THEMES, type PuzzleTheme, type PromptOptions, type TwistType, type Difficulty,
  getPromptVersion, pickSeeds, isTwistType,
} from '@/lib/puzzle-prompts';
import { withDefaultQuestion, withQuestion } from '@/lib/question';

export { THEMES, type PuzzleTheme };

export function isTheme(value: unknown): value is PuzzleTheme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export interface GeneratedPuzzle {
  /** What players see, ending with its open question. */
  scenario: string;
  solution: string;
  /** The hidden fact in one line, when the prompt version asks for it. */
  twist?: string;
  /** The shape of the aha (v5+), used to space similar puzzles apart. */
  twistType?: TwistType;
}

export class GenerationError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

/** Parse a generator reply into a puzzle, or null if it has no usable scenario/solution. */
export function parsePuzzle(content: string, reasoning = ''): GeneratedPuzzle | null {
  let text = content;
  // Some models put the answer only in reasoning_content
  if (!text.trim() && reasoning) {
    const match = reasoning.match(/\{[\s\S]*"scenario"[\s\S]*?"solution"[\s\S]*?\}/);
    if (match) text = match[0];
  }
  const parsed = extractJson(text);
  const scenario = typeof parsed?.scenario === 'string' ? parsed.scenario.trim() : '';
  const solution = typeof parsed?.solution === 'string' ? parsed.solution.trim() : '';
  const twist = typeof parsed?.twist === 'string' ? parsed.twist.trim() : '';
  if (!scenario || !solution) return null;
  // A missing or yes/no question is replaced rather than costing us the whole puzzle.
  const question = typeof parsed?.question === 'string' ? parsed.question : undefined;
  const puzzle: GeneratedPuzzle = { scenario: withQuestion(scenario, question), solution };
  if (twist) puzzle.twist = twist;
  if (isTwistType(parsed?.twistType)) puzzle.twistType = parsed.twistType;
  return puzzle;
}

/** A positive number (timeout or token cap) from the environment, or the fallback. */
function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Generate one puzzle. Throws GenerationError on failure. */
export async function generatePuzzle(
  theme: PuzzleTheme,
  opts: { temperature?: number; avoid?: string[]; seed?: string } & PromptOptions = {}
): Promise<GeneratedPuzzle> {
  const prompt = getPromptVersion();
  const result = await chatCompletion({
    role: 'generate',
    system: prompt.system(theme, opts.avoid ?? [], opts) + (opts.playerFeedback ? `\n\n${opts.playerFeedback}` : ''),
    user: prompt.user(theme, opts.seed, opts),
    temperature: opts.temperature ?? 0.8,
    // Thinking counts toward this cap; the daily job raises it with AI_GENERATE_MAX_TOKENS.
    maxTokens: envNumber('AI_GENERATE_MAX_TOKENS', 8000),
    // Room for a thinking model writing at high effort. The daily job (GitHub Actions)
    // raises this with AI_GENERATE_TIMEOUT_MS, since DeepSeek with thinking on can take minutes.
    timeoutMs: envNumber('AI_GENERATE_TIMEOUT_MS', 120_000),
  });

  if (!result.ok) throw new GenerationError(result.error, result.status);

  const puzzle = parsePuzzle(result.content, result.reasoning);
  if (!puzzle) {
    console.error(`Unusable puzzle from model${result.truncated ? ' (cut off at the token limit)' : ''}:`, result.content.substring(0, 200));
    throw new GenerationError('AI response did not contain a valid puzzle.');
  }
  return puzzle;
}

export interface JudgedCandidate extends GeneratedPuzzle {
  score: number | null;
  fatalFlaw: boolean;
  /** The judge thinks most players would solve it in a few questions. */
  tooEasy: boolean;
  notes: string;
}

const JUDGE_PROMPT = `You are a strict editor for a daily lateral thinking puzzle that two people will play together. You will receive several candidate puzzles, each with a scenario (shown to players) and a hidden solution.

Score each candidate from 0 to 100 on:
- CONSISTENCY: every statement in the scenario is literally true given the solution. No cheats or lies.
- FAIRNESS: a thoughtful player can reach the solution with yes/no questions (about 15-30). The solution is the single best explanation, not one of many.
- AHA: one central twist makes every detail click; any other facts follow from it. Penalise leaps of faith, schemes by outsiders, legal procedure and unguessable backstory.
- DEPTH: it takes a real game to solve; the first obvious guess is not the answer. Fits the target difficulty if one is given.
- PLAUSIBILITY: every fact is common knowledge and something that really happens; nobody makes an unlikely mistake without a detail that explains it.
- ORIGINALITY: not a retelling of a well-known classic lateral thinking puzzle.
- CLARITY: the scenario is short, clear and intriguing.

Set "fatalFlaw" to true if the scenario contradicts the solution, the solution is arbitrary or unguessable, or it is a famous existing puzzle.

Set "tooEasy" to true if most players would solve it within about 5 questions: the first explanation that comes to mind is the answer, or the hidden fact is an everyday event that the scenario all but names. Score a too-easy candidate below 50.

Each scenario ends with a short question to the players. Set "badQuestion" to true if that question can be answered yes or no, doesn't fit the scenario, or gives away or hints at any part of the solution. A bad question gets replaced, so don't lower the score for it or call it a fatal flaw.

Return ONLY valid JSON, no markdown fences:
{"evaluations": [{"index": 0, "score": 0-100, "fatalFlaw": false, "tooEasy": false, "badQuestion": false, "notes": "one or two sentences"}]}`;

async function judgeCandidates(candidates: GeneratedPuzzle[], difficulty?: Difficulty, playerFeedback?: string): Promise<JudgedCandidate[]> {
  const listing = (difficulty ? `Target difficulty: ${difficulty}. Prefer the candidate that fits it.\n\n` : '') + candidates
    .map((c, i) => `CANDIDATE ${i}\nScenario: ${c.scenario}\nSolution: ${c.solution}`)
    .join('\n\n');

  const unjudged = candidates.map(c => ({ ...c, score: null, fatalFlaw: false, tooEasy: false, notes: '' }));

  const result = await chatCompletion({
    role: 'judge',
    system: playerFeedback
      ? `${JUDGE_PROMPT}\n\nWhen scoring, weigh these lessons from how real players got on with earlier puzzles:\n\n${playerFeedback}`
      : JUDGE_PROMPT,
    user: listing,
    temperature: 0.1,
    maxTokens: envNumber('AI_JUDGE_MAX_TOKENS', 4000),
    timeoutMs: envNumber('AI_JUDGE_TIMEOUT_MS', 90_000),
  });

  if (!result.ok) {
    console.error('Judge failed:', result.error);
    return unjudged;
  }

  const parsed = extractJson(result.content || result.reasoning);
  const evaluations = Array.isArray(parsed?.evaluations) ? parsed.evaluations : [];
  if (evaluations.length === 0) {
    console.error(`Judge gave no usable scores${result.truncated ? ' (ran out of tokens; raise AI_JUDGE_MAX_TOKENS)' : ''}.`);
  }

  return candidates.map((c, i) => {
    const e = evaluations.find((x: { index?: unknown }) => Number(x?.index) === i) as
      | { score?: unknown; fatalFlaw?: unknown; tooEasy?: unknown; badQuestion?: unknown; notes?: unknown }
      | undefined;
    const score = Number(e?.score);
    return {
      ...c,
      scenario: e?.badQuestion === true ? withDefaultQuestion(c.scenario) : c.scenario,
      score: Number.isFinite(score) ? Math.round(Math.min(100, Math.max(0, score))) : null,
      fatalFlaw: e?.fatalFlaw === true,
      tooEasy: e?.tooEasy === true,
      notes: typeof e?.notes === 'string' ? e.notes : '',
    };
  });
}

export interface BestPuzzle {
  chosen: JudgedCandidate;
  candidates: JudgedCandidate[];
}

/** A candidate players shouldn't get: broken, or solvable in a few questions. */
const rejected = (c: JudgedCandidate) => c.fatalFlaw || c.tooEasy;

/** Generate up to `count` candidates in parallel; a draft that fails is retried once. */
async function generateCandidates(
  theme: PuzzleTheme,
  count: number,
  opts: { avoid?: string[] } & PromptOptions,
): Promise<GeneratedPuzzle[]> {
  // A different setting per candidate, so the judge gets real alternatives.
  const seeds = pickSeeds(count * 2, Math.floor(Math.random() * 1000));
  const attempt = (i: number, seed: string) =>
    // Stagger the starts so a provider's per-second rate limit isn't hit all at once.
    new Promise(resolve => setTimeout(resolve, i * 700))
      .then(() => generatePuzzle(theme, { ...opts, temperature: 0.95, seed }))
      // A thinking model sometimes runs out of tokens before it answers; one more try.
      .catch(() => generatePuzzle(theme, { ...opts, temperature: 0.95, seed: seeds[count + i] }));
  const settled = await Promise.allSettled(Array.from({ length: count }, (_, i) => attempt(i, seeds[i])));
  return settled
    .filter((r): r is PromiseFulfilledResult<GeneratedPuzzle> => r.status === 'fulfilled')
    .map(r => r.value);
}

/**
 * Generate `count` candidates in parallel, have the AI judge them, and return
 * the highest-scoring one that is neither broken nor too easy. If every
 * candidate is rejected, one more round is written and judged with them.
 * Throws if nothing usable came back.
 */
export async function generateBestPuzzle(
  theme: PuzzleTheme,
  opts: { count?: number; avoid?: string[] } & PromptOptions = {}
): Promise<BestPuzzle> {
  const count = opts.count ?? 3;
  let generated = await generateCandidates(theme, count, opts);
  if (generated.length === 0) {
    throw new GenerationError('All puzzle candidates failed to generate.');
  }

  // Always judged, even a single candidate, so nothing reaches players unchecked.
  let judged = await judgeCandidates(generated, opts.difficulty, opts.playerFeedback);

  if (judged.every(rejected)) {
    console.error(`All ${judged.length} candidates were rejected by the judge (broken or too easy); writing another round.`);
    const more = await generateCandidates(theme, count, opts);
    if (more.length > 0) {
      generated = [...generated, ...more];
      judged = await judgeCandidates(generated, opts.difficulty, opts.playerFeedback);
    }
  }

  // Repeating a recent twist type counts against a candidate, after rejections.
  const repeats = (c: JudgedCandidate) => (c.twistType && opts.avoidTwistTypes?.includes(c.twistType) ? 1 : 0);
  const ranked = [...judged].sort((a, b) => {
    if (a.fatalFlaw !== b.fatalFlaw) return a.fatalFlaw ? 1 : -1;
    if (a.tooEasy !== b.tooEasy) return a.tooEasy ? 1 : -1;
    if (repeats(a) !== repeats(b)) return repeats(a) - repeats(b);
    return (b.score ?? -1) - (a.score ?? -1);
  });

  return { chosen: ranked[0], candidates: judged };
}
