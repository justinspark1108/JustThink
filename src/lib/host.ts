// The game host: answers a player's yes/no question about a puzzle.
// Shared by /api/question and the prompt lab's answer check, so what you
// review in the lab is exactly what players get.

import { chatCompletion } from '@/lib/ai';
import { parseAnswer, type GameAnswer } from '@/lib/guard';

export const HARD_SYSTEM_PROMPT = `You are the Game Master for a lateral thinking puzzle (yes/no game).

THE SCENARIO:
{scenario}

THE ACTUAL SOLUTION:
{solution}

YOUR ROLE:
Answer the player's questions with ONLY one of these responses:
- "YES" - if the answer is definitively YES
- "NO" - if the answer is definitively NO
- "NOT RELEVANT" - if the question asks about something that doesn't exist or matter

IMPORTANT RULES:
1. Questions about INTENT, CAUSE, or NATURE are ALWAYS relevant — answer YES or NO
2. Be CONSISTENT with the solution — never contradict facts
3. Don't say "NOT RELEVANT" to intent/cause questions like "Did he die by accident?" or "Was he murdered?"
4. Use "NOT RELEVANT" only for truly unrelated things (weather, clothing colors, etc.)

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

IMPORTANT RULES:
1. Questions about INTENT, CAUSE, or NATURE are ALWAYS relevant — answer YES or NO
2. Be CONSISTENT with the solution — never contradict facts
3. Use "NOT RELEVANT" only for truly unrelated things

PREVIOUS QUESTIONS:
{history}

Return ONLY valid JSON. No markdown fences.`;

export type HostMode = 'easy' | 'hard';

export type HostResult =
  | { ok: true; answer: GameAnswer; hint: string | null }
  | { ok: false; status: number; error: string };

export function hostSystemPrompt(mode: HostMode, scenario: string, solution: string, history: { question: string; answer: string }[]): string {
  const historyText = history.length > 0
    ? history.map(h => `Q: ${h.question}\nA: ${h.answer}`).join('\n')
    : 'None yet';
  return (mode === 'easy' ? EASY_SYSTEM_PROMPT : HARD_SYSTEM_PROMPT)
    .replace('{scenario}', () => scenario)
    .replace('{solution}', () => solution)
    .replace('{history}', () => historyText);
}

/** Answer one player question with the model configured for the "check" role. */
export async function answerQuestion(input: {
  mode: HostMode;
  scenario: string;
  solution: string;
  question: string;
  history: { question: string; answer: string }[];
}): Promise<HostResult> {
  const isEasy = input.mode === 'easy';
  const result = await chatCompletion({
    role: 'check',
    system: hostSystemPrompt(input.mode, input.scenario, input.solution, input.history),
    user: input.question,
    temperature: 0.1,
    maxTokens: isEasy ? 200 : 50,
    timeoutMs: isEasy ? 20_000 : 15_000,
  });
  if (!result.ok) return result;

  let raw = result.content.trim();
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
