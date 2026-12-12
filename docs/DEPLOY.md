# Deploying a free preview (Vercel + Neon + GitHub Actions)

This puts JustThink on a free `*.vercel.app` address for testers. No domain needed.

| Piece | Service (free tier) | What it does |
|---|---|---|
| Website and API | Vercel Hobby | Serves the game; answers questions with DeepSeek Flash |
| Database | Neon Postgres (added from Vercel) | Stores daily puzzles and ratings |
| Daily puzzle job | GitHub Actions | Writes today's and tomorrow's puzzle twice a day |

The puzzle job runs on GitHub, not Vercel, because DeepSeek with thinking on takes
5 to 7 minutes per puzzle and a free Vercel function stops after 5 minutes.
API keys live only in Vercel and GitHub settings, never in the code or the browser.

## Models

| Job | Model | Where it's set |
|---|---|---|
| Answer yes/no/not relevant, grade guesses | `deepseek:deepseek-flash`, thinking off | Vercel env |
| Write the daily puzzle | `deepseek:deepseek-flash`, thinking on (switch to `anthropic:claude-opus-5-5` once there's a key) | GitHub variables |
| Judge the candidates | same as the writer | GitHub variables |

## 1. Vercel project and database

1. Vercel dashboard > Add New > Project > import `justinspark1108/JustThink`
   (skip if it's already imported). Framework: Next.js. Production branch: `master`.
2. Project > Storage > Create Database > Neon (free). Connect it to the project.
   This adds `DATABASE_URL` (and `DATABASE_URL_UNPOOLED`) to the project.
3. Project > Settings > Environment Variables, for Production and Preview:

   | Name | Value |
   |---|---|
   | `DEEPSEEK_API_KEY` | your DeepSeek key |
   | `PUZZLE_TOKEN_SECRET` | any long random string (e.g. from `openssl rand -hex 32`) |
   | `AI_CHECK_MODEL` | `deepseek:deepseek-flash` |
   | `AI_CHECK_OPTIONS` | `{"thinking":{"type":"disabled"}}` |
   | `DAILY_TIMEZONE` | `America/New_York` |
   | `DAILY_LAUNCH_DATE` | the first day testers play, e.g. `2026-12-14` (that day is puzzle #1) |

4. If Vercel shows a broken custom domain, remove it under Settings > Domains.
   The `*.vercel.app` address keeps working.

## 2. GitHub secrets for the daily job

Repository > Settings > Secrets and variables > Actions.

Secrets:

| Name | Value |
|---|---|
| `DATABASE_URL` | copy `DATABASE_URL_UNPOOLED` from Vercel (Storage > your database > .env.local tab) |
| `DEEPSEEK_API_KEY` | your DeepSeek key |
| `ANTHROPIC_API_KEY` | later, only when switching the writer to Opus |

Variables (Variables tab):

| Name | Value |
|---|---|
| `DAILY_LAUNCH_DATE` | the same date as in Vercel |

## 3. First run

1. Repository > Actions > Daily puzzle > Run workflow. It creates the tables and writes
   today's and tomorrow's puzzles (about 10 to 20 minutes with DeepSeek thinking on).
2. Open the Vercel URL. Today's puzzle should load. Until the job has run, the page says
   "Today's puzzle isn't ready yet."

After that it runs by itself at noon and 6 pm New York time. The second run is a retry and
does nothing if the puzzles already exist.

## Switching the writer to Opus

Add the `ANTHROPIC_API_KEY` secret, then set these repository variables:

| Name | Value |
|---|---|
| `AI_GENERATE_MODEL` | `anthropic:claude-opus-5-5` |
| `AI_JUDGE_MODEL` | `anthropic:claude-opus-5-5` |
| `AI_GENERATE_OPTIONS` | `{}` |
| `AI_JUDGE_OPTIONS` | `{}` |

No code change or redeploy needed.

## Safety switches

- `/api/generate` (free play) is off unless `ENABLE_FREE_PLAY=1`, so nobody can spend the writer's credits.
- The site never writes a puzzle during a visit unless `DAILY_GENERATE_ON_DEMAND=1`.
- Per-visitor rate limits on every API route (`src/lib/guard.ts`).
