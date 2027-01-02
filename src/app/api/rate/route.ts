import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { rateLimit, cleanText, LIMITS } from '@/lib/guard';
import { cleanPlayerId, isPlayId } from '@/lib/game-log';

// POST /api/rate  { puzzleId, rating: 1-5, feedback?, playId, playerId? }
//
// To keep ratings honest:
// - Only a finished game (solved or gave up) can be rated, and the game must
//   be for this puzzle. The puzzle text and theme come from the saved game,
//   not from the request.
// - One rating per player per puzzle (and per game): rating again replaces
//   the earlier one instead of adding a vote. Leaving `feedback` out keeps the
//   earlier comment, so changing the stars doesn't erase it.
// - Written comments wait for your approval on /admin before the puzzle
//   writer sees them.
export async function POST(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'rate');
    if (limited) return limited;

    const body = await request.json();
    const puzzleId = cleanText(body.puzzleId);
    const rating = body.rating;
    const feedback = cleanText(body.feedback);
    const playId = isPlayId(body.playId) ? body.playId : null;

    if (!puzzleId || rating === undefined || rating === null) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields: puzzleId, rating' },
        { status: 400 }
      );
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { success: false, error: 'Rating must be a whole number between 1 and 5' },
        { status: 400 }
      );
    }
    if (feedback && feedback.length > LIMITS.ratingFeedback) {
      return NextResponse.json({ success: false, error: 'Your comment is too long.' }, { status: 400 });
    }

    const play = playId
      ? await db.gamePlay.findUnique({
          where: { id: playId },
          select: { puzzleId: true, outcome: true, scenario: true, theme: true, playerId: true },
        }).catch(error => {
          // Before the daily job adds the playerId column, read the game without it.
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2022') {
            return db.gamePlay.findUnique({
              where: { id: playId },
              select: { puzzleId: true, outcome: true, scenario: true, theme: true },
            }).then(p => (p ? { ...p, playerId: null } : null));
          }
          throw error;
        })
      : null;
    if (!play || play.puzzleId !== puzzleId || play.outcome === 'playing') {
      return NextResponse.json(
        { success: false, error: 'Finish the puzzle (solve it or give up) to rate it.' },
        { status: 409 }
      );
    }

    // The id the game was saved with wins over whatever this request claims.
    const playerId = play.playerId ?? cleanPlayerId(body.playerId);
    const data = { puzzleId, scenario: play.scenario, theme: play.theme, rating, playId, playerId, ...(body.feedback === undefined ? {} : { feedback, commentStatus: null }) };

    const existing = await db.puzzleRating.findFirst({
      where: { puzzleId, OR: [{ playId }, ...(playerId ? [{ playerId }] : [])] },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    const saved = existing
      ? await db.puzzleRating.update({ where: { id: existing.id }, data, select: { id: true } })
      : await db.puzzleRating.create({ data, select: { id: true } });

    return NextResponse.json({ success: true, rating: saved, replaced: Boolean(existing) });
  } catch (error) {
    console.error('Rating submission error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit rating.' },
      { status: 500 }
    );
  }
}
