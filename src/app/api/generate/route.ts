import { NextRequest, NextResponse } from 'next/server';
import { getTokenSecret } from '@/lib/config';
import { sealPuzzle } from '@/lib/puzzle-token';
import { rateLimit } from '@/lib/guard';
import { generatePuzzle, isTheme, GenerationError } from '@/lib/puzzle-gen';

// Free play: one freshly generated puzzle per request.
// The game no longer offers free play, so this is off unless ENABLE_FREE_PLAY=1:
// left open, anyone could call it and spend the generator's API credits.
export async function POST(request: NextRequest) {
  if (process.env.ENABLE_FREE_PLAY !== '1') {
    return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  }
  try {
    const limited = rateLimit(request, 'generate');
    if (limited) return limited;

    const body = await request.json();
    // Only known themes reach the prompt; anything else falls back to crime.
    const theme = isTheme(body.theme) ? body.theme : 'crime';

    const secret = await getTokenSecret();
    if (!secret) {
      return NextResponse.json(
        { success: false, error: 'Server is missing PUZZLE_TOKEN_SECRET or an AI key.' },
        { status: 500 }
      );
    }

    const puzzle = await generatePuzzle(theme);

    const id = Date.now().toString();
    // The solution stays sealed inside the token; the browser never sees it.
    const token = sealPuzzle(
      { id, theme, scenario: puzzle.scenario, solution: puzzle.solution },
      secret
    );

    return NextResponse.json({
      success: true,
      puzzle: { id, scenario: puzzle.scenario, theme, token }
    });

  } catch (error) {
    if (error instanceof GenerationError) {
      return NextResponse.json(
        { success: false, error: `${error.message} Please try again.` },
        { status: error.status }
      );
    }
    console.error('Puzzle generation error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate puzzle. Please try again.' },
      { status: 500 }
    );
  }
}
