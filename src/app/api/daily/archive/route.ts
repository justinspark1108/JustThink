import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/guard';
import { DAILY_LAUNCH_DATE, todayKey } from '@/lib/daily';

export const dynamic = 'force-dynamic';

// GET /api/daily/archive -> past daily puzzles (no scenarios or solutions)
export async function GET(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'daily');
    if (limited) return limited;

    const today = todayKey();
    const puzzles = await db.dailyPuzzle.findMany({
      where: { date: { gte: DAILY_LAUNCH_DATE, lte: today } },
      orderBy: { date: 'desc' },
      take: 90,
      select: { date: true, number: true, theme: true },
    });

    return NextResponse.json({ success: true, today, puzzles });
  } catch (error) {
    console.error('Archive error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load the archive.' },
      { status: 500 }
    );
  }
}
