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

## 4. Player games and the admin page

Every game is saved to the database as it's played: each question with the AI's answer,
hints, guesses with their scores, and give-ups. Players can tap the small flag next to an
answer to report that it was wrong and say what it should have been.

1. Add `ADMIN_PASSWORD` (any password you like) to the Vercel environment variables and redeploy.
2. Run the Daily puzzle workflow once (or wait for the next scheduled run). It creates the new
   tables. Until then the game still works; games just aren't saved.
3. Open `/admin?signin` on your site and sign in. Anyone who isn't signed in gets the normal
   "page not found" at `/admin`, and nothing on the site links to it.

On `/admin` you can see per-puzzle stats (games, solve rate, questions to solve, stars),
read any game's transcript, confirm or dismiss reported answers, mark a puzzle Great / OK /
Bad with a note, and download everything as JSON.

### How the AI learns from it

- **Puzzle writer and judge.** Each nightly run shows the writer up to 3 earlier puzzles players
  loved and 3 they didn't, with why. The judge sees the same lessons. Your Great / Bad verdict
  always counts. Otherwise a puzzle counts once enough different players finish or rate it (see
  stages below): "avoid" for 3 stars or fewer, under 20% solved, or mostly solved in under 6
  questions; "more like this" for 4+ stars. Rating comments go along with it.
- **The judge.** Every candidate is judged, even when only one draft came back. The judge rejects
  drafts most players would solve in about 5 questions; if every draft is rejected, another round
  is written. The exact text appears at the bottom of `/admin` and on each puzzle's page.
- **Yes/no host.** Reported answers you confirm become corrections in the host's instructions
  right away. Reports you don't review count after `FLAG_AUTO_ACCEPT_DAYS` days (default 3;
  `off` to only use confirmed ones). Dismissed reports never count.

### Players and trolls

Each browser gets an anonymous player id (a random number kept in the browser, nothing
personal). It lets `/admin` count players and return visits, and it limits voting:

- A rating is only accepted from a finished game (solved or gave up) of that puzzle, and each
  player gets one rating per puzzle. Rating again replaces the earlier one.
- Each player's results count once per puzzle, however many times they replay.
- Stars use the typical (median) rating, so one 1-star or 5-star troll can't swing a puzzle.
- Written comments reach the AI only after you press "Use it" on `/admin`.

What it doesn't stop: someone who clears their browser data, uses private windows or several
browsers gets a new id each time, so a determined troll can still add votes. That's why the
public stage waits for 10 different players and only uses reports you confirm.

**Owner review.** `LEARN_REQUIRE_REVIEW` is on unless set to `off` (in Vercel and the GitHub
repository variables). While it's on, a lesson drafted from player results shows as "Needs you"
on `/admin`; open the puzzle and press Approve or Reject. Only approved lessons, your own Great /
Bad verdicts, comments you pressed "Use it" on, and reports you confirmed reach the AI. Set it to
`off` once you trust the drafts; then the stage rules below decide on their own.

**Stages.** Set `LEARN_STAGE` in both Vercel and the GitHub repository variables:

| | `friends` (default) | `public` |
|---|---|---|
| Players to finish a puzzle before its solve rate counts | 1 | 10 |
| Players to rate it before the rating counts | 1 | 10 |
| Ratings without a finished game (from before this change) | counted | ignored |
| Unreviewed "wrong answer" reports | count after 3 days | never |

Switch to `public` before posting anywhere strangers will see it. `LEARN_MIN_PLAYS`,
`LEARN_MIN_RATINGS` and `FLAG_AUTO_ACCEPT_DAYS` override single numbers.

Optional switches: `GAME_LOG=off` stops saving games, `HOST_LESSONS=off` stops the host
corrections, `LEARN_LOOKBACK_DAYS` (default 90) limits how far back lessons come from.

### Where players come from

Add `?from=name` to any link you post, with a different name each time, for example
`https://<your site>/?from=reddit-puzzles`. The first tag a browser arrives with is saved with
its anonymous player id and never changes. Without a tag, the referring site is used, else
`direct`. `/admin` shows visitors, players, finish rate, solve rate and return rate per source.
Someone who opens the site in Reddit's in-app browser and later in Safari or Chrome counts as two
players, so real return rates are a little higher than shown.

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
- Daily caps on AI calls from players, counted in the database and reset when the puzzle switches
  (`src/lib/ai-budget.ts`): `AI_DAILY_LIMIT` for everyone (default 20000, about 800 full games) and
  `AI_DAILY_LIMIT_PER_ADDRESS` for one internet address (default 600). Set them in Vercel and redeploy.
  `AI_DAILY_LIMIT=0` pauses AI answers. At the cap, players are told to come back after the next
  puzzle; their game is saved and giving up still works.
