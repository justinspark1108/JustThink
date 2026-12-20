# JustThink

A daily lateral thinking puzzle game. You get a strange scenario, ask yes/no questions, and try to work out what really happened.

## How it plays

- **One puzzle a day.** Everyone gets the same puzzle, and the day flips at midnight in `DAILY_TIMEZONE` (New York by default).
- **Ask yes/no questions.** An AI host answers each one with yes, no, or not relevant.
- **Guess the solution.** Your guess is graded, and you can give up to see the answer.
- **Streaks and sharing.** Results and streaks are saved in the browser, and you can share how you did.
- **Archive.** Past daily puzzles stay playable.
- **Free play** (off by default, `ENABLE_FREE_PLAY=1`) generates a fresh puzzle on demand.

Puzzle solutions are sealed on the server and only reach the browser after a solve or give-up.

## How the daily puzzle is made

A GitHub Actions job (`.github/workflows/daily-puzzle.yml`) runs twice a day and fills in today's and tomorrow's puzzles. For each day it writes several candidates, has an AI judge score them for consistency, fairness, "aha" and originality, and saves the winner with all candidates to Postgres (`DailyPuzzle` table). Themes and difficulty rotate by day.

Each AI job picks its own model from environment variables (`AI_GENERATE_MODEL`, `AI_JUDGE_MODEL`, `AI_CHECK_MODEL`), with Anthropic, DeepSeek and any OpenAI-compatible provider supported (DeepSeek Flash is the default). See [SETUP.md](SETUP.md#ai-models) for the details.

## Tech stack

Next.js 16 (App Router), TypeScript, Tailwind CSS 4, shadcn/ui, Prisma with Postgres (Neon in production), deployed on Vercel.

## Quick start

```bash
bun install

# Postgres for local development
docker run -d --name justthink-db -e POSTGRES_PASSWORD=pg -p 5432:5432 postgres:16
cp .env.example .env          # then add DEEPSEEK_API_KEY (or another provider key)
bunx prisma db push

bun run dev                   # http://localhost:3000
```

To create a daily puzzle locally, run `bun run daily`.

## Project layout

```
src/app/page.tsx          Game UI
src/app/api/
  daily/                  Today's puzzle and the archive
  question/               Answers yes/no questions
  solution/               Grades guesses
  reveal/                 Reveals the solution after a give-up
  generate/               Free play puzzles
  rate/                   Player ratings
  cron/daily/             Daily generation endpoint
scripts/daily-generate.ts Daily puzzle job (run by GitHub Actions)
scripts/puzzle-lab/       Prompt lab for comparing prompts and models
prisma/schema.prisma      Database schema
```

## More docs

- [SETUP.md](SETUP.md): full setup, AI model configuration, and puzzle quality rules
- [docs/DEPLOY.md](docs/DEPLOY.md): deploying a free preview on Vercel, Neon and GitHub Actions
- [scripts/puzzle-lab/README.md](scripts/puzzle-lab/README.md): testing prompts and models before changing production
