// How the lab scores a puzzle: an LLM judge against a fixed rubric, simple text
// metrics, and (optionally) a solver model that has to crack it with yes/no questions.

import { extractJson } from '../../src/lib/ai';
import type { ModelClient } from './providers';

export interface LabPuzzle {
  scenario: string;
  solution: string;
  twist?: string;
  twistType?: string;
}

export const DIMENSIONS = {
  coherence: 'One central twist; any other facts follow from it; no leaps',
  click: 'Surprising, and every detail snaps into place on reveal',
  depth: 'Takes a real game to solve, not two questions',
  fairness: 'Reachable with yes/no questions, no specialist knowledge, no lies',
  originality: 'Not a known classic',
  brevity: 'Short scenario, nothing decorative',
} as const;
export type Dimension = keyof typeof DIMENSIONS;

// Weights for the 0-100 overall score. Rubric 2 (after Justin's review of v3):
// "simple" became "coherent", and depth was added, because one-fact puzzles
// clicked but were too easy.
const WEIGHTS: Record<Dimension, number> = { coherence: 25, click: 25, depth: 15, fairness: 20, originality: 10, brevity: 5 };

export interface Judgement {
  scores: Record<Dimension, number>; // 1-5 each
  hiddenFacts: number;
  twist: string; // the judge's own one-line statement of the hidden fact
  classicMatch: string | null;
  flaws: string[];
  verdict: string;
  overall: number; // 0-100
  fatal: boolean;
}

export const JUDGE_SYSTEM = `You are a tough editor for a daily lateral thinking puzzle game. Players see the scenario and ask yes/no questions until they find the hidden solution. The best puzzles are small stories with one central twist that makes the player say "Ohhh, of course!", where every detail fits once the story is known.

Score the puzzle from 1 to 5 on each dimension. Use the whole scale; 3 is ordinary, 5 is rare.

coherence - Is there one central twist, with any other facts following from it, and no leap of faith?
  5: one twist plus at most two facts that depend on it; told in three sentences; once known, it is clearly the most likely explanation.
  3: holds together but has a loose end, or one fact that is a stretch.
  1: a chain of unrelated events, schemes by outsiders, legal or technical procedure, or a leap the clues don't support.
click - Is the twist surprising, yet the moment the player hears it does every detail make sense with no further explanation?
  5: unexpected and instantly satisfying. 3: makes sense but is predictable, or needs a moment's thought. 1: needs a paragraph of explanation, or leaves details unexplained.
depth - Does it take a real game to solve?
  5: about 15-25 good questions, with a turning point along the way. 3: solved in under 10 questions. 1: the first obvious guess is the answer.
fairness - Could a thoughtful player reach it in about 20 yes/no questions?
  5: natural questions lead there, and it is clearly the best explanation. 3: reachable but needs a lucky guess, or another answer fits nearly as well. 1: arbitrary, needs specialist knowledge, or the scenario states something false.
originality - 5: fresh. 3: a familiar trope with a new angle, or a common twist shape (finding a lost thing, a hidden intruder). 1: a retelling of a famous puzzle.
Also penalise in coherence or fairness: anything an average adult wouldn't know exists, and people making unlikely mistakes the scenario doesn't explain.
brevity - 5: one or two sentences, every detail matters. 3: some padding. 1: long or cluttered.

Also report:
- hiddenFacts: how many separate facts a player must discover to tell the full story (2 or 3 is the target; more than 3 is too many).
- twist: the central twist in your own words, at most 15 words.
- classicMatch: the famous puzzle it copies, or null.
- flaws: up to 3 short, specific problems (empty if none).
- verdict: one sentence a puzzle editor would write.

Return ONLY JSON, no fences:
{"scores": {"coherence": 1, "click": 1, "depth": 1, "fairness": 1, "originality": 1, "brevity": 1}, "hiddenFacts": 1, "twist": "...", "classicMatch": null, "flaws": [], "verdict": "..."}`;

export function judgeUserMessage(theme: string, p: LabPuzzle, difficulty?: string): string {
  return `Theme: ${theme}${difficulty ? `\nTarget difficulty: ${difficulty} (score depth against this target: an easy puzzle that clicks fast is doing its job)` : ''}\nScenario (shown to players): ${p.scenario}\nSolution (hidden): ${p.solution}`;
}

export function normaliseJudgement(raw: Record<string, unknown> | null): Judgement | null {
  if (!raw || typeof raw.scores !== 'object' || raw.scores === null) return null;
  const s = raw.scores as Record<string, unknown>;
  const scores = {} as Record<Dimension, number>;
  for (const d of Object.keys(DIMENSIONS) as Dimension[]) {
    const n = Number(s[d]);
    if (!Number.isFinite(n)) return null;
    scores[d] = Math.min(5, Math.max(1, Math.round(n)));
  }
  const hiddenFacts = Math.max(1, Math.round(Number(raw.hiddenFacts) || 1));
  const classicMatch = typeof raw.classicMatch === 'string' && raw.classicMatch.trim() ? raw.classicMatch.trim() : null;
  const overall = overallScore(scores);
  return {
    scores,
    hiddenFacts,
    twist: typeof raw.twist === 'string' ? raw.twist : '',
    classicMatch,
    flaws: Array.isArray(raw.flaws) ? raw.flaws.filter((f): f is string => typeof f === 'string').slice(0, 3) : [],
    verdict: typeof raw.verdict === 'string' ? raw.verdict : '',
    overall,
    fatal: classicMatch !== null || scores.fairness <= 1,
  };
}

export function overallScore(scores: Record<Dimension, number>): number {
  const total = (Object.keys(WEIGHTS) as Dimension[]).reduce((sum, d) => sum + WEIGHTS[d] * (scores[d] - 1) / 4, 0);
  return Math.round(total);
}

export async function judgePuzzle(judge: ModelClient, theme: string, p: LabPuzzle, difficulty?: string): Promise<Judgement> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await judge.complete({ system: JUDGE_SYSTEM, user: judgeUserMessage(theme, p, difficulty), temperature: 0.1, maxTokens: 1500 });
    const j = normaliseJudgement(extractJson(reply));
    if (j) return j;
  }
  throw new Error('Judge did not return usable JSON.');
}

// ---------------------------------------------------------------------------
// Text metrics: cheap, objective, and immune to a generous judge.

export interface Metrics {
  scenarioWords: number;
  solutionWords: number;
  twistWords: number | null;
}

export function words(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function metrics(p: LabPuzzle): Metrics {
  return {
    scenarioWords: words(p.scenario),
    solutionWords: words(p.solution),
    twistWords: p.twist ? words(p.twist) : null,
  };
}

// ---------------------------------------------------------------------------
// Solver simulation: a solver model plays the game against a host model that
// knows the solution. Tells you whether a puzzle is actually reachable.

export interface SolveResult {
  solved: boolean;
  questions: number;
  transcript: string[];
}

const HOST_SYSTEM = (p: LabPuzzle) => `You host a lateral thinking puzzle. You know the hidden solution and answer the player's questions.

Scenario: ${p.scenario}
Hidden solution: ${p.solution}

For a question, answer with exactly one word: Yes, No, or Irrelevant.
If the message starts with "GUESS:", reply CORRECT if it captures the key hidden fact, otherwise INCORRECT.`;

const SOLVER_SYSTEM = `You are playing a lateral thinking puzzle. Ask one short yes/no question per turn to work out the hidden explanation. When you are fairly confident, reply with "GUESS: " followed by your full explanation in one or two sentences. Reply with only the question or the guess.`;

export async function simulateSolve(solver: ModelClient, host: ModelClient, p: LabPuzzle, maxQuestions = 20): Promise<SolveResult> {
  const transcript: string[] = [];
  let guesses = 0;
  for (let turn = 0; turn < maxQuestions + 3; turn++) {
    const asked = transcript.filter(t => t.startsWith('Q:')).length;
    const forceGuess = asked >= maxQuestions;
    const move = (await solver.complete({
      system: SOLVER_SYSTEM,
      user: `Scenario: ${p.scenario}\n\n${transcript.join('\n') || '(no questions yet)'}\n\n${forceGuess ? 'You are out of questions. Reply with GUESS: now.' : 'Your next question or guess:'}`,
      temperature: 0.7,
      maxTokens: 300,
    })).trim().split('\n')[0];

    const isGuess = move.toUpperCase().startsWith('GUESS:') || forceGuess;
    const answer = (await host.complete({
      system: HOST_SYSTEM(p),
      user: isGuess && !move.toUpperCase().startsWith('GUESS:') ? `GUESS: ${move}` : move,
      temperature: 0,
      maxTokens: 20,
    })).trim();

    if (isGuess) {
      guesses++;
      transcript.push(`${move} -> ${answer}`);
      if (/^CORRECT/i.test(answer)) return { solved: true, questions: asked, transcript };
      if (guesses >= 3 || forceGuess) return { solved: false, questions: asked, transcript };
    } else {
      transcript.push(`Q: ${move} -> ${answer}`);
    }
  }
  return { solved: false, questions: maxQuestions, transcript };
}
