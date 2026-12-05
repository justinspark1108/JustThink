import { NextRequest, NextResponse } from 'next/server';
import { getAIConfig } from '@/lib/config';
import { openPuzzle } from '@/lib/puzzle-token';
import { rateLimit } from '@/lib/guard';

// Returns the solution when the player explicitly chooses to give up and reveal it.
export async function POST(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'reveal');
    if (limited) return limited;

    const { puzzleToken } = await request.json();

    const config = await getAIConfig();
    if (!config) {
      return NextResponse.json(
        { success: false, error: 'AI configuration not found.' },
        { status: 500 }
      );
    }

    const puzzle = openPuzzle(puzzleToken, config.apiKey);
    if (!puzzle) {
      return NextResponse.json(
        { success: false, error: 'This puzzle has expired or is invalid.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true, solution: puzzle.solution });
  } catch (error) {
    console.error('Reveal error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to reveal solution.' },
      { status: 500 }
    );
  }
}
