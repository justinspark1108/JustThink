// Makes sure today's and tomorrow's daily puzzles exist in the database.
//
// Run by the daily GitHub Actions job (.github/workflows/daily-puzzle.yml), which
// has no time limit worth worrying about, unlike a Vercel function (5 minutes on
// the free plan). That matters while DeepSeek with thinking on writes the puzzles:
// it takes 5 to 7 minutes per candidate.
//
// Safe to re-run: a day that already has a puzzle is skipped. Stored puzzles that
// don't end with a question yet get one first (see src/lib/question-backfill.ts).
//
//   DATABASE_URL=... DEEPSEEK_API_KEY=... bun run daily            # today + tomorrow
//   bun run daily 2026-12-24                                       # one specific day

import { addDays, getOrCreateDailyPuzzle, isDateKey, todayKey, DAILY_LAUNCH_DATE } from '@/lib/daily';
import { modelSpecFor } from '@/lib/ai';
import { addMissingQuestions } from '@/lib/question-backfill';
import { db } from '@/lib/db';

async function main() {
  const args = process.argv.slice(2);
  const bad = args.filter(a => !isDateKey(a));
  if (bad.length) throw new Error(`Not a YYYY-MM-DD date: ${bad.join(', ')}`);

  const today = todayKey();
  const dates = (args.length ? args : [today, addDays(today, 1)]).filter(d => d >= DAILY_LAUNCH_DATE);

  console.log(`Models: generate=${modelSpecFor('generate')} judge=${modelSpecFor('judge')}`);
  let failed = false;
  try {
    for (const q of await addMissingQuestions()) console.log(`${q.date}: added "${q.question}" to #${q.number}`);
  } catch (error) {
    failed = true;
    console.error('Adding missing questions FAILED', error);
  }
  for (const date of dates) {
    const started = Date.now();
    try {
      const { puzzle, created } = await getOrCreateDailyPuzzle(date);
      const secs = Math.round((Date.now() - started) / 1000);
      console.log(created
        ? `${date}: created #${puzzle.number} (${puzzle.theme}, ${puzzle.difficulty}, judge score ${puzzle.judgeScore ?? 'n/a'}) in ${secs}s`
        : `${date}: already exists (#${puzzle.number})`);
    } catch (error) {
      failed = true;
      console.error(`${date}: FAILED`, error);
    }
  }
  return failed;
}

main()
  .then(async failed => {
    await db.$disconnect();
    process.exit(failed ? 1 : 0);
  })
  .catch(async error => {
    console.error(error);
    await db.$disconnect();
    process.exit(1);
  });
