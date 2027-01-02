import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { db } from '@/lib/db';
import { adminConfigured, isAdmin } from '@/lib/admin-auth';
import {
  MIN_PLAYS, MIN_RATINGS, PLAYED, buildGeneratorFeedback, learnStage, reviewRequired, getHostCorrections, getPuzzleStats, hostLessonsText, verdictFor,
} from '@/lib/learning';
import { logout, reviewComment, reviewFlag } from './actions';
import { LaunchStats } from './launch-stats';
import { LoginForm } from './login-form';
import { AnswerBadge, LessonBadge, OutcomeBadge, Pre, Section, Stat, pct, when } from './ui';

export const dynamic = 'force-dynamic';

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ signin?: string; error?: string; source?: string }> }) {
  if (!(await isAdmin())) {
    // To anyone not signed in, /admin looks like any missing page. The sign-in
    // box only appears at /admin?signin, so players never see a hint of it.
    const { signin, error } = await searchParams;
    if (signin === undefined || !adminConfigured()) notFound();
    return <LoginForm configured error={error === '1'} />;
  }

  const since = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
  const [stats, openFlags, recent, totals, feedback, corrections, pendingComments, playerRows, allRatings] = await Promise.all([
    getPuzzleStats({ sinceDate: since }),
    db.gameEvent.findMany({
      where: { flagStatus: 'open' },
      orderBy: { flaggedAt: 'desc' },
      take: 50,
      select: {
        id: true, text: true, answer: true, flaggedAnswer: true, flagNote: true, flaggedAt: true, playId: true,
        play: { select: { scenario: true, puzzleDate: true } },
      },
    }),
    db.gamePlay.findMany({
      where: { ...PLAYED },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: { id: true, puzzleDate: true, theme: true, mode: true, outcome: true, questions: true, guesses: true, bestAccuracy: true, updatedAt: true },
    }),
    db.gamePlay.groupBy({
      by: ['outcome'],
      where: { ...PLAYED },
      _count: { _all: true },
    }),
    buildGeneratorFeedback(),
    getHostCorrections(),
    db.puzzleRating.findMany({
      where: { feedback: { not: null }, commentStatus: null },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, puzzleId: true, rating: true, feedback: true, playId: true, createdAt: true },
    }),
    db.gamePlay.findMany({
      where: { ...PLAYED, startedAt: { gte: new Date(Date.now() - 60 * 86_400_000) } },
      select: { playerId: true, puzzleId: true },
    }),
    db.puzzleRating.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { id: true, puzzleId: true, scenario: true, rating: true, feedback: true, commentStatus: true, createdAt: true },
    }),
  ]);

  // Return visits: players (anonymous browser ids) who played 2 or more different puzzles.
  const puzzlesByPlayer = new Map<string, Set<string>>();
  for (const r of playerRows) {
    if (!r.playerId) continue;
    const set = puzzlesByPlayer.get(r.playerId) ?? new Set<string>();
    set.add(r.puzzleId);
    puzzlesByPlayer.set(r.playerId, set);
  }
  const players = puzzlesByPlayer.size;
  const returning = [...puzzlesByPlayer.values()].filter(set => set.size >= 2).length;

  const count = (o: string) => totals.find(t => t.outcome === o)?._count._all ?? 0;
  const games = totals.reduce((s, t) => s + t._count._all, 0);
  const finished = count('solved') + count('gave_up');
  const hostLessons = hostLessonsText(corrections);

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Player games</h1>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm"><a href="/api/admin/export">Download all data (JSON)</a></Button>
          <form action={logout}><Button variant="ghost" size="sm">Sign out</Button></form>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label="Players (60 days)" value={players} />
        <Stat label="Came back for another puzzle" value={players ? `${returning} (${pct(returning / players)})` : '–'} />
        <Stat label="Games played" value={games} />
        <Stat label="Solved" value={count('solved')} />
        <Stat label="Solve rate" value={pct(finished ? count('solved') / finished : null)} />
        <Stat label="Wrong answers to review" value={openFlags.length} />
      </div>

      <LaunchStats source={(await searchParams).source} />

      <Section
        title="Daily puzzles"
        description={`Last 60 days, counting one game and one rating per player. Learning stage: ${learnStage()} (a puzzle becomes an example once ${MIN_PLAYS()} players finish it or ${MIN_RATINGS()} rate it; stars are the typical rating). Your own verdict always wins.${reviewRequired() ? ' Owner review is on: lessons drafted from player results wait for you ("Needs you"); open the puzzle to approve or reject.' : ''} Click a date to review it.`}
      >
        {stats.length === 0 ? (
          <p className="text-sm text-muted-foreground">No daily puzzles yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Theme</TableHead>
                <TableHead className="text-right">Judge</TableHead>
                <TableHead className="text-right">Players</TableHead>
                <TableHead className="text-right">Solved</TableHead>
                <TableHead className="text-right">Avg Qs</TableHead>
                <TableHead className="text-right">Stars</TableHead>
                <TableHead className="text-right">Flags</TableHead>
                <TableHead>Learning</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.map(s => {
                const v = verdictFor(s);
                return (
                  <TableRow key={s.date}>
                    <TableCell>
                      <Link href={`/admin/puzzle/${s.date}`} className="font-medium hover:underline">#{s.number} · {s.date}</Link>
                    </TableCell>
                    <TableCell className="capitalize">{s.theme}</TableCell>
                    <TableCell className="text-right">{s.judgeScore ?? '–'}</TableCell>
                    <TableCell className="text-right">{s.plays}</TableCell>
                    <TableCell className="text-right">{pct(s.solveRate)}</TableCell>
                    <TableCell className="text-right">{s.avgQuestionsToSolve ?? '–'}</TableCell>
                    <TableCell className="text-right">{s.avgRating !== null ? `${s.avgRating} (${s.ratings})` : '–'}</TableCell>
                    <TableCell className="text-right">{s.openFlags || ''}</TableCell>
                    <TableCell><LessonBadge lesson={v.lesson} byOwner={v.byOwner} pending={v.pendingReview} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section
        title="Answers players say were wrong"
        description={`Confirm the ones where the host really got it wrong; they become corrections for the host right away. ${reviewRequired() || learnStage() === 'public' ? 'Ones you leave are never used.' : 'Ones you leave are used after a few days.'} Dismissed ones never.`}
      >
        {openFlags.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to review.</p>
        ) : (
          <div className="space-y-3">
            {openFlags.map(f => (
              <div key={f.id} className="rounded-lg border p-3 space-y-2">
                <p className="text-xs text-muted-foreground line-clamp-2">
                  {f.play.puzzleDate ? `${f.play.puzzleDate}: ` : 'Free play: '}{f.play.scenario}
                </p>
                <p className="text-sm font-medium">“{f.text}”</p>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  Host said <AnswerBadge answer={f.answer} /> player says <AnswerBadge answer={f.flaggedAnswer} />
                  {f.flagNote && <span className="text-muted-foreground">“{f.flagNote}”</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <form action={reviewFlag}>
                    <input type="hidden" name="id" value={f.id} />
                    <input type="hidden" name="status" value="confirmed" />
                    <Button size="sm">Host was wrong</Button>
                  </form>
                  <form action={reviewFlag}>
                    <input type="hidden" name="id" value={f.id} />
                    <input type="hidden" name="status" value="dismissed" />
                    <Button size="sm" variant="outline">Host was right</Button>
                  </form>
                  <Link href={`/admin/game/${f.playId}`} className="text-xs text-muted-foreground hover:underline">See the whole game</Link>
                  {f.flaggedAt && <span className="text-xs text-muted-foreground">{when(f.flaggedAt)}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="Comments waiting for you"
        description="Players' written comments reach the puzzle writer only after you approve them, so trolling and spam never do. Players can also comment on the game itself: press Ignore on those to keep them from the puzzle writer, and they stay listed under All ratings. Star ratings count either way."
      >
        {pendingComments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to review.</p>
        ) : (
          <div className="space-y-2">
            {pendingComments.map(c => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm">
                <span className="font-medium">{'★'.repeat(c.rating)}{'☆'.repeat(5 - c.rating)}</span>
                <span className="flex-1">“{c.feedback}”</span>
                <span className="text-xs text-muted-foreground">{c.puzzleId.replace('daily-', '')} · {when(c.createdAt)}</span>
                <form action={reviewComment}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="status" value="approved" />
                  <Button size="sm">Use it</Button>
                </form>
                <form action={reviewComment}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="status" value="hidden" />
                  <Button size="sm" variant="outline">Ignore</Button>
                </form>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="All ratings"
        description="Every star rating and comment players sent, newest first. Comments marked 'waiting for you' can be approved in the box above."
      >
        {allRatings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No ratings yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Puzzle</TableHead>
                <TableHead>Stars</TableHead>
                <TableHead>Comment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {allRatings.map(r => {
                const date = r.puzzleId.startsWith('daily-') ? r.puzzleId.slice(6) : null;
                return (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{when(r.createdAt)}</TableCell>
                    <TableCell className="max-w-xs">
                      {date ? <Link href={`/admin/puzzle/${date}`} className="font-medium hover:underline">{date}</Link> : <span className="font-medium">{r.puzzleId}</span>}
                      <div className="truncate text-xs text-muted-foreground" title={r.scenario}>{r.scenario}</div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</TableCell>
                    <TableCell className="whitespace-normal text-sm">
                      {r.feedback ? <>“{r.feedback}” <span className="text-xs text-muted-foreground">({r.commentStatus === 'approved' ? 'used by the AI' : r.commentStatus === 'hidden' ? 'ignored' : 'waiting for you'})</span></> : <span className="text-muted-foreground">–</span>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title="Recent games">
        {recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">No games yet. Games are saved from the moment this update goes live.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Puzzle</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Questions</TableHead>
                <TableHead className="text-right">Guesses</TableHead>
                <TableHead className="text-right">Best guess</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.map(g => (
                <TableRow key={g.id}>
                  <TableCell><Link href={`/admin/game/${g.id}`} className="hover:underline">{when(g.updatedAt)}</Link></TableCell>
                  <TableCell className="capitalize">{g.puzzleDate ?? `free play (${g.theme})`}</TableCell>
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

      <Section
        title="What the AI is learning"
        description="Exactly what goes into tomorrow's puzzle generator and judge, and into the yes/no host's instructions on every question."
      >
        <div className="space-y-4">
          <div>
            <h3 className="mb-1 text-sm font-medium">Puzzle generator and judge</h3>
            {feedback ? <Pre>{feedback}</Pre> : <p className="text-sm text-muted-foreground">Nothing yet. Mark puzzles great or bad, or wait for enough games.</p>}
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium">Yes/no host</h3>
            {hostLessons ? <Pre>{hostLessons}</Pre> : <p className="text-sm text-muted-foreground">No corrections yet.</p>}
          </div>
        </div>
      </Section>
    </>
  );
}
