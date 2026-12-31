import { NextRequest, NextResponse } from 'next/server';
import { addDays, getOrCreateDailyPuzzle, todayKey, DAILY_LAUNCH_DATE } from '@/lib/daily';

// Several AI calls per puzzle (3 candidates + a judge).
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/**
 * Called by Vercel Cron (see vercel.json). Makes sure today's and tomorrow's
 * puzzles exist, so players never wait for generation when the day flips.
 *
 * Vercel sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const isProd = process.env.NODE_ENV === 'production';

  if (secret ? request.headers.get('authorization') !== `Bearer ${secret}` : isProd) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const today = todayKey();
  const dates = [today, addDays(today, 1)].filter(d => d >= DAILY_LAUNCH_DATE);
  const results: Record<string, string> = {};

  for (const date of dates) {
    try {
      const { puzzle, created } = await getOrCreateDailyPuzzle(date);
      results[date] = created
        ? `created #${puzzle.number} (${puzzle.theme}, judge score ${puzzle.judgeScore ?? 'n/a'})`
        : `exists #${puzzle.number}`;
    } catch (error) {
      console.error(`Daily generation failed for ${date}:`, error);
      results[date] = 'failed';
    }
  }

  const failed = Object.values(results).includes('failed');
  return NextResponse.json({ success: !failed, results }, { status: failed ? 500 : 200 });
}
