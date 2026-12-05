// Minimal client for the OpenAI-compatible Z.ai chat completions endpoint.

import { getAIConfig, AI_MODEL } from '@/lib/config';

export interface ChatOptions {
  system: string;
  user: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}

export type ChatResult =
  | { ok: true; content: string; reasoning: string }
  | { ok: false; status: number; error: string };

export async function chatCompletion(opts: ChatOptions): Promise<ChatResult> {
  const config = await getAIConfig();
  if (!config) {
    return { ok: false, status: 500, error: 'AI configuration not found.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      }),
      signal: controller.signal,
    });

    const raw = await response.text();
    if (!response.ok) {
      console.error('AI API error:', response.status, raw.substring(0, 300));
      return { ok: false, status: response.status === 429 ? 429 : 502, error: 'The AI service returned an error.' };
    }

    const json = JSON.parse(raw);
    const message = json.choices?.[0]?.message || {};
    return {
      ok: true,
      content: typeof message.content === 'string' ? message.content : '',
      reasoning: typeof message.reasoning_content === 'string' ? message.reasoning_content : '',
    };
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    console.error('AI request failed:', aborted ? 'timeout' : error);
    return { ok: false, status: aborted ? 504 : 502, error: aborted ? 'The AI service timed out.' : 'The AI request failed.' };
  } finally {
    clearTimeout(timeout);
  }
}

/** Pull the first JSON object out of a model reply (handles ``` fences and stray prose). */
export function extractJson(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
