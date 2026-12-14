// Sealed puzzle tokens
//
// The puzzle's solution must never reach the browser: anyone could read it in
// DevTools, and a client that supplies its own scenario/solution can make the
// API routes answer arbitrary prompts. Instead, /api/generate seals the puzzle
// into an AES-256-GCM token. The client only holds the opaque token and sends
// it back; the server opens it to get the scenario and solution it trusts.
//
// This is stateless, so it works on serverless hosts without a database.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';

export interface SealedPuzzle {
  id: string;
  theme: string;
  scenario: string;
  solution: string;
}

const TOKEN_VERSION = 'v1';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/**
 * Derive the 32-byte encryption key.
 * Uses PUZZLE_TOKEN_SECRET when set; otherwise derives one from the AI API key
 * so no extra configuration is required. Rotating either secret simply
 * invalidates puzzles that are in progress.
 */
function deriveKey(fallbackSecret: string): Buffer {
  const secret = process.env.PUZZLE_TOKEN_SECRET || fallbackSecret;
  if (!secret) {
    throw new Error('No secret available to seal puzzle tokens');
  }
  return Buffer.from(
    hkdfSync('sha256', secret, 'justthink-puzzle-token', 'puzzle-token-key', 32)
  );
}

export function sealPuzzle(puzzle: SealedPuzzle, fallbackSecret: string): string {
  const key = deriveKey(fallbackSecret);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(puzzle), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${TOKEN_VERSION}.${Buffer.concat([iv, tag, ciphertext]).toString('base64url')}`;
}

/** Returns the puzzle, or null if the token is missing, malformed or tampered with. */
export function openPuzzle(token: unknown, fallbackSecret: string): SealedPuzzle | null {
  if (typeof token !== 'string' || !token.startsWith(`${TOKEN_VERSION}.`)) {
    return null;
  }
  try {
    const raw = Buffer.from(token.slice(TOKEN_VERSION.length + 1), 'base64url');
    if (raw.length <= IV_LENGTH + TAG_LENGTH) return null;
    const iv = raw.subarray(0, IV_LENGTH);
    const tag = raw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const ciphertext = raw.subarray(IV_LENGTH + TAG_LENGTH);
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(fallbackSecret), iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const puzzle = JSON.parse(plaintext.toString('utf8'));
    if (
      typeof puzzle?.scenario !== 'string' ||
      typeof puzzle?.solution !== 'string' ||
      typeof puzzle?.id !== 'string' ||
      typeof puzzle?.theme !== 'string'
    ) {
      return null;
    }
    return puzzle as SealedPuzzle;
  } catch {
    return null;
  }
}
