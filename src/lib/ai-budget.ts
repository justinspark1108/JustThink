// Caps how many AI calls players can trigger per puzzle day, so a rush of
// traffic or a script can't run up the bill. Counted in the database, because
// the per-minute limits in guard.ts are kept separately by each server.
//
//   AI_DAILY_LIMIT              all players together (default 20000; 0 pauses AI answers)
//   AI_DAILY_LIMIT_PER_ADDRESS  one internet address (default 600, about 25 full games,
//                               because a household, school or phone network can share one)
//
// If the count can't be read (database down, table not created yet) the game
// carries on without it.

import { createHmac } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { clientIp } from '@/lib/guard';
import { addDays, todayKey } from '@/lib/daily';

const TIMEOUT_MS = 3000;

function envLimit(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const value = Number(raw);
  return raw && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

export const dailyLimit = () => envLimit('AI_DAILY_LIMIT', 20_000);
export const addressLimit = () => envLimit('AI_DAILY_LIMIT_PER_ADDRESS', 600);

/** One IPv6 connection owns a whole /64 block, so count the block, not the address. */
export function addressBlock(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined
    ? left
    : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':');
}

/** The address itself is never stored, only a keyed hash that changes daily. */
function addressKey(request: NextRequest, day: string, secret: string): string {
  const hash = createHmac('sha256', secret).update(`${day}:${addressBlock(clientIp(request))}`).digest('hex');
  return `ip:${hash.slice(0, 24)}`;
}

/** Count one call. An address over its own limit doesn't use up everyone's. */
async function countCall(day: string, key: string, perAddress: number) {
  const [row] = await db.$queryRaw<{ address: number; total: number | null }[]>(Prisma.sql`
    WITH address AS (
      INSERT INTO "AiUsage" ("day", "key", "calls") VALUES (${day}, ${key}, 1)
      ON CONFLICT ("day", "key") DO UPDATE SET "calls" = "AiUsage"."calls" + 1
      RETURNING "calls"
    ), total AS (
      INSERT INTO "AiUsage" ("day", "key", "calls")
      SELECT ${day}, 'all', 1 FROM address WHERE address."calls" <= ${perAddress}
      ON CONFLICT ("day", "key") DO UPDATE SET "calls" = "AiUsage"."calls" + 1
      RETURNING "calls"
    )
    SELECT (SELECT "calls" FROM address) AS address, (SELECT "calls" FROM total) AS total`);
  if (row?.total === 1) {
    // First call of the day: old per-address counts are no longer needed.
    await db.aiUsage.deleteMany({ where: { day: { lt: addDays(day, -2) }, key: { not: 'all' } } }).catch(() => {});
  }
  return row;
}

/** Call right before an AI call. Returns a 429 response when a daily limit is reached, else null. */
export async function aiBudget(request: NextRequest, secret: string): Promise<NextResponse | null> {
  const total = dailyLimit();
  const perAddress = addressLimit();
  const refuse = (error: string) => NextResponse.json({ success: false, error }, { status: 429 });
  const everyone = "We've had so many players today that the AI host needs a rest. Your game is saved. Please come back after the next puzzle comes out.";
  if (total === 0) return refuse(everyone);
  if (!process.env.DATABASE_URL) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const day = todayKey();
    const used = await Promise.race([
      countCall(day, addressKey(request, day, secret), perAddress),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS); }),
    ]);
    if (used.address > perAddress) {
      return refuse("That's a lot of questions from your network today. Your game is saved. Please come back after the next puzzle comes out.");
    }
    if ((used.total ?? 0) > total) {
      console.error(`AI_DAILY_LIMIT reached (${total} calls on ${day}).`);
      return refuse(everyone);
    }
  } catch (error) {
    console.error('AI budget not checked:', error);
  } finally {
    clearTimeout(timer);
  }
  return null;
}

/** Calls counted today, or null if the table isn't there yet. */
export async function callsToday(): Promise<number | null> {
  try {
    const row = await db.aiUsage.findUnique({ where: { day_key: { day: todayKey(), key: 'all' } } });
    return row?.calls ?? 0;
  } catch {
    return null;
  }
}
