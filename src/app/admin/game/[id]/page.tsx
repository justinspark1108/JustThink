import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { db } from '@/lib/db';
import { isAdmin } from '@/lib/admin-auth';
import { AnswerBadge, OutcomeBadge, Section, when } from '../../ui';

export const dynamic = 'force-dynamic';

export default async function GamePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) redirect('/admin');
  const { id } = await params;

  const game = await db.gamePlay.findUnique({
    where: { id },
    include: { events: { orderBy: { createdAt: 'asc' } } },
  });
  if (!game) notFound();
  const [puzzle, rating] = await Promise.all([
    game.puzzleDate ? db.dailyPuzzle.findUnique({ where: { date: game.puzzleDate }, select: { solution: true, number: true } }) : null,
    db.puzzleRating.findFirst({ where: { playId: id } }),
  ]);

  return (
    <>
      <div>
        <Link
          href={game.puzzleDate ? `/admin/puzzle/${game.puzzleDate}` : '/admin'}
          className="text-sm text-muted-foreground hover:underline"
        >
          ← {game.puzzleDate ? `Puzzle #${puzzle?.number ?? ''} · ${game.puzzleDate}` : 'All games'}
        </Link>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
          Game from {when(game.startedAt)} <OutcomeBadge outcome={game.outcome} />
          <Badge variant="outline" className="capitalize">{game.mode}</Badge>
        </h1>
      </div>

      <Section title="Puzzle">
        <div className="space-y-2 text-sm">
          <p><span className="font-medium">Scenario:</span> {game.scenario}</p>
          {puzzle && <p><span className="font-medium">Solution:</span> {puzzle.solution}</p>}
        </div>
      </Section>

      <Section title={`Transcript (${game.questions} questions, ${game.guesses} guesses)`}>
        <ol className="space-y-2 text-sm">
          {game.events.map(e => (
            <li key={e.id} className="rounded-md border p-2">
              {e.kind === 'question' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span>{e.text}</span>
                  <AnswerBadge answer={e.answer} />
                  {e.flaggedAnswer && (
                    <span className="text-xs text-orange-600 dark:text-orange-400">
                      Player says it should be {e.flaggedAnswer} ({e.flagStatus}){e.flagNote ? `: “${e.flagNote}”` : ''}
                    </span>
                  )}
                  {e.hint && <p className="w-full text-xs italic text-muted-foreground">Hint: {e.hint}</p>}
                </div>
              )}
              {e.kind === 'guess' && (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Guess:</span>
                    <AnswerBadge answer={e.answer} />
                    {e.accuracy !== null && <span className="text-xs text-muted-foreground">{e.accuracy}%</span>}
                  </div>
                  <p>{e.text}</p>
                  {e.feedback && <p className="text-xs text-muted-foreground">AI feedback: {e.feedback}</p>}
                </div>
              )}
              {e.kind === 'reveal' && <span className="font-medium">Gave up and revealed the solution.</span>}
            </li>
          ))}
        </ol>
      </Section>

      {rating && (
        <Section title="Their rating">
          <p className="text-sm">
            {'★'.repeat(rating.rating)}{'☆'.repeat(5 - rating.rating)}
            {rating.feedback && <span> “{rating.feedback}”</span>}
          </p>
        </Section>
      )}
    </>
  );
}
