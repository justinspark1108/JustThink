// Request guards shared by the API routes: per-IP rate limiting and input limits.

import { NextRequest, NextResponse } from 'next/server';

// ---------------------------------------------------------------------------
// Rate limiting
//
// A fixed-window counter kept in memory. On a single server this is exact. On
// serverless hosts (Vercel) each warm instance keeps its own counters, so this
// is a best-effort brake on abuse rather than a hard quota. Swap in a shared
// store (e.g. Upstash Redis) if you need a strict global limit.
// ---------------------------------------------------------------------------

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

export const RATE_LIMITS = {
  generate: { limit: 10, windowMs: 60_000 },
  question: { limit: 60, windowMs: 60_000 },
  solution: { limit: 20, windowMs: 60_000 },
  reveal: { limit: 30, windowMs: 60_000 },
  rate: { limit: 10, windowMs: 60_000 },
  daily: { limit: 60, windowMs: 60_000 },
  flag: { limit: 20, windowMs: 60_000 },
  visit: { limit: 30, windowMs: 60_000 },
  admin: { limit: 10, windowMs: 60_000 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'unknown';
}

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/**
 * Returns a 429 response when the caller is over the limit for `name`,
 * otherwise null (and counts the request).
 */
export function rateLimit(request: NextRequest, name: RateLimitName): NextResponse | null {
  const { limit, windowMs } = RATE_LIMITS[name];
  const now = Date.now();
  sweep(now);

  const key = `${name}:${clientIp(request)}`;
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please slow down and try again in a moment.' },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } }
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// Input limits
// ---------------------------------------------------------------------------

export const LIMITS = {
  question: 300,
  userSolution: 2000,
  historyEntries: 60,
  /** All of the history's questions together: far more than a real game, but caps the cost of one call. */
  historyChars: 6000,
  historyAnswer: 20,
  ratingFeedback: 1000,
  flagNote: 500,
} as const;

/** Trimmed string, or null if the value is not a non-empty string. */
export function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function tooLong(field: string, max: number): NextResponse {
  return NextResponse.json(
    { success: false, error: `${field} is too long (max ${max} characters).` },
    { status: 400 }
  );
}

export type GameAnswer = 'YES' | 'NO' | 'NOT RELEVANT';

/**
 * Map a model reply onto YES / NO / NOT RELEVANT.
 * Matches whole words only, so "KNOW" or "NOTHING" are not read as NO, and
 * uses whichever of YES / NO appears first, so "No, not yes" is NO.
 */
export function parseAnswer(raw: unknown): GameAnswer {
  if (typeof raw !== 'string') return 'NOT RELEVANT';
  const text = raw.toUpperCase();

  if (/\bNOT[\s_-]*RELEVANT\b|\bIRRELEVANT\b|\bN\/A\b/.test(text)) {
    return 'NOT RELEVANT';
  }

  const match = text.match(/\b(YES|NO)\b/);
  if (match) return match[1] as GameAnswer;

  return 'NOT RELEVANT';
}
