import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { isPlayId, loggingEnabled } from '@/lib/game-log';
import { rateLimit, cleanText, tooLong, LIMITS, type GameAnswer } from '@/lib/guard';

const ANSWERS: GameAnswer[] = ['YES', 'NO', 'NOT RELEVANT'];

// POST /api/flag  { playId, eventId, shouldBe: 'YES' | 'NO' | 'NOT RELEVANT', note? }
// A player reports that the host's answer to one of their questions was wrong.
// Flags show up on /admin and, once confirmed (or left a few days), teach the host.
export async function POST(request: NextRequest) {
  try {
    const limited = rateLimit(request, 'flag');
    if (limited) return limited;

    const body = await request.json();
    const { playId, eventId, shouldBe } = body;
    const note = cleanText(body.note);

    if (!isPlayId(playId) || typeof eventId !== 'string' || !ANSWERS.includes(shouldBe)) {
      return NextResponse.json({ success: false, error: 'Missing or invalid fields' }, { status: 400 });
    }
    if (note && note.length > LIMITS.flagNote) return tooLong('Note', LIMITS.flagNote);
    if (!loggingEnabled()) {
      return NextResponse.json({ success: false, error: 'Reporting is not set up on this server.' }, { status: 503 });
    }

    // Only the player's own question, and only while it's not been reviewed.
    const { count } = await db.gameEvent.updateMany({
      where: {
        id: eventId,
        playId,
        kind: 'question',
        answer: { not: shouldBe },
        OR: [{ flagStatus: null }, { flagStatus: 'open' }],
      },
      data: { flaggedAnswer: shouldBe, flagNote: note, flagStatus: 'open', flaggedAt: new Date() },
    });

    // The question may not be saved yet if the player flags within a second.
    if (count === 0) {
      return NextResponse.json({ success: false, error: 'Could not find that answer. Try again in a moment.' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Flag error:', error);
    return NextResponse.json({ success: false, error: 'Failed to report the answer.' }, { status: 500 });
  }
}
