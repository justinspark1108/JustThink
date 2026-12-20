# Puzzle prompt lab

A quick loop for improving the puzzle generator prompt: generate puzzles from one or more prompt versions, score them against a fixed rubric, and open a side-by-side report you can skim and rate.

## Run it

```bash
# Compare prompt versions: 4 puzzles per theme each, DeepSeek writes, Claude judges
DEEPSEEK_API_KEY=... ANTHROPIC_API_KEY=... \
  bun run lab --prompts v1,v3 --gen deepseek:deepseek-flash --judge anthropic:claude-opus-5-5

# Also have a cheaper model play each puzzle with yes/no questions (the judge hosts)
bun run lab --prompts v3 --gen deepseek:deepseek-flash --judge anthropic:claude-opus-5-5 --solver anthropic:claude-haiku-5-5

# Score puzzles that came from somewhere else (a JSON file of entries)
bun run lab --import puzzles.json --judge anthropic:claude-opus-5-5

# Fold your ratings (copied from the HTML report) into the summary table
bun run lab --rerender lab-runs/<run>/run.json --ratings ratings.json

# Review page: puzzle + solution + realistic player questions answered by each host model.
# You mark keep/fix/drop, comment, and pick what you'd answer; agreement per model updates live.
bun run lab --review lab-runs/<run>/run.json --prompts v3 \
  --answerers deepseek:deepseek-flash,anthropic:claude-haiku-5-5 --questioner anthropic:claude-opus-5-5

# Turn the review you copied from that page into review.md, with agreement per model
bun run lab --review lab-runs/<run>/review-run.json --feedback my-review.json
```

The host answers use the app's real hard-mode host prompt (`src/lib/host.ts`), so the review shows what players would get.

Each run writes `lab-runs/<timestamp>/report.html`, `report.md` and `run.json` (ignored by git). `bun run lab --help` lists every option.

Models are named `provider:model`:

The lab calls models through the app's own AI layer (`src/lib/ai.ts`), with the same providers and keys as the app: `anthropic`, `deepseek` and `openai` (see "AI Models" in `SETUP.md`). `LAB_CLAUDE_EFFORT` sets Claude's effort in the lab (default `high`).

Use a different model to judge than to generate. A model grading its own puzzles is generous.

## What gets measured

The judge scores each puzzle from 1 to 5 on:

| Dimension | Weight | Question |
|---|---|---|
| coherence | 25 | One central twist, other facts follow from it, no leap of faith? |
| click | 25 | Is the twist surprising, and does every detail make sense once the story is known? |
| depth | 15 | Does it take a real game (15-25 questions), not two questions? |
| fairness | 20 | Can a player reach it with yes/no questions, with no rival answer that fits as well? |
| originality | 10 | Free of famous classics and overused idea families? |
| brevity | 5 | Is the scenario short, with every detail mattering? |

These roll up into a 0 to 100 overall score. The judge also counts hidden facts (2 or 3 is the target), restates the twist, and flags any classic it copies (that's fatal). Word counts come straight from the text, so they can't be inflated. With `--solver`, the report also shows how many puzzles a model actually cracked, and in how many questions.

## Changing the prompt

Prompts live in `src/lib/puzzle-prompts.ts` as numbered versions. To try an idea, add a new version rather than editing one, run it against the current default, and switch `DEFAULT_PROMPT_VERSION` when it wins. The app also honours `PUZZLE_PROMPT_VERSION` so you can try a version in production without a deploy.
