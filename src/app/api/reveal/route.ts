import { NextRequest, NextResponse } from 'next/server';
import { getTokenSecret } from '@/lib/config';
import { openPuzzle } from '@/lib/puzzle-token';
import { rateLimit } from '@/lib/guard';
import { logReveal } from '@/lib/game-log';

// Returns the solution when the player explicitly chooses to give up and reveal it.
export async function POST(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'reveal');
    if (limited) return limited;

    const { puzzleToken, playId, playerId, mode } = await request.json();

    const secret = await getTokenSecret();
    if (!secret) {
      return NextResponse.json(
        { success: false, error: 'Server is missing PUZZLE_TOKEN_SECRET or an AI key.' },
        { status: 500 }
      );
    }

    const puzzle = openPuzzle(puzzleToken, secret);
    if (!puzzle) {
      return NextResponse.json(
        { success: false, error: 'This puzzle has expired or is invalid.' },
        { status: 400 }
      );
    }

    logReveal({ playId, playerId, puzzle, mode: mode === 'easy' ? 'easy' : 'hard' });

    return NextResponse.json({ success: true, solution: puzzle.solution });
  } catch (error) {
    console.error('Reveal error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to reveal solution.' },
      { status: 500 }
    );
  }
}
