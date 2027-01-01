import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { cleanPlayerId, loggingEnabled } from '@/lib/game-log';
import { rateLimit } from '@/lib/guard';
import { cleanSource } from '@/lib/source';

// POST /api/visit  { playerId, source }
// Records where an anonymous player first came from. The first answer sticks.
export async function POST(request: NextRequest) {
  const limited = rateLimit(request, 'visit');
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const playerId = cleanPlayerId(body?.playerId);
  if (!playerId) {
    return NextResponse.json({ success: false, error: 'Missing or invalid fields' }, { status: 400 });
  }
  if (!loggingEnabled()) return NextResponse.json({ success: false }, { status: 503 });

  try {
    await db.visitor.createMany({
      data: [{ playerId, source: cleanSource(body.source) ?? 'direct' }],
      skipDuplicates: true,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    // Expected until the daily job has created the table; the browser retries next visit.
    console.error('Visit not saved:', error);
    return NextResponse.json({ success: false }, { status: 503 });
  }
}
