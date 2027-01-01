import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { isAdmin } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

// GET /api/admin/export -> every daily puzzle, game, question, guess and rating as one JSON file.
export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  }
  const [puzzles, games, ratings, visitors] = await Promise.all([
    db.dailyPuzzle.findMany({ orderBy: { date: 'asc' } }),
    db.gamePlay.findMany({ orderBy: { startedAt: 'asc' }, include: { events: { orderBy: { createdAt: 'asc' } } } }),
    db.puzzleRating.findMany({ orderBy: { createdAt: 'asc' } }),
    // Missing until the daily job has created the table.
    db.visitor.findMany({ orderBy: { firstSeenAt: 'asc' } }).catch(() => []),
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), puzzles, games, ratings, visitors }, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="justthink-data-${stamp}.json"`,
    },
  });
}
