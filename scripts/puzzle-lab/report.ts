// Renders a lab run as Markdown (for chat and PRs) and as one self-contained
// HTML page (for skimming and rating side by side).

import { DIMENSIONS, type Dimension, type Judgement, type LabPuzzle, type Metrics, type SolveResult } from './rubric';
import type { QuestionCheck } from './review';

export interface LabEntry {
  id: string;
  promptVersion: string;
  theme: string;
  seed?: string;
  difficulty?: string;
  generator: string;
  puzzle: LabPuzzle;
  metrics: Metrics;
  judge?: Judgement & { by: string };
  solve?: SolveResult & { by: string };
  human?: { rating: number; note?: string };
  /** Player questions with each host model's answer, for the review page. */
  questions?: QuestionCheck[];
  error?: string;
}

export interface LabRun {
  id: string;
  createdAt: string;
  note?: string;
  promptVersions: { id: string; summary: string }[];
  entries: LabEntry[];
}

const DIMS = Object.keys(DIMENSIONS) as Dimension[];

interface VersionSummary {
  version: string;
  count: number;
  overall: number | null;
  dims: Record<Dimension, number | null>;
  oneFact: number | null; // share with 2-3 hidden facts (rubric 2's target)
  fatal: number;
  scenarioWords: number | null;
  solutionWords: number | null;
  solved: string; // "3/4" or "-"
  human: number | null;
}

function avg(raw: (number | undefined)[]): number | null {
  // Older runs were scored on an earlier rubric and lack newer dimensions.
  const values = raw.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function summarise(run: LabRun): VersionSummary[] {
  return run.promptVersions.map(({ id }) => {
    const es = run.entries.filter(e => e.promptVersion === id && !e.error);
    const judged = es.filter(e => e.judge).map(e => e.judge!);
    const solved = es.filter(e => e.solve);
    const dims = {} as Record<Dimension, number | null>;
    for (const d of DIMS) dims[d] = avg(judged.map(j => j.scores[d]));
    return {
      version: id,
      count: es.length,
      overall: avg(judged.map(j => j.overall)),
      dims,
      oneFact: judged.length ? judged.filter(j => j.hiddenFacts >= 2 && j.hiddenFacts <= 3).length / judged.length : null,
      fatal: judged.filter(j => j.fatal).length,
      scenarioWords: avg(es.map(e => e.metrics.scenarioWords)),
      solutionWords: avg(es.map(e => e.metrics.solutionWords)),
      solved: solved.length ? `${solved.filter(e => e.solve!.solved).length}/${solved.length}` : '-',
      human: avg(es.filter(e => e.human).map(e => e.human!.rating)),
    };
  });
}

const fmt = (n: number | null, digits = 1) => (n === null ? '-' : n.toFixed(digits));
const pct = (n: number | null) => (n === null ? '-' : `${Math.round(n * 100)}%`);

export function renderMarkdown(run: LabRun): string {
  const rows = summarise(run);
  const lines: string[] = [];
  lines.push(`# Puzzle prompt lab: ${run.id}`, '');
  if (run.note) lines.push(run.note, '');
  lines.push('| Prompt | Puzzles | Overall /100 | ' + DIMS.map(d => `${d} /5`).join(' | ') + ' | 2-3 facts | Fatal | Scenario words | Solution words | Solver | Your rating |');
  lines.push('|' + Array(3 + DIMS.length + 6).fill('---').join('|') + '|');
  for (const r of rows) {
    lines.push(`| ${r.version} | ${r.count} | ${fmt(r.overall, 0)} | ${DIMS.map(d => fmt(r.dims[d])).join(' | ')} | ${pct(r.oneFact)} | ${r.fatal} | ${fmt(r.scenarioWords, 0)} | ${fmt(r.solutionWords, 0)} | ${r.solved} | ${fmt(r.human)} |`);
  }
  lines.push('', ...run.promptVersions.map(v => `- **${v.id}**: ${v.summary}`), '');

  const themes = [...new Set(run.entries.map(e => e.theme))];
  for (const theme of themes) {
    lines.push(`## ${theme}`, '');
    for (const { id } of run.promptVersions) {
      const es = run.entries.filter(e => e.theme === theme && e.promptVersion === id);
      if (!es.length) continue;
      lines.push(`### ${id}`, '');
      for (const e of es) {
        if (e.error) { lines.push(`- _failed: ${e.error}_`, ''); continue; }
        const j = e.judge;
        lines.push(`**${e.id}**${j ? ` · ${j.overall}/100 · ${DIMS.filter(d => j.scores[d]).map(d => `${d[0].toUpperCase()}${j.scores[d]}`).join(' ')}${j.fatal ? ' · FATAL' : ''}` : ''} · ${e.metrics.scenarioWords} words`);
        lines.push('', `> ${e.puzzle.scenario}`, '');
        if (e.puzzle.twist) lines.push(`Twist: ${e.puzzle.twist}`, '');
        lines.push(`Solution: ${e.puzzle.solution}`, '');
        if (j) lines.push(`_Judge: ${j.verdict}${j.flaws.length ? ` Flaws: ${j.flaws.join('; ')}` : ''}_`, '');
        if (e.solve) lines.push(`_Solver: ${e.solve.solved ? `solved in ${e.solve.questions} questions` : 'did not solve'}_`, '');
      }
    }
  }
  return lines.join('\n');
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderHtml(run: LabRun): string {
  const rows = summarise(run);
  const versions = run.promptVersions.map(v => v.id);
  const themes = [...new Set(run.entries.map(e => e.theme))];

  const summary = `<table class="summary"><thead><tr><th>Prompt</th><th>Overall</th>${DIMS.map(d => `<th title="${esc(DIMENSIONS[d])}">${d}</th>`).join('')}<th>2-3 facts</th><th>Fatal</th><th>Scenario words</th><th>Solver</th></tr></thead><tbody>${rows
    .map(r => `<tr><td><b>${esc(r.version)}</b></td><td class="big">${fmt(r.overall, 0)}</td>${DIMS.map(d => `<td>${fmt(r.dims[d])}</td>`).join('')}<td>${pct(r.oneFact)}</td><td>${r.fatal}</td><td>${fmt(r.scenarioWords, 0)}</td><td>${r.solved}</td></tr>`)
    .join('')}</tbody></table>
    <ul class="versions">${run.promptVersions.map(v => `<li><b>${esc(v.id)}</b>: ${esc(v.summary)}</li>`).join('')}</ul>`;

  const card = (e: LabEntry) => {
    if (e.error) return `<div class="card failed">Generation failed: ${esc(e.error)}</div>`;
    const j = e.judge;
    const chips = j ? DIMS.filter(d => j.scores[d]).map(d => `<span class="chip s${j.scores[d]}" title="${esc(DIMENSIONS[d])}">${d} ${j.scores[d]}</span>`).join('') : '';
    return `<div class="card" data-id="${esc(e.id)}" data-version="${esc(e.promptVersion)}">
      <div class="head"><span class="score">${j ? j.overall : '–'}</span>${j?.fatal ? '<span class="fatal">fatal</span>' : ''}<span class="meta">${e.difficulty ? `${esc(e.difficulty)} · ` : ''}${e.puzzle.twistType ? `${esc(e.puzzle.twistType)} · ` : ''}${e.metrics.scenarioWords} words${e.seed ? ` · ${esc(e.seed)}` : ''}</span></div>
      <p class="scenario">${esc(e.puzzle.scenario)}</p>
      <details><summary>Reveal</summary>
        ${e.puzzle.twist ? `<p class="twist">${esc(e.puzzle.twist)}</p>` : ''}
        <p class="solution">${esc(e.puzzle.solution)}</p>
        ${j ? `<div class="chips">${chips}</div><p class="verdict">${esc(j.verdict)}</p>${j.flaws.length ? `<ul class="flaws">${j.flaws.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}` : ''}
        ${e.solve ? `<p class="meta">Solver (${esc(e.solve.by)}): ${e.solve.solved ? `solved in ${e.solve.questions} questions` : 'did not solve'}</p>` : ''}
      </details>
      <div class="rate"><span>Aha?</span>${[1, 2, 3, 4, 5].map(n => `<button data-n="${n}">${n}</button>`).join('')}<input placeholder="note" /></div>
    </div>`;
  };

  const sections = themes.map(theme => `<section><h2>${esc(theme)}</h2><div class="grid" style="grid-template-columns: repeat(${versions.length}, minmax(0, 1fr))">
    ${versions.map(v => `<div class="col"><h3>${esc(v)}</h3>${run.entries.filter(e => e.theme === theme && e.promptVersion === v).map(card).join('')}</div>`).join('')}
  </div></section>`).join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Puzzle prompt lab: ${esc(run.id)}</title>
<style>
:root { --bg:#faf9f7; --fg:#1d1d1b; --muted:#6b6862; --card:#fff; --line:#e6e2dc; --accent:#7a4cc2; }
@media (prefers-color-scheme: dark) { :root { --bg:#161514; --fg:#ecebe8; --muted:#a29f99; --card:#211f1d; --line:#35322e; --accent:#b99af0; } }
* { box-sizing: border-box; }
body { margin:0; padding:24px; font:15px/1.5 system-ui, sans-serif; background:var(--bg); color:var(--fg); }
h1 { font-size:22px; margin:0 0 4px; } h2 { font-size:18px; margin:32px 0 12px; text-transform:capitalize; } h3 { font-size:14px; color:var(--muted); margin:0 0 8px; }
.note { color:var(--muted); max-width:70ch; }
table.summary { border-collapse:collapse; margin:16px 0 8px; font-variant-numeric:tabular-nums; }
.summary th, .summary td { padding:6px 10px; border-bottom:1px solid var(--line); text-align:right; } .summary th:first-child, .summary td:first-child { text-align:left; }
.summary th { font-weight:500; color:var(--muted); font-size:13px; } .big { font-weight:600; font-size:16px; }
.versions { color:var(--muted); font-size:13px; padding-left:18px; }
.grid { display:grid; gap:16px; } .col { min-width:0; }
.card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px; margin-bottom:12px; }
.card.failed { color:var(--muted); font-style:italic; }
.head { display:flex; gap:8px; align-items:baseline; } .score { font-weight:700; font-size:18px; } .meta { color:var(--muted); font-size:12px; }
.fatal { background:#c0392b; color:#fff; border-radius:4px; padding:0 6px; font-size:12px; }
.scenario { font-size:16px; margin:8px 0; }
details summary { cursor:pointer; color:var(--accent); font-size:13px; }
.twist { font-weight:600; margin:8px 0 4px; } .solution { margin:4px 0; color:var(--fg); } .verdict { color:var(--muted); font-style:italic; margin:6px 0; font-size:13px; }
.flaws { margin:4px 0; padding-left:18px; color:var(--muted); font-size:13px; }
.chips { display:flex; flex-wrap:wrap; gap:4px; margin-top:6px; } .chip { font-size:11px; border-radius:4px; padding:1px 6px; border:1px solid var(--line); }
.chip.s1, .chip.s2 { border-color:#c0392b; } .chip.s4, .chip.s5 { border-color:#2e8b57; }
.rate { display:flex; gap:4px; align-items:center; margin-top:10px; font-size:13px; color:var(--muted); }
.rate button { width:28px; height:28px; border:1px solid var(--line); border-radius:6px; background:transparent; color:var(--fg); cursor:pointer; }
.rate button.on { background:var(--accent); border-color:var(--accent); color:#fff; }
.rate input { flex:1; min-width:0; height:28px; border:1px solid var(--line); border-radius:6px; background:transparent; color:var(--fg); padding:0 8px; }
.bar { position:sticky; top:0; background:var(--bg); padding:8px 0; display:flex; gap:12px; align-items:center; z-index:1; }
.bar button { border:1px solid var(--accent); background:var(--accent); color:#fff; border-radius:6px; padding:6px 12px; cursor:pointer; }
#tally { color:var(--muted); font-size:13px; }
@media (max-width: 800px) { .grid { grid-template-columns: 1fr !important; } }
</style></head><body>
<h1>Puzzle prompt lab</h1>
<p class="note">${esc(run.id)} · ${esc(run.createdAt)}${run.note ? `<br>${esc(run.note)}` : ''}</p>
${summary}
<div class="bar"><button id="export">Copy my ratings</button><span id="tally"></span></div>
${sections}
<script>
const KEY = 'puzzle-lab:${run.id.replace(/[^a-zA-Z0-9_-]/g, '')}';
const state = JSON.parse(localStorage.getItem(KEY) || '{}');
const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); tally(); };
function tally() {
  const by = {};
  document.querySelectorAll('.card[data-id]').forEach(c => {
    const r = state[c.dataset.id]; if (!r || !r.rating) return;
    (by[c.dataset.version] ||= []).push(r.rating);
  });
  document.getElementById('tally').textContent = Object.entries(by)
    .map(([v, rs]) => v + ': ' + (rs.reduce((a, b) => a + b, 0) / rs.length).toFixed(1) + ' (' + rs.length + ')').join('   ') || 'Rate each puzzle 1-5 for how good the aha is.';
}
document.querySelectorAll('.card[data-id]').forEach(card => {
  const id = card.dataset.id, r = state[id] || {};
  const buttons = card.querySelectorAll('.rate button'), input = card.querySelector('.rate input');
  const paint = () => buttons.forEach(b => b.classList.toggle('on', Number(b.dataset.n) === (state[id] || {}).rating));
  buttons.forEach(b => b.addEventListener('click', () => { state[id] = { ...(state[id] || {}), rating: Number(b.dataset.n) }; paint(); save(); }));
  input.value = r.note || '';
  input.addEventListener('change', () => { state[id] = { ...(state[id] || {}), note: input.value }; save(); });
  paint();
});
document.getElementById('export').addEventListener('click', async () => {
  const text = JSON.stringify(state, null, 2);
  try { await navigator.clipboard.writeText(text); document.getElementById('export').textContent = 'Copied'; }
  catch { const w = document.createElement('textarea'); w.value = text; document.body.appendChild(w); w.select(); }
});
tally();
</script>
</body></html>`;
}
