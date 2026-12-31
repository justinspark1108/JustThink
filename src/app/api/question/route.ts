import { NextRequest, NextResponse } from 'next/server';
import { getTokenSecret } from '@/lib/config';
import { aiBudget } from '@/lib/ai-budget';
import { answerQuestion } from '@/lib/host';
import { openPuzzle } from '@/lib/puzzle-token';
import { rateLimit, cleanText, tooLong, parseAnswer, LIMITS } from '@/lib/guard';
import { logQuestion } from '@/lib/game-log';
import { getHostLessons } from '@/lib/learning';

export async function POST(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'question');
    if (limited) return limited;

    const body = await request.json();
    const { puzzleToken, conversationHistory } = body;
    const mode = body.mode === 'easy' ? 'easy' : 'hard';
    const question = cleanText(body.question);

    if (question && question.length > LIMITS.question) {
      return tooLong('Question', LIMITS.question);
    }

    if (!question || !puzzleToken) {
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
    const { scenario, solution } = puzzle;
    const lessons = await getHostLessons();

    // Only keep well-formed, bounded entries; the most recent ones matter most.
    const recent = (Array.isArray(conversationHistory) ? conversationHistory : [])
      .filter((h: unknown): h is { question: string; answer: string } =>
        typeof (h as { question?: unknown })?.question === 'string' &&
        typeof (h as { answer?: unknown })?.answer === 'string')
      .slice(-LIMITS.historyEntries)
      .map(h => ({
        question: h.question.slice(0, LIMITS.question),
        answer: parseAnswer(h.answer.slice(0, LIMITS.historyAnswer)),
      }));
    let room: number = LIMITS.historyChars;
    let start = recent.length;
    while (start > 0 && (room -= recent[start - 1].question.length) >= 0) start--;
    const history = recent.slice(start);

    const result = await answerQuestion({ mode, scenario, solution, question, history, lessons });
    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: 'The AI service returned an error. Please try again.' },
        { status: result.status === 429 ? 429 : 502 }
      );
    }

    const hint = mode === 'easy' ? result.hint : null;
    const eventId = logQuestion({ playId: body.playId, playerId: body.playerId, puzzle, mode, question, answer: result.answer, hint });

    return NextResponse.json({
      success: true,
      answer: result.answer,
      ...(mode === 'easy' ? { hint } : {}),
      ...(eventId ? { eventId } : {}),
    });

  } catch (error) {
    console.error('Question answering error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to answer question.' },
      { status: 500 }
    );
  }
}
