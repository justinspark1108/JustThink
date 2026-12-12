// Human review: one page where you read each puzzle and its solution, mark
// keep / fix / drop with a comment, and check the game host's yes/no answers
// against what you would have said. Agreement per model updates as you go.

import { extractJson } from '../../src/lib/ai';
import { hostSystemPrompt } from '../../src/lib/host';
import { parseAnswer } from '../../src/lib/guard';
import type { ModelClient } from './providers';
import type { LabEntry, LabRun } from './report';

export interface QuestionCheck {
  q: string;
  /** Answer per model label: YES, NO or NOT RELEVANT. */
  answers: Record<string, string>;
}

export interface ReviewFeedback {
  [entryId: string]: {
    verdict?: 'keep' | 'fix' | 'drop';
    /** Old reviews (rounds 1-5): aha from 1 to 5. */
    rating?: number;
    /** From round 6: would this ship as today's JustThink? Only blind-wife quality passes. */
    ship?: 'yes' | 'no';
    /** Does the genre hint fit without giving the twist away? */
    genreHint?: 'fits' | 'gives-away' | 'wrong-genre';
    comment?: string;
    /** Your answer per question index. */
    answers?: Record<string, string>;
  };
}

const QUESTION_WRITER = (n: number) => `You are helping test a lateral thinking puzzle game. Given a puzzle and its hidden solution, write ${n} yes/no questions that real players would ask while trying to solve it, in the order they might ask them.

Mix them like a real game: a few early, broad questions; some red herrings that sound reasonable but are wrong; a couple that touch details that don't matter; and two or three that are on the right track. Include at least one question where the right answer is debatable (a careful human host might hesitate). Don't copy the solution's wording.

Return ONLY JSON: {"questions": ["...", "..."]}`;

export async function writeQuestions(writer: ModelClient, e: LabEntry, n: number): Promise<string[]> {
  const reply = await writer.complete({
    system: QUESTION_WRITER(n),
    user: `Scenario: ${e.puzzle.scenario}\nHidden solution: ${e.puzzle.solution}`,
    temperature: 0.8,
    maxTokens: 1500,
  });
  const parsed = extractJson(reply);
  const qs = Array.isArray(parsed?.questions) ? parsed.questions : [];
  return qs.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, n);
}

/** Ask one host model each question, with the app's real hard-mode host prompt and no history. */
export async function hostAnswer(host: ModelClient, e: LabEntry, q: string): Promise<string> {
  const reply = await host.complete({
    system: hostSystemPrompt('hard', e.puzzle.scenario, e.puzzle.solution, []),
    user: q,
    temperature: 0.1,
    maxTokens: 300, // same headroom as the app's host
    answerOnly: true,
  });
  return parseAnswer(reply);
}

// ---------------------------------------------------------------------------

export function agreement(run: LabRun, feedback: ReviewFeedback): Record<string, { agree: number; total: number }> {
  const out: Record<string, { agree: number; total: number }> = {};
  for (const e of run.entries) {
    const mine = feedback[e.id]?.answers ?? {};
    (e.questions ?? []).forEach((qc, i) => {
      const human = mine[String(i)];
      if (!human) return;
      for (const [model, ans] of Object.entries(qc.answers)) {
        const a = (out[model] ??= { agree: 0, total: 0 });
        a.total++;
        if (ans === human) a.agree++;
      }
    });
  }
  return out;
}

export function renderReviewMarkdown(run: LabRun, feedback: ReviewFeedback): string {
  const lines = [`# Review: ${run.id}`, ''];
  const agree = agreement(run, feedback);
  if (Object.keys(agree).length) {
    lines.push('| Host model | Agrees with you |', '|---|---|');
    for (const [m, a] of Object.entries(agree)) lines.push(`| ${m} | ${Math.round(100 * a.agree / a.total)}% (${a.agree}/${a.total}) |`);
    lines.push('');
  }
  for (const e of run.entries.filter(x => !x.error)) {
    const f = feedback[e.id] ?? {};
    lines.push(`## ${e.id}${f.verdict ? ` · ${f.verdict.toUpperCase()}` : ''}${f.ship ? ` · ship: ${f.ship}` : ''}${f.genreHint ? ` · genre hint: ${f.genreHint}` : ''}${f.rating ? ` · ${f.rating}/5` : ''}`, '', `> ${e.puzzle.scenario}`, '', `Solution: ${e.puzzle.solution}`, '');
    if (f.comment) lines.push(`**Your comment:** ${f.comment}`, '');
    (e.questions ?? []).forEach((qc, i) => {
      const human = f.answers?.[String(i)];
      const models = Object.entries(qc.answers).map(([m, a]) => `${m.split(':')[1] ?? m}: ${a}${human && a !== human ? ' ✗' : ''}`).join(', ');
      lines.push(`- ${qc.q} — ${models}${human ? ` · you: ${human}` : ''}`);
    });
    lines.push('');
  }
  return lines.join('\n');
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const SHORT: Record<string, string> = { YES: 'Yes', NO: 'No', 'NOT RELEVANT': 'N/R' };

export function renderReviewHtml(run: LabRun): string {
  const entries = run.entries.filter(e => !e.error);
  const models = [...new Set(entries.flatMap(e => (e.questions ?? []).flatMap(q => Object.keys(q.answers))))];

  const card = (e: LabEntry) => `
<article class="p" data-id="${esc(e.id)}">
  <header><span class="tag" title="The genre hint players see">${esc(e.theme)}</span>${e.difficulty ? `<span class="tag lvl">${esc(e.difficulty)}</span>` : ''}${e.puzzle.twistType ? `<span class="id">${esc(e.puzzle.twistType)}</span>` : ''}<span class="id">${esc(e.id)}</span>${e.judge ? `<span class="id">judge ${e.judge.overall}/100</span>` : ''}</header>
  <p class="scn">${esc(e.puzzle.scenario)}</p>
  <div class="sol">${e.puzzle.twist ? `<b>${esc(e.puzzle.twist)}</b> ` : ''}${esc(e.puzzle.solution)}</div>
  <div class="row">
    <div class="seg verdict">${['keep', 'fix', 'drop'].map(v => `<button type="button" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
  </div>
  <div class="row">
    <span class="q">Ship as today's JustThink?</span>
    <div class="seg ship">${[['yes', 'Yes'], ['no', 'No']].map(([v, l]) => `<button type="button" data-s="${v}">${l}</button>`).join('')}</div>
  </div>
  <div class="row">
    <span class="q">Genre hint "${esc(e.theme)}"</span>
    <div class="seg genre">${[['fits', 'Fits'], ['gives-away', 'Gives it away'], ['wrong-genre', 'Wrong genre']].map(([v, l]) => `<button type="button" data-g="${v}">${l}</button>`).join('')}</div>
  </div>
  <textarea placeholder="Comments on the puzzle or the solution: what's off, what would make it click?"></textarea>
  ${e.questions?.length ? `<table class="qs"><thead><tr><th>Player question</th>${models.map(m => `<th>${esc(m.split(':')[1] ?? m)}</th>`).join('')}<th>What would you say?</th></tr></thead><tbody>
  ${e.questions.map((qc, i) => `<tr data-q="${i}" data-answers='${esc(JSON.stringify(qc.answers))}'><td>${esc(qc.q)}</td>${models.map(m => `<td class="a">${esc(SHORT[qc.answers[m]] ?? '–')}</td>`).join('')}<td><div class="seg mine">${['YES', 'NO', 'NOT RELEVANT'].map(a => `<button type="button" data-a="${a}">${SHORT[a]}</button>`).join('')}</div></td></tr>`).join('')}
  </tbody></table>` : ''}
</article>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Puzzle review</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#f6f4ef,#151413);--card:light-dark(#fff,#201e1c);--ink:light-dark(#1c1b19,#ecebe7);--mute:light-dark(#6a665f,#a29e96);--line:light-dark(#e3dfd6,#35322e);--acc:light-dark(#5b3fc4,#b49cf5);--bad:light-dark(#b3261e,#ff8a80);--good:light-dark(#1f7a4d,#7fd8a6)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif;overflow-x:clip}
main{max-width:980px;margin:0 auto;padding:24px 16px 80px}
h1{font-size:30px;line-height:1.1;margin:0 0 6px}
.lead{color:var(--mute);margin:0 0 16px;max-width:70ch}
.bar{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 0;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center}
.stat{font-variant-numeric:tabular-nums}.stat b{font-size:18px}
.bar button{margin-left:auto;min-height:40px;padding:0 16px;border:0;border-radius:8px;background:var(--acc);color:#fff;font:inherit;cursor:pointer}
.p{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px;margin:16px 0}
.p header{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:13px;color:var(--mute)}
.tag{background:var(--acc);color:#fff;border-radius:4px;padding:1px 8px;text-transform:capitalize}.tag.lvl{background:transparent;color:var(--ink);border:1px solid var(--line)}
.scn{font-size:19px;line-height:1.4;margin:10px 0}
.sol{border-left:3px solid var(--acc);padding:4px 0 4px 12px;color:var(--ink);margin:0 0 12px}
.row{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:10px}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.seg button{min-width:44px;min-height:40px;border:0;border-right:1px solid var(--line);background:transparent;color:var(--ink);font:inherit;font-size:14px;cursor:pointer;padding:0 10px}
.seg button:last-child{border-right:0}
.seg button.on{background:var(--acc);color:#fff}
.verdict button[data-v=drop].on,.ship button[data-s=no].on{background:var(--bad)}.verdict button[data-v=keep].on,.ship button[data-s=yes].on{background:var(--good)}
.row .q{align-self:center;min-width:190px;font-size:14px;color:var(--mute)}
textarea{width:100%;min-height:64px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--ink);font:inherit;font-size:16px;padding:8px 10px;resize:vertical}
.qs{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}
.qs th{text-align:left;font-weight:500;color:var(--mute);font-size:12px;padding:6px;border-bottom:1px solid var(--line)}
.qs td{padding:6px;border-bottom:1px solid var(--line);vertical-align:middle}
.qs td.a{white-space:nowrap;font-weight:600}
.qs td.a.miss{color:var(--bad);text-decoration:line-through}
.qs .seg button{min-width:40px;min-height:36px;padding:0 8px}
button:focus-visible,textarea:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
@media(max-width:600px){.qs thead{display:none}.qs tr{display:grid;grid-template-columns:repeat(${Math.max(1, models.length)},auto) 1fr;gap:4px 10px;padding:8px 0;border-bottom:1px solid var(--line)}.qs td{border:0;padding:0}.qs td:first-child{grid-column:1/-1}}
</style></head><body><main>
<h1>Puzzle review</h1>
<p class="lead">${esc(run.note ?? run.id)}<br>For each puzzle: mark Keep, Fix or Drop; say whether you'd ship it as today's JustThink (only a blind-wife-level puzzle is a yes); check the genre hint fits without giving the twist away; and leave a comment. Then, for each player question, pick what you would have answered as host. Model answers that disagree with you turn red. Your marks stay in this browser; press Copy to send them back.</p>
<div class="bar"><span class="stat" id="progress"></span><span class="stat" id="agree"></span><button type="button" id="copy">Copy my review</button></div>
${entries.map(card).join('')}
</main>
<script>{
const KEY='puzzle-review:${run.id.replace(/[^a-zA-Z0-9_-]/g, '')}';
let state={};try{state=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(state))}catch(e){}refresh()};
const get=id=>(state[id]??={});
function refresh(){
  const cards=[...document.querySelectorAll('.p')];
  const done=cards.filter(c=>get(c.dataset.id).verdict).length;
  document.getElementById('progress').innerHTML='<b>'+done+'/'+cards.length+'</b> puzzles reviewed';
  const tally={};
  cards.forEach(c=>{const mine=get(c.dataset.id).answers||{};c.querySelectorAll('tr[data-q]').forEach(tr=>{
    const human=mine[tr.dataset.q];const ans=JSON.parse(tr.dataset.answers);const cells=tr.querySelectorAll('td.a');
    Object.keys(ans).forEach((m,i)=>{const t=(tally[m]??={a:0,n:0});if(human){t.n++;if(ans[m]===human)t.a++}
      if(cells[i])cells[i].classList.toggle('miss',!!human&&ans[m]!==human)});
  })});
  document.getElementById('agree').textContent=Object.entries(tally).filter(([,t])=>t.n).map(([m,t])=>(m.split(':')[1]||m)+' agrees '+Math.round(100*t.a/t.n)+'% ('+t.a+'/'+t.n+')').join(' · ')||'Mark a few host answers to see agreement.';
}
document.querySelectorAll('.p').forEach(card=>{
  const id=card.dataset.id,s=get(id);
  const paint=()=>{card.querySelectorAll('[data-v]').forEach(b=>b.classList.toggle('on',get(id).verdict===b.dataset.v));
    card.querySelectorAll('[data-s]').forEach(b=>b.classList.toggle('on',get(id).ship===b.dataset.s));
    card.querySelectorAll('[data-g]').forEach(b=>b.classList.toggle('on',get(id).genreHint===b.dataset.g));
    card.querySelectorAll('tr[data-q]').forEach(tr=>tr.querySelectorAll('[data-a]').forEach(b=>b.classList.toggle('on',(get(id).answers||{})[tr.dataset.q]===b.dataset.a)))};
  card.querySelectorAll('[data-v]').forEach(b=>b.addEventListener('click',()=>{get(id).verdict=get(id).verdict===b.dataset.v?undefined:b.dataset.v;paint();save()}));
  card.querySelectorAll('[data-s]').forEach(b=>b.addEventListener('click',()=>{get(id).ship=get(id).ship===b.dataset.s?undefined:b.dataset.s;paint();save()}));
  card.querySelectorAll('[data-g]').forEach(b=>b.addEventListener('click',()=>{get(id).genreHint=get(id).genreHint===b.dataset.g?undefined:b.dataset.g;paint();save()}));
  card.querySelectorAll('tr[data-q]').forEach(tr=>tr.querySelectorAll('[data-a]').forEach(b=>b.addEventListener('click',()=>{const a=(get(id).answers??={});a[tr.dataset.q]=a[tr.dataset.q]===b.dataset.a?undefined:b.dataset.a;paint();save()})));
  const ta=card.querySelector('textarea');ta.value=s.comment||'';ta.addEventListener('input',()=>{get(id).comment=ta.value;save()});
  paint();
});
document.getElementById('copy').addEventListener('click',async e=>{
  const text=JSON.stringify(state,null,1);
  try{await navigator.clipboard.writeText(text);e.target.textContent='Copied. Paste it in the chat'}
  catch(err){e.target.textContent='Copy failed';const t=document.createElement('textarea');t.value=text;t.readOnly=true;t.style.minHeight='200px';document.querySelector('.bar').after(t);t.select()}
});
refresh();
}</script>
</body></html>`;
}
