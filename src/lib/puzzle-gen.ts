// Puzzle generation and quality judging.
//
// Free play uses generatePuzzle() for one quick puzzle. The daily puzzle uses
// generateBestPuzzle(): several candidates in parallel, then a second AI pass
// scores them for fairness, consistency and "aha", and the best one wins.

import { chatCompletion, extractJson } from '@/lib/ai';

export const THEMES = ['crime', 'dark horror', 'logic'] as const;
export type PuzzleTheme = (typeof THEMES)[number];

export const THEME_PROMPTS: Record<PuzzleTheme, string> = {
  crime: `A suspicious event — a crime or seemingly criminal situation with a clear, logical explanation. Think motives, alibis, red herrings, and unexpected innocence.`,
  'dark horror': `A dark, unsettling scenario with a chilling but perfectly logical explanation. Think psychological horror, not supernatural — the horror comes from understanding what really happened.`,
  logic: `A situation that seems impossible or paradoxical but makes complete sense once you understand the hidden context or constraint. Pure reasoning, no gore needed.`,
};

export function isTheme(value: unknown): value is PuzzleTheme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export interface GeneratedPuzzle {
  scenario: string;
  solution: string;
}

export class GenerationError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

function generatorPrompt(theme: PuzzleTheme, avoid: string[]): string {
  const avoidBlock = avoid.length > 0
    ? `\n\nDo NOT resemble any of these recent puzzles:\n${avoid.map(s => `- ${s}`).join('\n')}`
    : '';

  return `You create lateral thinking puzzles with satisfying "aha" moments.

THEME: ${THEME_PROMPTS[theme]}

RULES:
1. The scenario describes a surprising situation — NOT the solution
2. The solution must be discoverable through yes/no questions
3. No direct contradictions — scenario must be technically true
4. No lying as objective fact — narrator cannot state falsehoods
5. Reactions must logically fit the cause
6. Solution must give a clear "aha" moment
7. Be original — no famous puzzle variations
8. Keep the scenario concise (2-3 sentences)
9. Aim for solvability in about 15-25 questions for a thoughtful player${avoidBlock}

Return ONLY valid JSON, no markdown fences, no explanation:
{"scenario": "A surprising situation.", "solution": "The logical explanation."}`;
}

/** Generate one puzzle. Throws GenerationError on failure. */
export async function generatePuzzle(
  theme: PuzzleTheme,
  opts: { temperature?: number; avoid?: string[] } = {}
): Promise<GeneratedPuzzle> {
  const result = await chatCompletion({
    system: generatorPrompt(theme, opts.avoid ?? []),
    user: `Create a ${theme} lateral thinking puzzle. Return ONLY the JSON object.`,
    temperature: opts.temperature ?? 0.8,
    maxTokens: 2000,
    timeoutMs: 60_000,
  });

  if (!result.ok) throw new GenerationError(result.error, result.status);

  let content = result.content;
  // Some models put the answer only in reasoning_content
  if (!content.trim() && result.reasoning) {
    const match = result.reasoning.match(/\{[\s\S]*"scenario"[\s\S]*?"solution"[\s\S]*?\}/);
    if (match) content = match[0];
  }

  const parsed = extractJson(content);
  const scenario = typeof parsed?.scenario === 'string' ? parsed.scenario.trim() : '';
  const solution = typeof parsed?.solution === 'string' ? parsed.solution.trim() : '';

  if (!scenario || !solution) {
    console.error('Unusable puzzle from model:', content.substring(0, 200));
    throw new GenerationError('AI response did not contain a valid puzzle.');
  }

  return { scenario, solution };
}

export interface JudgedCandidate extends GeneratedPuzzle {
  score: number | null;
  fatalFlaw: boolean;
  notes: string;
}

const JUDGE_PROMPT = `You are a strict editor for a daily lateral thinking puzzle that two people will play together. You will receive several candidate puzzles, each with a scenario (shown to players) and a hidden solution.

Score each candidate from 0 to 100 on:
- CONSISTENCY: every statement in the scenario is literally true given the solution. No cheats or lies.
- FAIRNESS: a thoughtful player can reach the solution with yes/no questions (about 15-30). The solution is the single best explanation, not one of many.
- AHA: the solution is surprising yet obvious in hindsight.
- ORIGINALITY: not a retelling of a well-known classic lateral thinking puzzle.
- CLARITY: the scenario is short, clear and intriguing.

Set "fatalFlaw" to true if the scenario contradicts the solution, the solution is arbitrary or unguessable, or it is a famous existing puzzle.

Return ONLY valid JSON, no markdown fences:
{"evaluations": [{"index": 0, "score": 0-100, "fatalFlaw": false, "notes": "one or two sentences"}]}`;

async function judgeCandidates(candidates: GeneratedPuzzle[]): Promise<JudgedCandidate[]> {
  const listing = candidates
    .map((c, i) => `CANDIDATE ${i}\nScenario: ${c.scenario}\nSolution: ${c.solution}`)
    .join('\n\n');

  const unjudged = candidates.map(c => ({ ...c, score: null, fatalFlaw: false, notes: '' }));

  const result = await chatCompletion({
    system: JUDGE_PROMPT,
    user: listing,
    temperature: 0.1,
    maxTokens: 1200,
    timeoutMs: 60_000,
  });

  if (!result.ok) {
    console.error('Judge failed:', result.error);
    return unjudged;
  }

  const parsed = extractJson(result.content || result.reasoning);
  const evaluations = Array.isArray(parsed?.evaluations) ? parsed.evaluations : [];

  return candidates.map((c, i) => {
    const e = evaluations.find((x: { index?: unknown }) => Number(x?.index) === i) as
      | { score?: unknown; fatalFlaw?: unknown; notes?: unknown }
      | undefined;
    const score = Number(e?.score);
    return {
      ...c,
      score: Number.isFinite(score) ? Math.round(Math.min(100, Math.max(0, score))) : null,
      fatalFlaw: e?.fatalFlaw === true,
      notes: typeof e?.notes === 'string' ? e.notes : '',
    };
  });
}

export interface BestPuzzle {
  chosen: JudgedCandidate;
  candidates: JudgedCandidate[];
}

/**
 * Generate `count` candidates in parallel, have the AI judge them, and return
 * the highest-scoring one without a fatal flaw. Throws if nothing usable came back.
 */
export async function generateBestPuzzle(
  theme: PuzzleTheme,
  opts: { count?: number; avoid?: string[] } = {}
): Promise<BestPuzzle> {
  const count = opts.count ?? 3;
  const settled = await Promise.allSettled(
    // Stagger the starts: the Z.ai API allows about 2 requests per second.
    Array.from({ length: count }, (_, i) =>
      new Promise(resolve => setTimeout(resolve, i * 700))
        .then(() => generatePuzzle(theme, { temperature: 0.95, avoid: opts.avoid })))
  );
  const generated = settled
    .filter((r): r is PromiseFulfilledResult<GeneratedPuzzle> => r.status === 'fulfilled')
    .map(r => r.value);

  if (generated.length === 0) {
    throw new GenerationError('All puzzle candidates failed to generate.');
  }

  const judged = generated.length > 1
    ? await judgeCandidates(generated)
    : generated.map(c => ({ ...c, score: null, fatalFlaw: false, notes: '' }));

  const ranked = [...judged].sort((a, b) => {
    if (a.fatalFlaw !== b.fatalFlaw) return a.fatalFlaw ? 1 : -1;
    return (b.score ?? -1) - (a.score ?? -1);
  });

  return { chosen: ranked[0], candidates: judged };
}
