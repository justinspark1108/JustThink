#!/usr/bin/env bun
// Puzzle prompt lab: generate puzzles from one or more prompt versions, score
// them, and write a side-by-side report. See scripts/puzzle-lab/README.md.

import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import { parseArgs } from 'util';
import { THEMES, PROMPT_VERSIONS, DIFFICULTIES, pickSeeds, type Difficulty, type PuzzleTheme } from '../../src/lib/puzzle-prompts';
import { parsePuzzle } from '../../src/lib/puzzle-gen';
import { createClient, type ModelClient } from './providers';
import { judgePuzzle, metrics, normaliseJudgement, simulateSolve } from './rubric';
import { renderHtml, renderMarkdown, type LabEntry, type LabRun } from './report';
import { hostAnswer, renderReviewHtml, renderReviewMarkdown, writeQuestions, type ReviewFeedback } from './review';

const HELP = `Usage:
  bun run lab --prompts v1,v2 --gen zai:glm-4.6 --judge anthropic:claude-opus-5-5 [options]
  bun run lab --import puzzles.json --judge anthropic:claude-opus-5-5   score puzzles written elsewhere
  bun run lab --rerender lab-runs/<run>/run.json [--ratings ratings.json]
  bun run lab --review lab-runs/<run>/run.json --answerers deepseek:deepseek-flash,zai:glm-4-plus
        build the human review page: puzzle + solution + player questions answered by each host model

Options:
  --prompts      comma-separated prompt versions (default: all)          [${Object.keys(PROMPT_VERSIONS).join(', ')}]
  --themes       comma-separated themes (default: all)                   [${THEMES.join(', ')}]
  --n            puzzles per prompt per theme (per difficulty, if given) (default 4)
  --difficulty   comma-separated difficulties for prompts that support them (v5+): easy, medium, hard
  --gen          generator model, provider:model (default zai:$ZAI_MODEL or glm-4-plus)
  --judge        judge model (default: same as --gen). A different model from --gen is more honest.
  --solver       also make this model play each puzzle with yes/no questions (host = judge model)
  --concurrency  parallel requests (default 2; Z.ai allows about 2 per second)
  --out          output folder (default lab-runs/<timestamp>)
  --note         a line of context shown at the top of the report
  --ratings      ratings JSON copied from the HTML report, merged into the summary

Review options:
  --answerers    host models to compare, comma-separated (they answer with the app's real host prompt)
  --questioner   model that writes realistic player questions (default: first answerer)
  --questions    questions per puzzle (default 8)
  --feedback     review JSON copied from the review page; writes review.md with agreement per model
`;

const { values: args } = parseArgs({
  options: {
    prompts: { type: 'string' },
    themes: { type: 'string' },
    n: { type: 'string', default: '4' },
    difficulty: { type: 'string' },
    gen: { type: 'string' },
    judge: { type: 'string' },
    solver: { type: 'string' },
    concurrency: { type: 'string', default: '2' },
    out: { type: 'string' },
    note: { type: 'string' },
    import: { type: 'string' },
    rerender: { type: 'string' },
    ratings: { type: 'string' },
    review: { type: 'string' },
    answerers: { type: 'string' },
    questioner: { type: 'string' },
    questions: { type: 'string', default: '8' },
    feedback: { type: 'string' },
    rejudge: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (args.help) {
  console.log(HELP);
  process.exit(0);
}

/** Run tasks with at most `limit` in flight. */
async function pool<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, limit) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  }));
}

function list<T extends string>(value: string | undefined, all: readonly T[], what: string): T[] {
  if (!value) return [...all];
  const picked = value.split(',').map(s => s.trim()).filter(Boolean);
  const bad = picked.filter(p => !(all as readonly string[]).includes(p));
  if (bad.length) throw new Error(`Unknown ${what}: ${bad.join(', ')}. Choose from ${all.join(', ')}.`);
  return picked as T[];
}

async function writeRun(run: LabRun, dir: string) {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'run.json'), JSON.stringify(run, null, 2));
  await writeFile(path.join(dir, 'report.md'), renderMarkdown(run));
  await writeFile(path.join(dir, 'report.html'), renderHtml(run));
  console.log(`\nWrote ${dir}/report.html, report.md and run.json`);
  console.log(renderMarkdown(run).split('\n## ')[0]);
}

async function applyRatings(run: LabRun, file: string) {
  const ratings = JSON.parse(await readFile(file, 'utf-8')) as Record<string, { rating?: number; note?: string }>;
  for (const e of run.entries) {
    const r = ratings[e.id];
    if (r?.rating) e.human = { rating: r.rating, note: r.note };
  }
}

async function scoreEntries(entries: LabEntry[], judge: ModelClient | null, solver: ModelClient | null, concurrency: number) {
  let done = 0;
  await pool(entries, concurrency, async e => {
    if (e.error) return;
    try {
      if (judge && (!e.judge || args.rejudge)) e.judge = { ...(await judgePuzzle(judge, e.theme, e.puzzle, e.difficulty)), by: judge.label };
      if (solver && judge && !e.solve) e.solve = { ...(await simulateSolve(solver, judge, e.puzzle)), by: solver.label };
    } catch (err) {
      console.error(`  ${e.id}: scoring failed: ${(err as Error).message}`);
    }
    process.stdout.write(`\r  scored ${++done}/${entries.length}`);
  });
}

async function main() {
  const concurrency = Number(args.concurrency) || 2;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  // Re-render an existing run, optionally with Justin's ratings merged in.
  if (args.rerender) {
    const run = JSON.parse(await readFile(args.rerender, 'utf-8')) as LabRun;
    if (args.ratings) await applyRatings(run, args.ratings);
    await writeRun(run, args.out ?? path.dirname(args.rerender));
    return;
  }

  // Human review page: puzzle + solution + host answers to realistic questions.
  if (args.review) {
    const run = JSON.parse(await readFile(args.review, 'utf-8')) as LabRun;
    if (args.prompts) {
      const keep = args.prompts.split(',').map(s => s.trim());
      run.entries = run.entries.filter(e => keep.includes(e.promptVersion));
      run.promptVersions = run.promptVersions.filter(v => keep.includes(v.id));
    }
    const answerers = (args.answerers ?? '').split(',').map(s => s.trim()).filter(Boolean).map(createClient);
    if (answerers.length) {
      const questioner = createClient(args.questioner ?? answerers[0].label);
      const perPuzzle = Math.max(1, Number(args.questions) || 8);
      let done = 0;
      const live = run.entries.filter(e => !e.error);
      console.log(`Writing questions with ${questioner.label}, answering with ${answerers.map(a => a.label).join(', ')}...`);
      await pool(live, concurrency, async e => {
        try {
          if (!e.questions?.length) e.questions = (await writeQuestions(questioner, e, perPuzzle)).map(q => ({ q, answers: {} }));
          for (const qc of e.questions) {
            for (const a of answerers) {
              if (!qc.answers[a.label]) qc.answers[a.label] = await hostAnswer(a, e, qc.q);
            }
          }
        } catch (err) {
          console.error(`  ${e.id}: ${(err as Error).message}`);
        }
        process.stdout.write(`\r  ${++done}/${live.length} puzzles`);
      });
    }
    const dir = args.out ?? path.dirname(args.review);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'review-run.json'), JSON.stringify(run, null, 2));
    await writeFile(path.join(dir, 'review.html'), renderReviewHtml(run));
    if (args.feedback) {
      const feedback = JSON.parse(await readFile(args.feedback, 'utf-8')) as ReviewFeedback;
      await writeFile(path.join(dir, 'review.md'), renderReviewMarkdown(run, feedback));
      console.log(renderReviewMarkdown(run, feedback).split('\n## ')[0]);
    }
    console.log(`\nWrote ${dir}/review.html${args.feedback ? ' and review.md' : ''}`);
    return;
  }

  // Score puzzles written somewhere else (by hand, by another tool, or by a model in chat).
  if (args.import) {
    const file = JSON.parse(await readFile(args.import, 'utf-8')) as Partial<LabRun> & { entries: Partial<LabEntry>[] };
    const run: LabRun = {
      id: file.id ?? `import-${stamp}`,
      createdAt: file.createdAt ?? new Date().toISOString(),
      note: args.note ?? file.note,
      promptVersions: file.promptVersions
        ?? [...new Set(file.entries.map(e => e.promptVersion!))].map(id => ({ id, summary: PROMPT_VERSIONS[id]?.summary ?? '' })),
      entries: file.entries.map((e, i) => {
        const raw = e.judge as unknown as Record<string, unknown> | undefined;
        const judged = raw ? normaliseJudgement(raw) : null;
        return {
          id: e.id ?? `${e.promptVersion}-${e.theme}-${i}`,
          promptVersion: e.promptVersion!,
          theme: e.theme!,
          seed: e.seed,
          generator: e.generator ?? 'imported',
          puzzle: e.puzzle!,
          metrics: metrics(e.puzzle!),
          judge: judged ? { ...judged, by: (raw?.by as string) ?? 'imported' } : undefined,
        };
      }),
    };
    const judge = args.judge ? await createClient(args.judge) : null;
    const solver = args.solver ? await createClient(args.solver) : null;
    if (judge) await scoreEntries(run.entries, judge, solver, concurrency);
    if (args.ratings) await applyRatings(run, args.ratings);
    await writeRun(run, args.out ?? path.join('lab-runs', run.id));
    return;
  }

  // Full loop: generate, judge, (solve), report.
  const versions = list(args.prompts, Object.keys(PROMPT_VERSIONS), 'prompt version');
  const themes = list(args.themes, THEMES, 'theme') as PuzzleTheme[];
  const n = Math.max(1, Number(args.n) || 4);
  const genSpec = args.gen ?? `zai:${process.env.ZAI_MODEL || 'glm-4-plus'}`;
  const generator = await createClient(genSpec);
  const judge = await createClient(args.judge ?? genSpec);
  const solver = args.solver ? await createClient(args.solver) : null;
  if (judge.label === generator.label) console.warn('Note: the generator is also the judge, so scores will run generous.');

  const run: LabRun = {
    id: stamp,
    createdAt: new Date().toISOString(),
    note: args.note ?? `Generator ${generator.label}, judge ${judge.label}${solver ? `, solver ${solver.label}` : ''}.`,
    promptVersions: versions.map(id => ({ id, summary: PROMPT_VERSIONS[id].summary })),
    entries: [],
  };

  // Every version gets the same seeds per theme, so the comparison is fair.
  const difficulties: (Difficulty | undefined)[] = args.difficulty ? list(args.difficulty, DIFFICULTIES, 'difficulty') : [undefined];
  const jobs = versions.flatMap(v => themes.flatMap((theme, t) => difficulties.flatMap((difficulty, d) =>
    pickSeeds(n, t * 5 + d * 3).map((seed, k) => ({ v, theme, seed, k, difficulty })))));

  console.log(`Generating ${jobs.length} puzzles with ${generator.label}...`);
  let done = 0;
  await pool(jobs, concurrency, async ({ v, theme, seed, k, difficulty }) => {
    const prompt = PROMPT_VERSIONS[v];
    const id = `${v}-${theme.replace(/\s+/g, '-')}${difficulty ? `-${difficulty}` : ''}-${k + 1}`;
    const base = { id, promptVersion: v, theme, seed, difficulty, generator: generator.label };
    try {
      const opts = { difficulty };
      const reply = await generator.complete({ system: prompt.system(theme, [], opts), user: prompt.user(theme, seed, opts), temperature: 0.95, maxTokens: 4000 });
      const puzzle = parsePuzzle(reply);
      if (!puzzle) throw new Error(`unparseable reply: ${reply.slice(0, 120)}`);
      run.entries.push({ ...base, puzzle, metrics: metrics(puzzle) });
    } catch (err) {
      run.entries.push({ ...base, puzzle: { scenario: '', solution: '' }, metrics: metrics({ scenario: '', solution: '' }), error: (err as Error).message });
    }
    process.stdout.write(`\r  generated ${++done}/${jobs.length}`);
  });
  run.entries.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

  console.log(`\nScoring with ${judge.label}${solver ? ` and solving with ${solver.label}` : ''}...`);
  await scoreEntries(run.entries, judge, solver, concurrency);
  await writeRun(run, args.out ?? path.join('lab-runs', stamp));
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
