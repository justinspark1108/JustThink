/**
 * Secret for sealing puzzle tokens. Set PUZZLE_TOKEN_SECRET in production.
 * Without it, falls back to an AI provider key, so puzzles in progress end
 * if that key changes.
 */
export async function getTokenSecret(): Promise<string | null> {
  return process.env.PUZZLE_TOKEN_SECRET
    || process.env.ANTHROPIC_API_KEY
    || process.env.DEEPSEEK_API_KEY
    || process.env.OPENAI_API_KEY
    || null;
}
