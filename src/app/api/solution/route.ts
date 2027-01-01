import { NextRequest, NextResponse } from 'next/server';
import { getTokenSecret } from '@/lib/config';
import { aiBudget } from '@/lib/ai-budget';
import { chatCompletion } from '@/lib/ai';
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
    const { scenario, solution: actualSolution } = puzzle;

    const systemPrompt = `You are evaluating a player's solution to a lateral thinking puzzle.

THE ORIGINAL SCENARIO:
${scenario}

THE CORRECT SOLUTION:
${actualSolution}

THE PLAYER'S SUBMITTED SOLUTION:
${userSolution}

Evaluate how close the player's solution is to the actual solution.

Respond in JSON format only, no markdown fences:
{
  "isCorrect": true or false,
  "accuracy": 0-100,
  "feedback": "A brief, encouraging message (under 100 chars). If partial, hint at what's missing.",
  "missingElements": ["any key elements they missed"]
}

SCORING GUIDELINES - BE GENEROUS:
- 95-100%: They got the core idea and key details. Minor wording differences don't matter.
- 80-94%: They understood the main concept but missed some details
- 60-79%: They're on the right track, partially correct
- 40-59%: They got some elements right but the core is wrong
- 0-39%: Not correct

IMPORTANT:
- If they got the MAIN IDEA right, give them at least 85%
- Semantic similarity counts - different words, same meaning = correct
- Don't penalize for missing minor details if the core is there`;

    const result = await chatCompletion({
      role: 'check',
      system: systemPrompt,
      user: 'Please evaluate my solution.',
      temperature: 0.2,
      maxTokens: 300,
      timeoutMs: 30_000,
    });

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: 'The AI service returned an error. Please try again.' },
        { status: result.status === 429 ? 429 : 502 }
      );
    }

    let responseText = result.content;

    // Strip markdown fences
    responseText = responseText.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);

    if (!jsonMatch) {
      return NextResponse.json(
        { success: false, error: 'Failed to evaluate solution.' },
        { status: 500 }
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      console.error('Unparseable evaluation:', jsonMatch[0].substring(0, 200));
      return NextResponse.json(
        { success: false, error: 'Failed to evaluate solution. Please try again.' },
        { status: 502 }
      );
    }

    // The model may return accuracy as a number, a string like "90" or "90%",
    // or omit it. Normalise to an integer 0-100, falling back to isCorrect.
    const rawAccuracy = parseFloat(String(parsed.accuracy ?? '').replace('%', ''));
    const accuracy = Number.isFinite(rawAccuracy)
      ? Math.round(Math.min(100, Math.max(0, rawAccuracy)))
      : parsed.isCorrect === true ? 100 : 0;

    const evaluation = {
      accuracy,
      isCorrect: accuracy >= 85,
      feedback: typeof parsed.feedback === 'string' ? parsed.feedback : '',
      missingElements: Array.isArray(parsed.missingElements)
        ? parsed.missingElements.filter((m): m is string => typeof m === 'string')
        : [],
    };

    let status: 'correct' | 'partial' | 'incorrect';
    if (evaluation.accuracy >= 85) {
      status = 'correct';
    } else if (evaluation.accuracy >= 50) {
      status = 'partial';
    } else {
      status = 'incorrect';
    }

    logGuess({
      playId: body.playId,
      playerId: body.playerId,
      puzzle,
      mode: body.mode === 'easy' ? 'easy' : 'hard',
      guess: userSolution,
      status,
      accuracy: evaluation.accuracy,
      feedback: evaluation.feedback,
    });

    return NextResponse.json({
      success: true,
      evaluation: {
        ...evaluation,
        status
      },
      // Only send the real solution once the player has solved it.
      ...(status === 'correct' ? { solution: actualSolution } : {})
    });

  } catch (error) {
    console.error('Solution evaluation error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to evaluate solution.' },
      { status: 500 }
    );
  }
}
