import { NextRequest, NextResponse } from 'next/server';
import { getTokenSecret } from '@/lib/config';
import { sealPuzzle } from '@/lib/puzzle-token';
import { rateLimit } from '@/lib/guard';
import { GenerationError } from '@/lib/puzzle-gen';
import {
  DAILY_LAUNCH_DATE,
  findDailyPuzzle,
  getOrCreateDailyPuzzle,
  isDateKey,
  isPlayableDate,
  todayKey,
} from '@/lib/daily';

// Generating on demand (if the daily job missed) runs several AI calls.
export const maxDuration = 300;

// Today's puzzle is normally made ahead of time by the daily job
// (.github/workflows/daily-puzzle.yml). Generating it inside a player's request
// is off by default: a slow generator would time out, and every visitor who
// arrived before it finished would start another (paid) generation run.
const GENERATE_ON_DEMAND = process.env.DAILY_GENERATE_ON_DEMAND === '1';
export const dynamic = 'force-dynamic';

// GET /api/daily            -> today's puzzle (generated now if missing and DAILY_GENERATE_ON_DEMAND=1)
// GET /api/daily?date=...   -> an earlier day's puzzle from the archive
export async function GET(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'daily');
    if (limited) return limited;

    const secret = await getTokenSecret();
    if (!secret) {
      return NextResponse.json(
        { success: false, error: 'Server is missing PUZZLE_TOKEN_SECRET or an AI key.' },
        { status: 500 }
      );
    }

    const today = todayKey();
    const requested = request.nextUrl.searchParams.get('date');
    const date = requested ?? today;

    if (today < DAILY_LAUNCH_DATE) {
      return NextResponse.json(
        { success: false, error: 'The first daily puzzle has not been released yet.', launchDate: DAILY_LAUNCH_DATE, today },
        { status: 404 }
      );
    }

    if (!isDateKey(date) || !isPlayableDate(date, today)) {
      return NextResponse.json(
        { success: false, error: 'There is no puzzle for that day.' },
        { status: 404 }
      );
    }

    // Only today's puzzle is generated on demand; past days come from the archive.
    const puzzle = date === today && GENERATE_ON_DEMAND
      ? (await getOrCreateDailyPuzzle(date)).puzzle
      : await findDailyPuzzle(date);

    if (!puzzle && date === today) {
      return NextResponse.json(
        { success: false, error: "Today's puzzle isn't ready yet. Please check back soon." },
        { status: 503 }
      );
    }

    if (!puzzle) {
      return NextResponse.json(
        { success: false, error: 'There is no puzzle for that day.' },
        { status: 404 }
      );
    }

    const id = `daily-${puzzle.date}`;
    const token = sealPuzzle(
      { id, theme: puzzle.theme, scenario: puzzle.scenario, solution: puzzle.solution },
      secret
    );

    return NextResponse.json({
      success: true,
      today,
      puzzle: {
        id,
        date: puzzle.date,
        number: puzzle.number,
        theme: puzzle.theme,
        difficulty: puzzle.difficulty,
        scenario: puzzle.scenario,
        token,
      },
    });
  } catch (error) {
    if (error instanceof GenerationError) {
      return NextResponse.json(
        { success: false, error: "Today's puzzle is still being prepared. Please try again in a minute." },
        { status: 503 }
      );
    }
    console.error('Daily puzzle error:', error);
    return NextResponse.json(
      { success: false, error: "Failed to load today's puzzle." },
      { status: 500 }
    );
  }
}
