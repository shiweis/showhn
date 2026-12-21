# Development

Reference for working on HN Showcase locally. For first-time setup see the [Quick start](../README.md#quick-start) in the README; for running it on a server see [deployment.md](deployment.md).

## Scripts

| Script | Description |
|--------|-------------|
| `scripts/ingest.ts` | Fetch Show HN posts from Algolia. Use `--backfill` for 30-day lookback. |
| `scripts/worker.ts` | Persistent task queue worker. Takes screenshots and runs the AI judge (`BATCH_SIZE` posts per call, default 1). GitHub URLs skip Playwright and fetch metadata via API instead. |
| `scripts/rescore.ts` | Batch rescore posts using the AI pipeline. Supports `--limit`, `--post`, `--concurrency`, `--dry-run`. |
| `scripts/requeue.ts` | Re-enqueue tasks for reprocessing (e.g. after prompt changes). |
| `scripts/backfill-content.ts` | Backfill page content and README text (HTTP fetch, no AI). |
| `scripts/backfill-content-playwright.ts` | Playwright-based backfill for JS-rendered sites. |
| `scripts/backfill-thumbnails.ts` | Generate thumbnail images from full screenshots. |
| `scripts/setup-fts.ts` | Rebuild the FTS5 search index. Run after ingestion. |
| `scripts/health-check.ts` | Report whether new posts are arriving and getting verdicts. Runs from cron; see [deployment.md](deployment.md). |
| `scripts/backup-db.ts` | Write a compressed snapshot of the database to `data/backups` and keep the newest seven. Runs from cron; see [deployment.md](deployment.md). |
| `scripts/baseline-migrations.ts` | Adopt migration tracking for a pre-migration database after making a backup. Requires `--yes`. |
| `scripts/analytics.sh` | Pull Umami analytics from CLI. Usage: `./scripts/analytics.sh [site] [period]`. Sites: `all`, `hn`, `shiwei`, `everglades`, `burin`. Periods: `today`, `24h`, `7d`, `30d`. |
| `scripts/analyze-stopwords.sh` | Corpus analysis for FTS stopwords. Finds terms appearing in 15+ of 16 categories. Run every few months to update the stopword list in `queries.ts` as the corpus grows. |

## Environment Variables

See [`app/.env.example`](../app/.env.example) for all available options:

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_PATH` | `./data/showhn.db` | Path to SQLite database |
| `ANALYSIS_PROVIDER` | `anthropic` | LLM provider (`openai`, `anthropic`, or `openrouter`) |
| `ANALYSIS_MODEL` | `claude-haiku-5-5` | Model name for analysis |
| `ANALYSIS_ANTHROPIC_EFFORT` | `medium` | Anthropic effort level (`low` to `max`); unset uses the model default |
| `BATCH_SIZE` | `1` | Posts judged per LLM call |
| `OPENAI_API_KEY` | — | OpenAI API key |
| `ANTHROPIC_API_KEY` | — | Anthropic API key |
| `OPENROUTER_API_KEY` | — | OpenRouter API key (when using `openrouter` provider) |
| `SCREENSHOT_CONCURRENCY` | `4` | Parallel browser instances |
| `SCREENSHOT_TIMEOUT` | `15000` | Screenshot timeout in ms |
| `GITHUB_TOKEN` | — | GitHub API token (optional, raises rate limit from 60 to 5000 req/hr) |
| `REMOVED_POST_IDS` | — | HN post ids removed at their author's request, comma-separated; ingest skips them. Set in `.env.local` only |
| `WORKER_PAGE_LIMIT` | `300` | Seconds a task may spend loading its page before the worker is killed and restarted |
| `WORKER_JUDGE_LIMIT` | `4500` | Seconds a task may spend being judged before the worker is killed and restarted |
| `HEALTH_PING_URL` | — | Where the health check reports: the ping address of a Healthchecks.io check or a compatible service. Set in `.env.local` only |
| `BACKUP_DIR` | `data/backups` | Where the nightly database snapshots go |

## Existing databases

Databases created before versioned migrations already have the current schema but no migration log. Back up the database, then run `npm run db:baseline -- --yes` once. Fresh databases should use `npm run db:migrate` normally.

## Quality checks

Run `npm run check` before deployment. It covers ESLint, application and worker script type checking, and the automated security/queue/AI tests. `npm audit` should also report zero known vulnerabilities.

HTML routes render dynamically because the strict Content Security Policy uses a fresh script nonce on every response. SQLite queries remain local and static assets keep their normal long-lived caching. The views over all time and the AI vs HN page count or sort every post, so their query results are reused for five minutes in the web process.

## Project structure

```
app/
  src/
    app/              # Next.js pages (homepage, search, digest, divergence, post detail)
    components/       # React components (header, post card, filter bar, etc.)
    lib/
      db/             # Database schema, queries, connection
      ai/             # LLM analysis pipeline (prompt, tiers, benchmark calibration)
      queue.ts        # SQLite-backed task queue
      sanitize.ts     # HTML sanitization
  scripts/            # Data pipeline scripts
  data/               # SQLite database (gitignored)
  public/screenshots/ # Project screenshots (gitignored)
legacy/               # Original 2012 Python project (preserved for history)
```
