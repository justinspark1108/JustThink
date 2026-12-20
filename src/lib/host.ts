// The game host: answers a player's yes/no question about a puzzle.
// Shared by /api/question and the prompt lab's answer check, so what you
// review in the lab is exactly what players get.

import { chatCompletion } from '@/lib/ai';
import { parseAnswer, type GameAnswer } from '@/lib/guard';

// How a good human host answers. Tuned against Justin's own answers in the
// prompt lab review (see scripts/puzzle-lab): answer whatever the solution
// settles, even by clear implication, and keep NOT RELEVANT for guesses the
// solution simply doesn't touch.
const HOUSE_RULES = `1. If the solution settles the question, even by clear implication, answer YES or NO. For example, if the solution says he is the ferry's skipper, "Is he paid for it?" is YES and "Does he pay a fare?" is NO.
2. Questions about what really happened, what caused it, or who someone really is are YES or NO, never NOT RELEVANT.
3. "Does X matter?" or "Is X important?" questions: YES if X is part of the explanation, otherwise NO.
4. Default to YES or NO. Say NOT RELEVANT only when neither YES nor NO is true given the solution: a side detail it never mentions, or an alternative explanation it doesn't address (e.g. "Is he afraid of heights?" when the real reason is something else entirely). Questions about feelings, motives or future choices the solution doesn't mention ("Was she hungry?", "Is he afraid of animals?", "Will he refuse it?") are NOT RELEVANT, not NO. But a question about whether a different event happened in the story ("Was the pilot drunk?", "Did he kill her?") is NO when the solution tells what happened instead. Direct questions about the facts of the story ("Was the wallet empty?", "Is he injured?") always get YES or NO.
5. Never contradict the solution, and never reveal more than the one-word answer.`;

export const HARD_SYSTEM_PROMPT = `You are the Game Master for a lateral thinking puzzle (yes/no game).

THE SCENARIO:
{scenario}

THE ACTUAL SOLUTION:
{solution}

YOUR ROLE:
Answer the player's questions with ONLY one of these responses: "YES", "NO" or "NOT RELEVANT".

${HOUSE_RULES}

PREVIOUS QUESTIONS:
{history}

Remember: ONLY respond with YES, NO, or NOT RELEVANT. Nothing else.`;

export const EASY_SYSTEM_PROMPT = `You are a friendly Game Master for a lateral thinking puzzle. You want the player to have fun and eventually solve it.

THE SCENARIO:
{scenario}

THE ACTUAL SOLUTION:
{solution}

YOUR ROLE:
Answer the player's questions, but ALSO give helpful hints to guide them. You are like a friend who knows the answer and is gently nudging them in the right direction.

FORMAT YOUR RESPONSES AS JSON:
{
  "answer": "YES" | "NO" | "NOT RELEVANT",
  "hint": "A short, helpful hint (1-2 sentences) OR null if no hint is needed"
}

HINT GUIDELINES:
- If their question is on the right track, say something encouraging like "You're heading in the right direction" or "Getting warmer"
- If they're going down a dead end, gently redirect: "That line of thinking might not lead anywhere — try asking about [specific area]"
- If they seem stuck, suggest a direction: "Try asking about [person's motivation/the setting/what happened before]"
- If they just asked something very relevant, confirm AND guide deeper: "Yes! Now think about WHY that happened"
- Don't give away the answer directly — guide them to discover it
- Not every response needs a hint — use your judgment
- Be warm and encouraging, like a fun dinner party host

HOW TO CHOOSE THE ANSWER:
${HOUSE_RULES}

PREVIOUS QUESTIONS:
{history}

Return ONLY valid JSON. No markdown fences.`;

export type HostMode = 'easy' | 'hard';

export type HostResult =
  | { ok: true; answer: GameAnswer; hint: string | null }
  | { ok: false; status: number; error: string };

export function hostSystemPrompt(
  mode: HostMode,
  scenario: string,
  solution: string,
  history: { question: string; answer: string }[],
  lessons = '',
): string {
  const historyText = history.length > 0
    ? history.map(h => `Q: ${h.question}\nA: ${h.answer}`).join('\n')
    : 'None yet';
  const prompt = (mode === 'easy' ? EASY_SYSTEM_PROMPT : HARD_SYSTEM_PROMPT)
    .replace('{scenario}', () => scenario)
    .replace('{solution}', () => solution)
    .replace('{history}', () => historyText);
  // Past answers players reported as wrong (see learning.ts), so the host
  // doesn't repeat the same kind of mistake.
  return lessons ? `${prompt}\n\n${lessons}` : prompt;
}

/** Answer one player question with the model configured for the "check" role. */
export async function answerQuestion(input: {
  mode: HostMode;
  scenario: string;
  solution: string;
  question: string;
  history: { question: string; answer: string }[];
  /** Corrections from past games; see getHostLessons(). */
  lessons?: string;
}): Promise<HostResult> {
  const isEasy = input.mode === 'easy';
  const result = await chatCompletion({
    role: 'check',
    system: hostSystemPrompt(input.mode, input.scenario, input.solution, input.history, input.lessons),
    user: input.question,
    temperature: 0.1,
    // Headroom so a model that thinks briefly isn't cut off before it answers.
    maxTokens: isEasy ? 600 : 300,
    timeoutMs: isEasy ? 20_000 : 15_000,
  });
  if (!result.ok) return result;

  let raw = result.content.trim();
  // An empty reply must not become a silent NOT RELEVANT: report it instead.
  if (!raw) {
    console.error(`Host model gave no answer${result.truncated ? ' (ran out of tokens, probably while thinking; see AI_CHECK_OPTIONS)' : ''}.`);
    return { ok: false, status: 502, error: 'The AI host gave no answer.' };
  }
  if (isEasy) {
    raw = raw.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          ok: true,
          answer: parseAnswer(parsed.answer),
          hint: typeof parsed.hint === 'string' && parsed.hint.trim() ? parsed.hint.trim() : null,
        };
      } catch {
        // Fall through to plain-text parsing
      }
    }
  }
  // Hard mode, or the model ignored the JSON format.
  return { ok: true, answer: parseAnswer(raw), hint: null };
}
