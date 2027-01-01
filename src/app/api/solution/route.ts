import { NextRequest, NextResponse } from 'next/server';
import { getTokenSecret } from '@/lib/config';
import { aiBudget } from '@/lib/ai-budget';
import { gradeGuess } from '@/lib/grade';
import { openPuzzle } from '@/lib/puzzle-token';
import { rateLimit, cleanText, tooLong, LIMITS } from '@/lib/guard';
import { logGuess } from '@/lib/game-log';

export async function POST(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'solution');
    if (limited) return limited;

    const body = await request.json();
    const puzzleToken = body.puzzleToken;
    const userSolution = cleanText(body.userSolution);

    if (userSolution && userSolution.length > LIMITS.userSolution) {
      return tooLong('Your answer', LIMITS.userSolution);
    }

    if (!userSolution || !puzzleToken) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields' },
        { status: 400 }
      );
    }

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
        { success: false, error: 'This puzzle has expired or is invalid. Please generate a new one.' },
        { status: 400 }
      );
    }
    const overBudget = await aiBudget(request, secret);
    if (overBudget) return overBudget;

    const result = await gradeGuess({
      scenario: puzzle.scenario,
      solution: puzzle.solution,
      guess: userSolution,
    });
    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: 'Your answer could not be checked. Please try again.' },
        { status: result.status }
      );
    }
    const { grade } = result;

    logGuess({
      playId: body.playId,
      playerId: body.playerId,
      puzzle,
      mode: body.mode === 'easy' ? 'easy' : 'hard',
      guess: userSolution,
      ...grade,
    });

    return NextResponse.json({
      success: true,
      evaluation: grade,
      // Only send the real solution once the player has solved it.
      ...(grade.status === 'correct' ? { solution: puzzle.solution } : {})
    });

  } catch (error) {
    console.error('Solution evaluation error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to evaluate solution.' },
      { status: 500 }
    );
  }
}
