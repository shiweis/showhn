# HN Showcase

**A visual front page for Show HN.** Every project launched on Hacker News gets a screenshot, a verdict from an AI judge and a one-line take, so you can find the few worth your time among the hundred posted each day.

**[hnshowcase.com](https://hnshowcase.com)** · [Daily digest](https://hnshowcase.com/digest) · [AI vs HN](https://hnshowcase.com/divergence) · [RSS](https://hnshowcase.com/feed.xml) · [About](https://hnshowcase.com/about)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="The HN Showcase homepage: this week's picks above a filterable grid of Show HN projects, each with a screenshot and an AI tier" src="docs/screenshot-light.png">
</picture>

## What it does

- **Shows every project as a picture.** A headless browser takes a screenshot of each launch page. GitHub repos get a card with stars, language and description instead.
- **Rates each project.** An AI judge reads the post, the page or README, and the screenshot, then gives a tier, up to three vibe tags (Wizardry, Eye Candy, Zero to One and others), a one-line highlight, strengths and weaknesses, and the products it is most like.
- **Picks the best of the day.** The [daily digest](https://hnshowcase.com/digest) collects each day's top projects, and the [RSS feed](https://hnshowcase.com/feed.xml) carries the newest gems and bangers.
- **Shows where the judge and the crowd disagree.** [AI vs HN](https://hnshowcase.com/divergence) lists projects the judge rated far above or below their HN points.
- **Searches everything.** Full-text search covers titles, AI summaries and the products each project is compared to, and every post page links to similar projects.
- **Filters by** time range, category, points, comments or tier, in light or dark mode.

### The tiers

| Tier | What it means | Share of posts |
|------|---------------|----------------|
| **Gem** | The best of Show HN: you'd send the link to a friend unprompted | about 1% |
| **Banger** | A clear "oh, that's cool" most developers would appreciate | about 17% |
| **Solid** | Competent, with at least one interesting angle | about 46% |
| **Mid** | Works, but doesn't stand out | about 37% |
| **Pass** | No substance: an empty landing page, a broken link, a tutorial clone | about 4% |

The judge is Claude Haiku 5.5, one post per call. Its system prompt holds the rubric and calibration examples drawn from real posts, and is cached between calls. The prompt lives in [`app/src/lib/ai/llm.ts`](app/src/lib/ai/llm.ts).

## How it works

```
Algolia HN API ──► ingest (every 30 min) ──► SQLite task queue ──► worker
                                                                     │
                       screenshot (Playwright) or GitHub metadata ◄──┤
                       page text / README                         ◄──┤
                       AI judge ──► tier, tags, highlight         ◄──┘
                                                                     │
                                    Next.js site ◄── SQLite + FTS5 ◄─┘
```

1. **Ingest** pulls new Show HN posts from the Algolia HN Search API every half hour and queues them.
2. The **worker** takes each post off the queue, captures the page (or fetches the GitHub repo), extracts its text, and asks the judge for a verdict.
3. The **site** is server-rendered Next.js reading straight from SQLite, with FTS5 for search. There is no external database or search service.

## Tech stack

- **Site:** Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui
- **Data:** SQLite with Drizzle ORM and FTS5 full-text search
- **AI:** Anthropic API by default; OpenAI and OpenRouter are also supported
- **Screenshots:** Playwright with headless Chromium
- **Source:** [Algolia HN Search API](https://hn.algolia.com/api)
- **Analytics:** self-hosted [Umami](https://umami.is), no cookies

## Quick start

You need Node.js 20+ and an API key for the judge: Anthropic for the default setup, or OpenAI or OpenRouter.

```bash
cd app
npm install
cp .env.example .env.local        # add your API key
npm run db:migrate                # create the database
npx tsx scripts/ingest.ts --backfill   # fetch the last 30 days of Show HN
npx tsx scripts/setup-fts.ts      # build the search index
npx playwright install chromium   # for screenshots
npm run worker &                  # screenshots and AI verdicts
npm run dev                       # http://localhost:3000
```

Run `npm run check` (lint, type checks and tests) before you send a change.

## Documentation

- **[Development](docs/development.md):** every script, every environment variable, quality checks and the project layout
- **[Deployment](docs/deployment.md):** how hnshowcase.com runs: PM2, cron, logs, the health check, the worker watchdog and backups

## History

HN Showcase began as a weekend project in [August 2011](https://news.ycombinator.com/item?id=2843490): a Python/Pyramid app on MongoDB that showed Show HN posts as thumbnails. It [got picked up](https://news.ycombinator.com/item?id=4053755) by the community, had a [v2 in 2012](https://news.ycombinator.com/item?id=4533254), and then went offline when its host shut down. The original code is in [`legacy/`](legacy/).

In 2026 it came back as a rebuild for an era when Show HN gets 50 to 100 posts a day: real screenshots, an AI judge and a daily digest. The full story is on the [About page](https://hnshowcase.com/about).

Not affiliated with Y Combinator or Hacker News.

## License

[MIT](LICENSE)
