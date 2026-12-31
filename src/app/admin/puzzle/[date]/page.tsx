import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { db } from '@/lib/db';
import { isAdmin } from '@/lib/admin-auth';
import { PLAYED, getPuzzleStats, reviewRequired, verdictFor } from '@/lib/learning';
import { reviewLesson, setVerdict } from '../../actions';
import { LessonBadge, OutcomeBadge, Pre, Section, Stat, pct, when } from '../../ui';

export const dynamic = 'force-dynamic';

const VERDICT_BUTTONS = [
  { value: 'great', label: 'Great: more like this' },
  { value: 'ok', label: 'OK' },
  { value: 'bad', label: 'Bad: avoid this' },
  { value: '', label: 'Clear' },
];

export default async function PuzzlePage({ params }: { params: Promise<{ date: string }> }) {
  if (!(await isAdmin())) notFound();
  const { date } = await params;

  const [puzzle, [stats], ratings, plays] = await Promise.all([
    db.dailyPuzzle.findUnique({ where: { date } }),
    getPuzzleStats({ dates: [date] }),
    db.puzzleRating.findMany({ where: { puzzleId: `daily-${date}` }, orderBy: { createdAt: 'desc' } }),
    db.gamePlay.findMany({
      where: { puzzleDate: date, ...PLAYED },
      orderBy: { startedAt: 'desc' },
    }),
  ]);
  if (!puzzle || !stats) notFound();
  const verdict = verdictFor(stats);

  return (
    <>
      <div>
        <Link href="/admin" className="text-sm text-muted-foreground hover:underline">← All puzzles</Link>
        <h1 className="text-2xl font-semibold">
          #{puzzle.number} · {puzzle.date} · <span className="capitalize">{puzzle.theme}</span>
          {puzzle.difficulty && <span className="text-muted-foreground"> ({puzzle.difficulty})</span>}
        </h1>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Players" value={stats.plays} />
        <Stat label="Solve rate" value={pct(stats.solveRate)} />
        <Stat label="Avg questions to solve" value={stats.avgQuestionsToSolve ?? '–'} />
        <Stat label="Stars (typical)" value={stats.avgRating !== null ? `${stats.avgRating} (${stats.ratings})` : '–'} />
        <Stat label="Judge score" value={puzzle.judgeScore ?? '–'} />
      </div>

      <Section title="Puzzle">
        <div className="space-y-3 text-sm">
          <p><span className="font-medium">Scenario:</span> {puzzle.scenario}</p>
          <p><span className="font-medium">Solution:</span> {puzzle.solution}</p>
          {puzzle.judgeNotes && <p className="text-muted-foreground"><span className="font-medium">Judge:</span> {puzzle.judgeNotes}</p>}
        </div>
      </Section>

      {verdict.lesson && !verdict.byOwner && reviewRequired() && (
        <Section
          title="Suggested lesson from players"
          description="Drafted automatically from player results. While owner review is on, it reaches the puzzle writer only after you approve it."
        >
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <LessonBadge lesson={verdict.lesson} byOwner={false} pending={verdict.pendingReview} />
            <span className="text-muted-foreground">{verdict.reasons.join('; ')}</span>
            {stats.comments.length > 0 && <span className="text-muted-foreground">Comments you approved: {stats.comments.join(' | ')}</span>}
          </div>
          <form action={reviewLesson} className="flex flex-wrap gap-2">
            <input type="hidden" name="date" value={puzzle.date} />
            <Button name="status" value="approved" size="sm" variant={stats.lessonApproval === 'approved' ? 'default' : 'outline'}>Approve: send to the puzzle writer</Button>
            <Button name="status" value="rejected" size="sm" variant="outline">Reject</Button>
            {stats.lessonApproval && <Button name="status" value="" size="sm" variant="ghost">Undo</Button>}
          </form>
        </Section>
      )}
      {stats.lessonApproval === 'rejected' && (
        <Section title="Suggested lesson from players">
          <form action={reviewLesson} className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="hidden" name="date" value={puzzle.date} />
            You rejected the lesson drafted from player results.
            <Button name="status" value="" size="sm" variant="ghost">Undo</Button>
          </form>
        </Section>
      )}

      <Section
        title="Your verdict"
        description="Great and bad puzzles become examples for the nightly generator straight away, whatever the player stats say."
      >
        <div className="mb-3 flex items-center gap-2 text-sm">
          Right now: <LessonBadge lesson={verdict.lesson} byOwner={verdict.byOwner} pending={verdict.pendingReview} />
          <span className="text-muted-foreground">{verdict.reasons.join('; ')}</span>
        </div>
        <form action={setVerdict} className="space-y-2">
          <input type="hidden" name="date" value={puzzle.date} />
          <Textarea
            name="note"
            defaultValue={puzzle.ownerNote ?? ''}
            placeholder="Why? (optional, and the generator reads it: e.g. 'the aha landed perfectly' or 'the solution needed knowledge of law')"
            rows={2}
          />
          <div className="flex flex-wrap gap-2">
            {VERDICT_BUTTONS.map(b => (
              <Button
                key={b.value}
                name="verdict"
                value={b.value}
                size="sm"
                variant={(puzzle.ownerVerdict ?? '') === b.value && b.value ? 'default' : 'outline'}
              >
                {b.label}
              </Button>
            ))}
          </div>
        </form>
      </Section>

      <Section title="Ratings">
        {ratings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No ratings yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {ratings.map(r => (
              <li key={r.id}>
                <span className="font-medium">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span>
                {r.feedback && <span> “{r.feedback}”</span>}
                {r.feedback && <span className="text-xs text-muted-foreground"> ({r.commentStatus === 'approved' ? 'used by the AI' : r.commentStatus === 'hidden' ? 'ignored' : 'waiting for you'})</span>}
                <span className="text-xs text-muted-foreground"> · {when(r.createdAt)}</span>
                {r.playId && <Link href={`/admin/game/${r.playId}`} className="text-xs text-muted-foreground hover:underline"> · game</Link>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Games">
        {plays.length === 0 ? (
          <p className="text-sm text-muted-foreground">No games yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Started</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Questions</TableHead>
                <TableHead className="text-right">Guesses</TableHead>
                <TableHead className="text-right">Best guess</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plays.map(g => (
                <TableRow key={g.id}>
                  <TableCell><Link href={`/admin/game/${g.id}`} className="hover:underline">{when(g.startedAt)}</Link></TableCell>
                  <TableCell className="capitalize">{g.mode}</TableCell>
                  <TableCell><OutcomeBadge outcome={g.outcome} /></TableCell>
                  <TableCell className="text-right">{g.questions}</TableCell>
                  <TableCell className="text-right">{g.guesses}</TableCell>
                  <TableCell className="text-right">{g.bestAccuracy !== null ? `${g.bestAccuracy}%` : '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      {puzzle.feedbackUsed && (
        <Section title="Lessons the generator had when it wrote this puzzle">
          <Pre>{puzzle.feedbackUsed}</Pre>
        </Section>
      )}
    </>
  );
}
