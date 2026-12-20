import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { rateLimit, cleanText, LIMITS } from '@/lib/guard';
import { isPlayId } from '@/lib/game-log';

const MAX_ID = 64;
const MAX_SCENARIO = 2000;
const MAX_THEME = 32;

export async function POST(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'rate');
    if (limited) return limited;

    const body = await request.json();
    const puzzleId = cleanText(body.puzzleId);
    const scenario = cleanText(body.scenario);
    const theme = cleanText(body.theme);
    const rating = body.rating;
    const feedback = cleanText(body.feedback);

    if (!puzzleId || !scenario || !theme || rating === undefined || rating === null) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields: puzzleId, scenario, theme, rating' },
        { status: 400 }
      );
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { success: false, error: 'Rating must be a whole number between 1 and 5' },
        { status: 400 }
      );
    }

    if (puzzleId.length > MAX_ID || scenario.length > MAX_SCENARIO || theme.length > MAX_THEME ||
        (feedback && feedback.length > LIMITS.ratingFeedback)) {
      return NextResponse.json(
        { success: false, error: 'One of the fields is too long.' },
        { status: 400 }
      );
    }

    const data = { puzzleId, scenario, theme, rating, feedback };
    const playId = isPlayId(body.playId) ? body.playId : null;
    const puzzleRating = await db.puzzleRating.create({ data: { ...data, playId }, select: { id: true } })
      // Until the playId column exists (the daily job adds it), save without it.
      .catch(error => {
        if (playId && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2022') {
          return db.puzzleRating.create({ data, select: { id: true } });
        }
        throw error;
      });

    return NextResponse.json({
      success: true,
      rating: puzzleRating,
    });

  } catch (error) {
    console.error('Rating submission error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit rating.' },
      { status: 500 }
    );
  }
}
