// Model clients for the prompt lab. They go through the app's own AI layer
// (src/lib/ai.ts), so the lab and the app can't drift apart. A model is named
// "provider:model", e.g. anthropic:claude-opus-5-5, deepseek:deepseek-flash,
// zai:glm-4-plus, openai:<model>. Keys come from the environment only; see
// src/lib/ai.ts for the variable names.

import { chatWithModel, parseModelSpec, PROVIDERS } from '../../src/lib/ai';

export interface CallOptions {
  system: string;
  user: string;
  /** Ignored by Claude models that no longer accept sampling parameters. */
  temperature: number;
  maxTokens: number;
}

export interface ModelClient {
  label: string;
  /** Returns the reply text. With `answerOnly`, never falls back to the model's reasoning. */
  complete(opts: CallOptions & { answerOnly?: boolean }): Promise<string>;
}

export function createClient(spec: string): ModelClient {
  if (!parseModelSpec(spec)) {
    throw new Error(`Model "${spec}" must look like provider:model, with provider one of ${PROVIDERS.join(', ')}.`);
  }
  const effort = process.env.LAB_CLAUDE_EFFORT || 'high';
  // LAB_OPTIONS: JSON merged into OpenAI-compatible requests, e.g. {"thinking":{"type":"disabled"}}
  let extraBody: Record<string, unknown> | undefined;
  if (process.env.LAB_OPTIONS) extraBody = JSON.parse(process.env.LAB_OPTIONS);
  return {
    label: spec,
    async complete(opts) {
      for (let attempt = 0; ; attempt++) {
        const result = await chatWithModel(spec, { ...opts, timeoutMs: 180_000 }, { effort, extraBody });
        if (result.ok) {
          if (opts.answerOnly && !result.content.trim()) {
            throw new Error(`${spec} gave no answer${result.truncated ? ' (hit max_tokens, probably while thinking; try LAB_OPTIONS=\'{"thinking":{"type":"disabled"}}\')' : ''}`);
          }
          return result.content || result.reasoning;
        }
        if ((result.status === 429 || result.status === 502) && attempt < 3) {
          await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)));
          continue;
        }
        throw new Error(`${spec}: ${result.error}`);
      }
    },
  };
}
