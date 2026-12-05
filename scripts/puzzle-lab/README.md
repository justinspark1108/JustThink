# Puzzle prompt lab

A quick loop for improving the puzzle generator prompt: generate puzzles from one or more prompt versions, score them against a fixed rubric, and open a side-by-side report you can skim and rate.

## Run it

```bash
# Compare prompt versions: 4 puzzles per theme each, Z.ai writes, Claude judges
ZAI_API_KEY=... ZAI_BASE_URL=... ANTHROPIC_API_KEY=... \
  bun run lab --prompts v1,v3 --gen zai:glm-4.6 --judge anthropic:claude-opus-5-5

# Also have a cheaper model play each puzzle with yes/no questions (the judge hosts)
bun run lab --prompts v3 --gen zai:glm-4.6 --judge anthropic:claude-opus-5-5 --solver anthropic:claude-haiku-5-5

# Score puzzles that came from somewhere else (a JSON file of entries)
bun run lab --import puzzles.json --judge anthropic:claude-opus-5-5

# Fold your ratings (copied from the HTML report) into the summary table
bun run lab --rerender lab-runs/<run>/run.json --ratings ratings.json
```

Each run writes `lab-runs/<timestamp>/report.html`, `report.md` and `run.json` (ignored by git). `bun run lab --help` lists every option.

Models are named `provider:model`:

| Provider | Credentials (environment only) |
|---|---|
| `zai` | `ZAI_BASE_URL` + `ZAI_API_KEY`, or `.z-ai-config`, the same as the app |
| `anthropic` | `ANTHROPIC_API_KEY`, or `ant auth login`. `LAB_CLAUDE_EFFORT` sets effort (default `high`) |
| `openai` | `OPENAI_API_KEY`, plus `OPENAI_BASE_URL` for any OpenAI-compatible host |

Use a different model to judge than to generate. A model grading its own puzzles is generous.

## What gets measured

The judge scores each puzzle from 1 to 5 on:

| Dimension | Weight | Question |
|---|---|---|
| simplicity | 30 | Is the solution one everyday fact, sayable in one breath? |
| click | 25 | Is the twist surprising, and does every detail make sense the moment you hear it? |
| fairness | 20 | Can a player reach it with about 20 yes/no questions, with no rival answer that fits as well? |
| originality | 15 | Is it free of famous classics? |
| brevity | 10 | Is the scenario short, with every detail mattering? |

These roll up into a 0 to 100 overall score. The judge also counts hidden facts (1 is the target), restates the twist, and flags any classic it copies (that's fatal). Word counts come straight from the text, so they can't be inflated. With `--solver`, the report also shows how many puzzles a model actually cracked, and in how many questions.

## Changing the prompt

Prompts live in `src/lib/puzzle-prompts.ts` as numbered versions. To try an idea, add a new version rather than editing one, run it against the current default, and switch `DEFAULT_PROMPT_VERSION` when it wins. The app also honours `PUZZLE_PROMPT_VERSION` so you can try a version in production without a deploy.
