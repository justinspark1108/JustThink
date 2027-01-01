// Adds the closing question to daily puzzles that were stored without one.
// Run by the daily job before it writes new puzzles; safe to run every time.
//
// It only ever adds text to the end of `scenario`. A puzzle that already ends
// with an open question is left alone, and no other column is touched.

import { db } from '@/lib/db';
import { DEFAULT_QUESTION, isOpenQuestion, splitQuestion } from '@/lib/question';

/** Questions for the puzzles written before the generator asked for one. */
export const EARLY_QUESTIONS: Record<string, string> = {
  '2026-12-20': 'What was going on?',
  '2026-12-21': 'Why did she thank him?',
  '2026-12-22': "Why wasn't he upset?",
  '2026-12-23': 'What happened?',
  '2026-12-24': 'What happened that night?',
  '2026-12-25': 'How did the tent dry out?',
  '2026-12-26': 'Why did the owner do that?',
  '2026-12-27': "Why didn't she turn around?",
  '2026-12-28': "Why didn't he try to stop it?",
  '2026-12-29': 'What happened to the ring?',
  '2026-12-30': 'What was happening?',
  '2026-12-31': 'How did the clerk know where to send it?',
  // The Instagram story shows this one followed by "Why?".
  '2027-01-01': 'Why?',
};

/** Add missing questions. Returns what was added, oldest first. */
export async function addMissingQuestions(): Promise<{ date: string; number: number; question: string }[]> {
  const puzzles = await db.dailyPuzzle.findMany({
    orderBy: { date: 'asc' },
    select: { date: true, number: true, scenario: true },
  });
  const added: { date: string; number: number; question: string }[] = [];
  for (const { date, number, scenario } of puzzles) {
    const existing = splitQuestion(scenario).question;
    if (existing && isOpenQuestion(existing)) continue;
    const question = EARLY_QUESTIONS[date] ?? DEFAULT_QUESTION;
    // Matching on the old text too means a second run at the same moment can't add it twice.
    const { count } = await db.dailyPuzzle.updateMany({
      where: { date, scenario },
      data: { scenario: `${scenario.trimEnd()} ${question}` },
    });
    if (count) added.push({ date, number, question });
  }
  return added;
}
