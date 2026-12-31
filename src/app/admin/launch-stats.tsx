import Link from 'next/link';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { callsToday, dailyLimit } from '@/lib/ai-budget';
import { getLaunchStats, type SourceRow } from '@/lib/launch-stats';
import { Section, Stat, pct } from './ui';

const MAX_SOURCES = 25;

function SourceCells({ row }: { row: SourceRow }) {
  return (
    <>
      <TableCell className="text-right">{row.visitors || '–'}</TableCell>
      <TableCell className="text-right">{row.players}</TableCell>
      <TableCell className="text-right">{pct(row.finishRate)}</TableCell>
      <TableCell className="text-right">{pct(row.solveRate)}</TableCell>
      <TableCell className="text-right">{row.avgQuestions ?? '–'}</TableCell>
      <TableCell className="text-right">
        {row.couldReturn ? `${pct(row.returned / row.couldReturn)} (${row.returned} of ${row.couldReturn})` : '–'}
      </TableCell>
    </>
  );
}

/** Where players come from, whether they finish, and whether they come back. */
export async function LaunchStats({ source }: { source?: string }) {
  const [{ tracking, sources, total, puzzles }, calls] = await Promise.all([getLaunchStats(), callsToday()]);
  const selected = sources.some(s => s.source === source) ? source : undefined;
  const rows = puzzles(selected);
  const limit = dailyLimit();

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Finish rate" value={pct(total.finishRate)} />
        <Stat label="Left partway" value={total.left} />
        <Stat label="Played another day" value={total.couldReturn ? pct(total.returned / total.couldReturn) : '–'} />
        <Stat
          label="AI answers today (daily limit)"
          value={calls === null ? '–' : `${Math.min(calls, limit).toLocaleString('en-US')} of ${limit.toLocaleString('en-US')}`}
        />
      </div>

      <Section
        title="Where players come from"
        description="Last 60 days. Add ?from=name to a link to tag it, with a different name for each post. Finished means solved or gave up; a game idle for an hour counts as left partway. Played another day leaves out players who only started today."
      >
        {!tracking && (
          <p className="mb-3 text-sm text-muted-foreground">Sources start being saved after the next Daily puzzle run on GitHub.</p>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Visitors</TableHead>
              <TableHead className="text-right">Players</TableHead>
              <TableHead className="text-right">Finished</TableHead>
              <TableHead className="text-right">Solved</TableHead>
              <TableHead className="text-right">Avg Qs</TableHead>
              <TableHead className="text-right">Played another day</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell><Link href="/admin" className="font-medium hover:underline">Everyone</Link></TableCell>
              <SourceCells row={total} />
            </TableRow>
            {sources.slice(0, MAX_SOURCES).map(row => (
              <TableRow key={row.source} data-state={row.source === selected ? 'selected' : undefined}>
                <TableCell>
                  <Link href={`/admin?source=${encodeURIComponent(row.source)}#by-puzzle`} className="font-medium hover:underline">{row.source}</Link>
                </TableCell>
                <SourceCells row={row} />
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {sources.length > MAX_SOURCES && (
          <p className="mt-2 text-xs text-muted-foreground">And {sources.length - MAX_SOURCES} smaller sources.</p>
        )}
      </Section>

      <div id="by-puzzle">
        <Section
          title={selected ? `Results per puzzle: ${selected}` : 'Results per puzzle'}
          description="One game per player. Solved is the share of finished games. Avg Qs counts finished games, including give-ups. Click a source above to see only its players."
        >
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No games yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Players</TableHead>
                  <TableHead className="text-right">Finished</TableHead>
                  <TableHead className="text-right">Left partway</TableHead>
                  <TableHead className="text-right">Gave up</TableHead>
                  <TableHead className="text-right">Solved</TableHead>
                  <TableHead className="text-right">Avg Qs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={r.date}>
                    <TableCell><Link href={`/admin/puzzle/${r.date}`} className="font-medium hover:underline">{r.date}</Link></TableCell>
                    <TableCell className="text-right">{r.games}</TableCell>
                    <TableCell className="text-right">{pct(r.finishRate)}</TableCell>
                    <TableCell className="text-right">{r.left}</TableCell>
                    <TableCell className="text-right">{r.gaveUp}</TableCell>
                    <TableCell className="text-right">{pct(r.solveRate)}</TableCell>
                    <TableCell className="text-right">{r.avgQuestions ?? '–'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
      </div>
    </>
  );
}
