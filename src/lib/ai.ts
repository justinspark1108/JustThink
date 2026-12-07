// One entry point for every AI call in the app, with the model chosen per role.
//
// Roles:
//   generate  writes puzzles (free play, and the nightly daily candidates)
//   judge     scores the daily candidates and picks the best one
//   check     answers players' yes/no questions and grades their guesses
//             (runs on every question, so it is the cost- and speed-sensitive one)
//
// Pick a model per role with "provider:model" environment variables, no code changes:
//   AI_GENERATE_MODEL=anthropic:claude-opus-5-5
//   AI_JUDGE_MODEL=deepseek:deepseek-v4-pro
//   AI_CHECK_MODEL=deepseek:deepseek-flash
// A role with no variable uses AI_MODEL, and then Z.ai with ZAI_MODEL (the old behaviour),
// so an existing deployment keeps working unchanged.
//
// Providers and their keys (environment only, never in code):
//   anthropic  ANTHROPIC_API_KEY
//   deepseek   DEEPSEEK_API_KEY   (DEEPSEEK_BASE_URL, default https://api.deepseek.com)
//   zai        ZAI_BASE_URL + ZAI_API_KEY, or .z-ai-config
//   openai     OPENAI_API_KEY     (OPENAI_BASE_URL for any other OpenAI-compatible host)
//
// Per-role tuning, optional:
//   AI_<ROLE>_EFFORT   Claude effort: low | medium | high | xhigh | max
//   AI_<ROLE>_OPTIONS  JSON merged into OpenAI-compatible request bodies,
//                      e.g. AI_CHECK_OPTIONS={"thinking":{"type":"disabled"}} so a
//                      thinking model answers players straight away

import { getAIConfig } from '@/lib/config';

export type AIRole = 'generate' | 'judge' | 'check';
export const AI_ROLES: AIRole[] = ['generate', 'judge', 'check'];

export const PROVIDERS = ['anthropic', 'deepseek', 'zai', 'openai'] as const;
export type Provider = (typeof PROVIDERS)[number];

export interface ChatOptions {
  system: string;
  user: string;
  /** Ignored by current Claude models, which no longer accept sampling parameters. */
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}

export type ChatResult =
  | {
      ok: true;
      content: string;
      reasoning: string;
      /** True when the model hit max_tokens, e.g. a thinking model that ran out before answering. */
      truncated: boolean;
    }
  | { ok: false; status: number; error: string };

// Claude effort per role when AI_<ROLE>_EFFORT is not set: think hard when writing,
// less when judging, as little as possible when answering a player.
const DEFAULT_EFFORT: Record<AIRole, string> = { generate: 'high', judge: 'medium', check: 'low' };

/** "provider:model" for a role, from the environment. */
export function modelSpecFor(role: AIRole): string {
  return process.env[`AI_${role.toUpperCase()}_MODEL`]
    || process.env.AI_MODEL
    || `zai:${process.env.ZAI_MODEL || 'glm-4-plus'}`;
}

export function parseModelSpec(spec: string): { provider: Provider; model: string } | null {
  const i = spec.indexOf(':');
  if (i <= 0) return null;
  const provider = spec.slice(0, i).trim() as Provider;
  const model = spec.slice(i + 1).trim();
  if (!PROVIDERS.includes(provider) || !model) return null;
  return { provider, model };
}

interface Tuning {
  effort?: string;
  extraBody?: Record<string, unknown>;
}

function tuningFor(role: AIRole): Tuning {
  const prefix = `AI_${role.toUpperCase()}`;
  let extraBody: Record<string, unknown> | undefined;
  const raw = process.env[`${prefix}_OPTIONS`];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) extraBody = parsed;
    } catch {
      console.error(`${prefix}_OPTIONS is not valid JSON; ignoring it.`);
    }
  }
  return { effort: process.env[`${prefix}_EFFORT`] || DEFAULT_EFFORT[role], extraBody };
}

/** Run a chat completion with the model configured for `role`. */
export async function chatCompletion(opts: ChatOptions & { role: AIRole }): Promise<ChatResult> {
  return chatWithModel(modelSpecFor(opts.role), opts, tuningFor(opts.role));
}

/** Run a chat completion against an explicit "provider:model" (the prompt lab uses this). */
export async function chatWithModel(spec: string, opts: ChatOptions, tuning: Tuning = {}): Promise<ChatResult> {
  const parsed = parseModelSpec(spec);
  if (!parsed) {
    console.error(`Bad model setting "${spec}". Use provider:model with provider one of ${PROVIDERS.join(', ')}.`);
    return { ok: false, status: 500, error: 'AI model is not configured correctly.' };
  }
  const { provider, model } = parsed;

  if (provider === 'anthropic') return anthropicChat(model, opts, tuning);

  const endpoint = await openAICompatibleEndpoint(provider);
  if (!endpoint) {
    console.error(`No credentials for provider "${provider}" (model ${spec}).`);
    return { ok: false, status: 500, error: 'AI configuration not found.' };
  }
  return openAICompatibleChat(endpoint, model, opts, tuning);
}

async function openAICompatibleEndpoint(provider: Exclude<Provider, 'anthropic'>) {
  switch (provider) {
    case 'zai': {
      const config = await getAIConfig();
      return config ? { baseUrl: config.baseUrl, apiKey: config.apiKey } : null;
    }
    case 'deepseek': {
      const apiKey = process.env.DEEPSEEK_API_KEY;
      return apiKey ? { baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com', apiKey } : null;
    }
    case 'openai': {
      const apiKey = process.env.OPENAI_API_KEY;
      return apiKey ? { baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1', apiKey } : null;
    }
  }
}

async function openAICompatibleChat(
  endpoint: { baseUrl: string; apiKey: string },
  model: string,
  opts: ChatOptions,
  tuning: Tuning
): Promise<ChatResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    const response = await fetch(`${endpoint.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${endpoint.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        ...tuning.extraBody,
      }),
      signal: controller.signal,
    });

    const raw = await response.text();
    if (!response.ok) {
      console.error('AI API error:', model, response.status, raw.substring(0, 300));
      return { ok: false, status: response.status === 429 ? 429 : 502, error: 'The AI service returned an error.' };
    }

    const json = JSON.parse(raw);
    const choice = json.choices?.[0] || {};
    const message = choice.message || {};
    return {
      ok: true,
      content: typeof message.content === 'string' ? message.content : '',
      reasoning: typeof message.reasoning_content === 'string' ? message.reasoning_content : '',
      truncated: choice.finish_reason === 'length',
    };
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    console.error('AI request failed:', model, aborted ? 'timeout' : error);
    return { ok: false, status: aborted ? 504 : 502, error: aborted ? 'The AI service timed out.' : 'The AI request failed.' };
  } finally {
    clearTimeout(timeout);
  }
}

async function anthropicChat(model: string, opts: ChatOptions, tuning: Tuning): Promise<ChatResult> {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error(`No ANTHROPIC_API_KEY for model ${model}.`);
    return { ok: false, status: 500, error: 'AI configuration not found.' };
  }

  // Loaded only when a Claude model is configured.
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ timeout: opts.timeoutMs, maxRetries: 1 });

  // Server-side refusal fallback exists for the Opus 5.x, Sonnet 5.5 and Fable models, not Haiku.
  // "Dark horror" puzzles can occasionally trip a safety classifier; this retries on a fallback model.
  const fallback = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model)
    ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
    : {};

  try {
    const response = await client.beta.messages.create({
      model,
      // Claude thinks before answering, and thinking counts toward max_tokens,
      // so a short answer still needs room. Effort, not this cap, sets the depth.
      max_tokens: Math.max(opts.maxTokens, 8000),
      system: opts.system,
      messages: [{ role: 'user', content: opts.user }],
      output_config: { effort: tuning.effort ?? 'medium' },
      ...fallback,
    } as never);

    if (response.stop_reason === 'refusal') {
      console.error('Claude declined the request:', model);
      return { ok: false, status: 502, error: 'The AI service declined this request.' };
    }
    const content = response.content
      .map(block => (block.type === 'text' ? block.text : ''))
      .join('');
    return { ok: true, content, reasoning: '', truncated: response.stop_reason === 'max_tokens' };
  } catch (error) {
    const { default: AnthropicErrors } = await import('@anthropic-ai/sdk');
    if (error instanceof AnthropicErrors.RateLimitError) {
      return { ok: false, status: 429, error: 'The AI service is busy. Please try again.' };
    }
    if (error instanceof AnthropicErrors.APIConnectionTimeoutError) {
      return { ok: false, status: 504, error: 'The AI service timed out.' };
    }
    console.error('Claude request failed:', model, error);
    return { ok: false, status: 502, error: 'The AI request failed.' };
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
