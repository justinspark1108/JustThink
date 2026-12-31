# Just Think - Lateral Thinking Puzzles

An AI-powered lateral thinking puzzle game where players ask yes/no questions to solve mysteries.

## Features

- AI-generated puzzles across multiple difficulty levels (Easy, Medium, Hard)
- Various themes: Mystery, Logic, Survival, Horror, Crime
- Voice input support for asking questions
- Solution evaluation with accuracy scoring
- Dark/light theme support

## Tech Stack

- Next.js 16 with App Router
- TypeScript
- Tailwind CSS
- shadcn/ui components
- Prisma with Postgres
- Anthropic, DeepSeek or any OpenAI-compatible model

## Setup for Development

### Prerequisites

- Node.js 20+ or Bun
- An API key for at least one AI provider (DeepSeek is the default)
- Postgres (see "Local development" below)

### Installation

1. Clone the repository:
```bash
git clone <your-repo-url>
cd JustThink
```

2. Install dependencies:
```bash
bun install
```

3. Create your `.env` file and add your keys (see "AI Models" below):
```bash
cp .env.example .env
```

4. Create the database tables:
```bash
bunx prisma db push
```

5. Run the development server:
```bash
bun run dev
```

6. Open [http://localhost:3000](http://localhost:3000)

## Project Structure

```
src/
├── app/
│   ├── page.tsx          # Main game UI
│   ├── layout.tsx        # Root layout with theming
│   └── api/
│       ├── generate/     # Puzzle generation endpoint
│       ├── question/     # Yes/no question answering
│       └── solution/     # Solution evaluation
├── components/
│   └── ui/               # shadcn/ui components
└── lib/
    └── utils.ts          # Utility functions
```

## AI Models

To put the game online for testers, follow `docs/DEPLOY.md`.

Each job picks its own model from environment variables, so you can swap models without code changes. A value looks like `provider:model`.

| Variable | Job | Example |
|---|---|---|
| `AI_GENERATE_MODEL` | Writes puzzles (free play and the nightly candidates) | `anthropic:claude-opus-5-5` |
| `AI_JUDGE_MODEL` | Scores the nightly candidates and picks the best | `deepseek:deepseek-v4-pro` |
| `AI_CHECK_MODEL` | Answers players' yes/no questions and grades guesses | `deepseek:deepseek-flash` |

Recommended for answering players, measured in the prompt lab review: `AI_CHECK_MODEL=deepseek:deepseek-flash` with `AI_CHECK_OPTIONS={"thinking":{"type":"disabled"}}`. It agreed with a human host on 47 of 54 answers (Opus: 45), and with thinking left on it sometimes ran out of tokens before answering.

A job without its own variable uses `AI_MODEL`, and then `deepseek:deepseek-flash`.

Keys, set only as environment variables:

| Provider | Variables |
|---|---|
| `anthropic` | `ANTHROPIC_API_KEY` |
| `deepseek` | `DEEPSEEK_API_KEY`, optional `DEEPSEEK_BASE_URL` |
| `openai` | `OPENAI_API_KEY`, plus `OPENAI_BASE_URL` for any other OpenAI-compatible host |

Optional tuning per job: `AI_GENERATE_EFFORT` (and `_JUDGE_`, `_CHECK_`) sets Claude's effort (`low` to `max`; defaults are high, medium and low). `AI_CHECK_OPTIONS` takes JSON that is merged into OpenAI-compatible requests. If the host model thinks before answering (DeepSeek may), set `{"thinking":{"type":"disabled"}}` so players get fast answers; an empty reply is reported as an error rather than counted as "not relevant".

Set `PUZZLE_TOKEN_SECRET` to any long random string. It seals puzzle solutions so they never reach the browser. Without it, the app falls back to an API key, and changing that key ends puzzles in progress.

Before switching models in production, try them in the prompt lab (`scripts/puzzle-lab/README.md`), including the review page that compares host answers with yours.

## Puzzle Quality Rules

The puzzle generation follows these rules to ensure quality:

1. **No direct contradictions** - Scenario must be technically true
2. **No lying as objective fact** - Narrator cannot state falsehoods
3. **Logical reactions** - Reactions must fit the cause
4. **Fair play** - Solution must be discoverable through questions
5. **Original puzzles** - No famous puzzle variations
6. **Realistic behavior** - Actions must be things people actually do

## Deployment

### Vercel (Recommended)

1. Push to GitHub
2. Connect Vercel to your repo
3. Add a Postgres database: in the Vercel project, open **Storage → Create Database** and pick **Neon** (free tier is plenty). Connect it to the project; this sets `DATABASE_URL` for you.
4. Set environment variables (Project → Settings → Environment Variables):
   - An AI provider key, e.g. `DEEPSEEK_API_KEY`, plus the model variables from "AI Models" above
   - `CRON_SECRET`: any long random string (e.g. `openssl rand -hex 32`). Vercel sends it to the cron job so nobody else can trigger generation.
   - Optional: `PUZZLE_TOKEN_SECRET`, `DAILY_TIMEZONE` (default `America/New_York`), `DAILY_LAUNCH_DATE` (date of puzzle #1, default `2026-12-05`)
5. Create the tables once, from your machine, using the database URL from Vercel:
   ```bash
   DATABASE_URL="postgres://..." bunx prisma db push
   ```
6. Deploy. The cron in `vercel.json` runs daily at 17:00 UTC and makes sure today's and tomorrow's puzzles exist. To create today's puzzle right away, open `https://<your-domain>/api/daily` once (or call `/api/cron/daily` with `Authorization: Bearer $CRON_SECRET`).

## Daily Puzzle

- Everyone gets the same puzzle each day. The day flips at 6 AM in `DAILY_TIMEZONE`, so late-night players get the same puzzle as that evening.
- Each puzzle is picked by generating 3 candidates and having the AI judge them for consistency, fairness, "aha" and originality. The winner, its score and all candidates are stored in the `DailyPuzzle` table, so you can review them in any Postgres client (or `bunx prisma studio`).
- If the cron ever misses a day, the first visitor's request generates the puzzle on demand (this takes 30-60 seconds).
- Themes rotate: crime, dark horror, logic.
- Progress, results and streaks are saved in the browser (localStorage), so they are per device. Only puzzles solved on their own day count toward the streak.
- To replace a bad puzzle, delete its row in `DailyPuzzle` and open `/api/daily` again.

### Local development

The app now uses Postgres. Either point `DATABASE_URL` in `.env` at a Neon dev branch, or run Postgres locally:
```bash
docker run -d --name justthink-db -e POSTGRES_PASSWORD=pg -p 5432:5432 postgres:16
echo 'DATABASE_URL="postgresql://postgres:pg@localhost:5432/postgres"' > .env
bunx prisma db push
```
In development, `/api/cron/daily` works without `CRON_SECRET`.

### Self-hosted

1. Build: `bun run build`
2. Start: `bun run start`

## Notes for AI Agents

When working on this project:
- API keys live only in environment variables (`.env` locally) - never commit them
- Use `.env.example` as a template
- AI calls cost money and have rate limits - test sparingly
- Puzzle quality is critical - follow the 6 rules above
