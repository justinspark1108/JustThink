// Model providers for the prompt lab. A model is named "provider:model", e.g.
//   anthropic:claude-opus-5-5   (ANTHROPIC_API_KEY, or an `ant auth login` profile)
//   zai:glm-4.6                 (ZAI_BASE_URL + ZAI_API_KEY, or .z-ai-config, same as the app)
//   openai:gpt-5                (OPENAI_API_KEY; OPENAI_BASE_URL for any OpenAI-compatible host)
// Keys are read from the environment only. Never put them in a file in this repo.

import { getAIConfig } from '../../src/lib/config';

export interface CallOptions {
  system: string;
  user: string;
  /** Ignored by Claude models that no longer accept sampling parameters. */
  temperature: number;
  maxTokens: number;
}

export interface ModelClient {
  label: string;
  complete(opts: CallOptions): Promise<string>;
}

export function parseModelSpec(spec: string): { provider: string; model: string } {
  const i = spec.indexOf(':');
  if (i < 0) throw new Error(`Model "${spec}" must look like provider:model, e.g. anthropic:claude-opus-5-5`);
  return { provider: spec.slice(0, i), model: spec.slice(i + 1) };
}

export async function createClient(spec: string): Promise<ModelClient> {
  const { provider, model } = parseModelSpec(spec);
  switch (provider) {
    case 'anthropic':
      return anthropicClient(model, spec);
    case 'zai': {
      const config = await getAIConfig();
      if (!config) throw new Error('No Z.ai config: set ZAI_BASE_URL and ZAI_API_KEY, or create .z-ai-config.');
      return openAICompatibleClient(config.baseUrl, config.apiKey, model, spec);
    }
    case 'openai': {
      const key = process.env.OPENAI_API_KEY;
      if (!key) throw new Error('Set OPENAI_API_KEY (and OPENAI_BASE_URL for a non-OpenAI host).');
      return openAICompatibleClient(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1', key, model, spec);
    }
    default:
      throw new Error(`Unknown provider "${provider}". Use anthropic, zai or openai.`);
  }
}

function openAICompatibleClient(baseUrl: string, apiKey: string, model: string, label: string): ModelClient {
  return {
    label,
    async complete(opts) {
      for (let attempt = 0; ; attempt++) {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: opts.system },
              { role: 'user', content: opts.user },
            ],
            temperature: opts.temperature,
            max_tokens: opts.maxTokens,
          }),
          signal: AbortSignal.timeout(120_000),
        });
        if ((response.status === 429 || response.status >= 500) && attempt < 3) {
          await sleep(2000 * (attempt + 1));
          continue;
        }
        const raw = await response.text();
        if (!response.ok) throw new Error(`${label} returned ${response.status}: ${raw.slice(0, 200)}`);
        const message = JSON.parse(raw).choices?.[0]?.message ?? {};
        // Some reasoning models leave content empty and put the answer in reasoning_content.
        return (message.content || message.reasoning_content || '') as string;
      }
    },
  };
}

async function anthropicClient(model: string, label: string): Promise<ModelClient> {
  // Loaded lazily so the lab runs without the SDK when no Claude model is used.
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic(); // ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile
  const effort = process.env.LAB_CLAUDE_EFFORT || 'high';
  // Server-side refusal fallback exists for the Opus 5.x, Sonnet 5.5 and Fable models, not Haiku.
  const fallback = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model)
    ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
    : {};

  return {
    label,
    async complete(opts) {
      // Current Claude models reject temperature, so variety comes from the seeds instead.
      // Thinking is adaptive by default; effort sets how hard the model thinks.
      // "Dark horror" can trip a safety classifier now and then, so let the API fall back.
      const params = {
        model,
        max_tokens: Math.max(opts.maxTokens, 16000),
        system: opts.system,
        messages: [{ role: 'user' as const, content: opts.user }],
        output_config: { effort },
        ...fallback,
      };
      const response = await client.beta.messages.create(params as never);
      if (response.stop_reason === 'refusal') throw new Error(`${label} declined this request.`);
      return response.content
        .map(block => (block.type === 'text' ? block.text : ''))
        .join('');
    },
  };
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
