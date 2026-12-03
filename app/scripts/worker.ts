/**
 * Continuous task queue worker — processes screenshot and AI analysis tasks.
 * Run: npx tsx scripts/worker.ts
 *
 * Polls the task_queue table and processes pending tasks.
 * AI analysis is batched (up to BATCH_SIZE posts per API call).
 * Handles graceful shutdown on SIGTERM/SIGINT.
 * Designed to run as a long-lived PM2 process.
 */

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eq } from "drizzle-orm";
import { chromium, type Browser } from "playwright";
import * as schema from "../src/lib/db/schema";
import { analyzeBatch, analyzePost, buildBatches, tierToPickScore, type BatchPost, type AnalysisResult } from "../src/lib/ai/llm";
import { fetchPageContent, parseGitHubRepo, fetchGitHubReadme, fetchGitHubMeta } from "../src/lib/fetchers";
import { installPublicNetworkGuard } from "../src/lib/browser-security";
import { startTaskWatchdog } from "../src/lib/task-watchdog";
import { withDeadline } from "../src/lib/deadline";
import { syncPostToFts } from "../src/lib/db/fts";
import { errorMessage, errorStatus, isResponseFormatFailure } from "../src/lib/ai/failures";
import { loadScreenshot } from "./lib/screenshot-files";
import {
  dequeueBatch,
  completeTask,
  failTask,
  isLastAttempt,
  releaseTask,
  reclaimStaleTasks,
  getQueueStats,
} from "../src/lib/queue";
import path from "path";
import fs from "fs";
import sharp from "sharp";
import dotenv from "dotenv";

// Load env
dotenv.config({ path: path.join(process.cwd(), ".env.local"), override: false });

const DB_PATH =
  process.env.DATABASE_PATH || path.join(process.cwd(), "data", "showhn.db");
const sqlite = new Database(DB_PATH);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
const db = drizzle(sqlite, { schema });

// Fail clearly when deployment skipped schema setup. Runtime ALTER statements
// hide migration drift and can leave partially upgraded databases.
for (const [table, requiredColumns] of Object.entries({
  posts: ["page_content", "readme_content", "github_stars", "github_updated_at"],
  ai_analysis: ["pick_reason", "pick_score", "tier", "vibe_tags", "strengths", "weaknesses", "similar_to"],
  task_queue: ["status", "attempts", "max_attempts", "started_at", "completed_at"],
})) {
  const existing = new Set(
    (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name),
  );
  const missing = requiredColumns.filter((column) => !existing.has(column));
  if (missing.length > 0) {
    throw new Error(`Database schema is missing ${table}.${missing.join(`, ${table}.`)}; run npm run db:migrate for a migrated database or drizzle-kit push for a legacy deployment`);
  }
}

// Screenshot config
const SCREENSHOT_DIR = path.join(process.cwd(), "public", "screenshots");
const SCREENSHOT_TIMEOUT = parseInt(
  process.env.SCREENSHOT_TIMEOUT || "15000",
  10
);
// A tab that crashes while its picture is being taken can leave that call
// without an answer for good: no error, and not Playwright's own 30-second
// timeout either. It happens when the dead tab's core dump takes seconds to
// be piped away, which the kernel does wherever core dumps are enabled, and
// PM2's systemd unit enables them. So the call gets a limit of its own.
const SCREENSHOT_LIMIT_MS = 45_000;
const VIEWPORT = { width: 1280, height: 800 };
const THUMB_WIDTH = 640;

// Worker config
const POLL_INTERVAL = parseInt(process.env.WORKER_POLL_INTERVAL || "2000", 10);
const BATCH_SIZE = parseInt(process.env.BATCH_SIZE || "5", 10);
const STALE_TIMEOUT = parseInt(
  process.env.WORKER_STALE_TIMEOUT || "300",
  10
);
const STATS_INTERVAL = 60_000; // Log stats every 60s

// How long one task may spend on each part before the watchdog kills the
// worker so that PM2 starts a fresh one (see src/lib/task-watchdog.ts).
// Loading a page is held to about a minute and a half by its own timeouts; the
// longest on record took 102 seconds. The judge call is held by the SDK to
// three tries of ten minutes, and a failed batch is tried once more post by
// post, so its limit is only there to end a hang nothing else would.
const PAGE_LIMIT_SECONDS = parseInt(process.env.WORKER_PAGE_LIMIT || "300", 10);
const JUDGE_LIMIT_SECONDS = parseInt(process.env.WORKER_JUDGE_LIMIT || "4500", 10);
const watchdog = startTaskWatchdog({
  logFile: path.join(process.cwd(), "..", "logs", "worker-watchdog.log"),
});

let running = true;
let browser: Browser | null = null;
let providerFailureStreak = 0;

// Tasks this process has claimed and not yet settled. They are handed back on
// shutdown, so a restart does not strand them until the stale timeout.
const inFlight = new Set<number>();

/**
 * A failed judge call counts against a task only when it is the first failure
 * since the provider last answered. Further failures in the same run say more
 * about the provider than about the task (an outage, a rejected key, used-up
 * credits), so the task returns to the queue with its attempt refunded while
 * the worker keeps probing with backoff. Without this, an outage used up all
 * three attempts of every queued post within seconds.
 */
function settleAfterJudgeFailure(taskId: number, message: string): void {
  if (providerFailureStreak === 0) failTask(db, taskId, message);
  else releaseTask(db, taskId, message);
}

async function backoffAfterProviderFailure(error: unknown): Promise<void> {
  providerFailureStreak++;
  const status = errorStatus(error);
  const baseMs = status === 401 || status === 403 ? 60_000 : 2_000;
  const delayMs = Math.min(60_000, baseMs * 2 ** Math.min(providerFailureStreak - 1, 5));
  console.error(`[worker] Provider unavailable; pausing ${delayMs}ms before retrying queued work`);
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

// ─── Screenshot Helpers ──────────────────────────────────────────────────────

async function generateThumbnail(screenshotPath: string): Promise<void> {
  const thumbPath = screenshotPath.replace(/\.webp$/, "_thumb.webp");
  try {
    await sharp(screenshotPath)
      .resize(THUMB_WIDTH)
      .webp({ quality: 80 })
      .toFile(thumbPath);
  } catch (err) {
    console.error(`  [thumbnail] Failed for ${path.basename(screenshotPath)}:`, (err as Error).message);
  }
}

async function ensureBrowser(): Promise<Browser> {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch();
    console.log("[worker] Browser launched");
  }
  return browser;
}

async function takeScreenshot(
  postId: number,
  url: string
): Promise<boolean> {
  const screenshotPath = path.join(SCREENSHOT_DIR, `${postId}.webp`);

  const b = await ensureBrowser();
  const context = await b.newContext({
    viewport: VIEWPORT,
    serviceWorkers: "block",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  });
  await installPublicNetworkGuard(context);

  try {
    const page = await context.newPage();
    await page.goto(url, {
      waitUntil: "load",
      timeout: SCREENSHOT_TIMEOUT,
    });
    try {
      await page.waitForLoadState("networkidle", { timeout: 5000 });
    } catch {
      // networkidle timed out — that's fine
    }
    await page.waitForTimeout(1500);

    const tmpPng = screenshotPath + ".tmp.png";
    await withDeadline(
      page.screenshot({
        path: tmpPng,
        type: "png",
        clip: { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height },
      }),
      SCREENSHOT_LIMIT_MS,
      "the screenshot",
    );
    try {
      await sharp(tmpPng).webp({ quality: 85 }).toFile(screenshotPath);
    } finally {
      if (fs.existsSync(tmpPng)) fs.unlinkSync(tmpPng);
    }

    await generateThumbnail(screenshotPath);
    return true;
  } catch (err) {
    console.error(
      `  [screenshot] Failed for post ${postId} (${url}):`,
      (err as Error).message
    );
    return false;
  } finally {
    await context.close();
  }
}

// ─── Screenshot-only Task ────────────────────────────────────────────────────

async function processScreenshot(task: schema.TaskQueue): Promise<void> {
  watchdog.arm(task.id, "page", PAGE_LIMIT_SECONDS);
  const post = db
    .select({ id: schema.posts.id, url: schema.posts.url, status: schema.posts.status })
    .from(schema.posts)
    .where(eq(schema.posts.id, task.postId))
    .get();

  if (!post || !post.url || post.status !== "active") {
    completeTask(db, task.id);
    console.log(`  [screenshot] Skipped post ${task.postId} (no url or inactive)`);
    return;
  }

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  let success = await takeScreenshot(post.id, post.url);
  if (!success) {
    console.log(`  [screenshot] Retrying post ${post.id}...`);
    await new Promise((r) => setTimeout(r, 2000));
    success = await takeScreenshot(post.id, post.url);
  }

  if (success) {
    db.update(schema.posts)
      .set({ hasScreenshot: 1 })
      .where(eq(schema.posts.id, post.id))
      .run();
    completeTask(db, task.id);
    console.log(`  [screenshot] ✓ Post ${post.id}`);
  } else {
    if ((task.attempts ?? 0) >= (task.maxAttempts ?? 3)) {
      db.update(schema.posts)
        .set({ status: "dead" })
        .where(eq(schema.posts.id, post.id))
        .run();
    }
    failTask(db, task.id, "Screenshot capture failed");
    console.log(`  [screenshot] ✗ Post ${post.id}`);
  }
}

// ─── Content Fetching (per-post, pre-AI) ─────────────────────────────────────

type FetchedPost = BatchPost & {
  /** Whether we successfully got/had a screenshot */
  hasScreenshot: boolean;
};

/**
 * Fetch content for a "process" task (URL post).
 * Handles GitHub fast path vs Playwright path.
 * Returns a BatchPost ready for analyzeBatch().
 */
async function fetchProcessContent(
  task: schema.TaskQueue,
  post: { id: number; title: string; url: string; storyText: string | null; status: string }
): Promise<FetchedPost> {
  const ghRepo = parseGitHubRepo(post.url);

  if (ghRepo) {
    // ── GitHub fast path — skip Playwright ──
    const [pageText, readmeContent, ghMeta] = await Promise.all([
      fetchPageContent(post.url),
      fetchGitHubReadme(ghRepo.owner, ghRepo.repo),
      fetchGitHubMeta(ghRepo.owner, ghRepo.repo),
    ]);

    const now = Math.floor(Date.now() / 1000);
    db.update(schema.posts)
      .set({
        pageContent: pageText || null,
        readmeContent: readmeContent || null,
        ...(ghMeta ? {
          githubStars: ghMeta.stars,
          githubLanguage: ghMeta.language,
          githubDescription: ghMeta.description,
          githubUpdatedAt: now,
        } : {}),
      })
      .where(eq(schema.posts.id, post.id))
      .run();

    if (ghMeta) {
      console.log(`  [fetch] (GitHub) ${ghRepo.owner}/${ghRepo.repo}: ${ghMeta.stars} stars`);
    }

    return {
      id: post.id,
      title: post.title,
      url: post.url,
      pageContent: pageText || readmeContent || post.title,
      storyText: post.storyText,
      readmeContent: readmeContent || undefined,
      screenshotBase64: undefined, // no screenshot for GitHub repos
      hasScreenshot: false,
    };
  }

  // ── Playwright path — screenshot + rendered text ──
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  let pageText = "";
  let screenshotSuccess = false;
  const screenshotPath = path.join(SCREENSHOT_DIR, `${post.id}.webp`);
  const hasExistingScreenshot = post.status === "active" && fs.existsSync(screenshotPath);

  const b = await ensureBrowser();
  const context = await b.newContext({
    viewport: VIEWPORT,
    serviceWorkers: "block",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  });
  await installPublicNetworkGuard(context);

  try {
    const page = await context.newPage();
    await page.goto(post.url, { waitUntil: "load", timeout: SCREENSHOT_TIMEOUT });
    try {
      await page.waitForLoadState("networkidle", { timeout: 5000 });
    } catch { /* ok */ }
    await page.waitForTimeout(1500);

    if (!hasExistingScreenshot) {
      try {
        const tmpPng = screenshotPath + ".tmp.png";
        await withDeadline(
          page.screenshot({
            path: tmpPng,
            type: "png",
            clip: { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height },
          }),
          SCREENSHOT_LIMIT_MS,
          "the screenshot",
        );
        await sharp(tmpPng).webp({ quality: 85 }).toFile(screenshotPath);
        fs.unlinkSync(tmpPng);
        await generateThumbnail(screenshotPath);
        screenshotSuccess = true;
      } catch (err) {
        console.error(`  [fetch] Screenshot failed for post ${post.id}:`, (err as Error).message);
      }
    } else {
      screenshotSuccess = true;
    }

    try {
      pageText = await page.innerText("body");
      pageText = pageText.replace(/\s+/g, " ").trim().slice(0, 5000);
    } catch {
      pageText = "";
    }
  } catch (err) {
    console.error(`  [fetch] Page load failed for post ${post.id} (${post.url}):`, (err as Error).message);
    if (hasExistingScreenshot) {
      screenshotSuccess = true;
      pageText = await fetchPageContent(post.url);
    }
  } finally {
    await context.close();
  }

  // Nothing could be fetched at all. Judged on its title alone a post rates lower
  // than it deserves and was never looked at again. Most such failures are sites
  // that are down, and some come back (3 of 10 loaded on a second try in a spot
  // check), so retry instead. Only the last attempt goes ahead with what there is.
  if (!pageText && !screenshotSuccess && !isLastAttempt(task)) {
    throw new Error(`Could not load ${post.url}; will retry`);
  }

  // Update screenshot status + store page content
  if (screenshotSuccess) {
    db.update(schema.posts)
      .set({ hasScreenshot: 1, pageContent: pageText || null })
      .where(eq(schema.posts.id, post.id))
      .run();
  } else if (pageText) {
    db.update(schema.posts)
      .set({ pageContent: pageText })
      .where(eq(schema.posts.id, post.id))
      .run();
  }

  // Fetch GitHub README if applicable (non-GitHub URL but might link to GitHub)
  let readmeContent: string | undefined;
  const ghRepoInfo = parseGitHubRepo(post.url);
  if (ghRepoInfo) {
    const readme = await fetchGitHubReadme(ghRepoInfo.owner, ghRepoInfo.repo);
    if (readme) {
      readmeContent = readme;
      db.update(schema.posts)
        .set({ readmeContent })
        .where(eq(schema.posts.id, post.id))
        .run();
    }
  }

  if (!pageText && !post.storyText && !readmeContent) {
    pageText = post.title;
  }

  const screenshotBase64 = screenshotSuccess ? loadScreenshot(post.id) : undefined;

  return {
    id: post.id,
    title: post.title,
    url: post.url,
    pageContent: pageText,
    storyText: post.storyText,
    readmeContent,
    screenshotBase64,
    hasScreenshot: screenshotSuccess,
  };
}

/**
 * Fetch content for an "analyze" task (text-only or re-analysis).
 */
async function fetchAnalyzeContent(
  post: { id: number; title: string; url: string | null; storyText: string | null }
): Promise<FetchedPost> {
  let pageContent = "";
  if (post.url) {
    pageContent = await fetchPageContent(post.url);
  }
  if (!pageContent && !post.storyText) {
    pageContent = post.title;
  }

  let readmeContent: string | undefined;
  if (post.url) {
    const ghRepo = parseGitHubRepo(post.url);
    if (ghRepo) {
      readmeContent = await fetchGitHubReadme(ghRepo.owner, ghRepo.repo) || undefined;
    }
  }

  const screenshotBase64 = loadScreenshot(post.id);

  return {
    id: post.id,
    title: post.title,
    url: post.url,
    pageContent,
    storyText: post.storyText,
    readmeContent,
    screenshotBase64,
    hasScreenshot: !!screenshotBase64,
  };
}

// ─── DB Upsert Helper ────────────────────────────────────────────────────────

function upsertAnalysis(postId: number, result: AnalysisResult, model: string): void {
  const pickScore = tierToPickScore(result.tier);
  const now = Math.floor(Date.now() / 1000);

  db.insert(schema.aiAnalysis)
    .values({
      postId,
      summary: result.summary,
      category: result.category,
      targetAudience: result.target_audience,
      pickReason: result.highlight,
      pickScore,
      tier: result.tier,
      vibeTags: JSON.stringify(result.vibe_tags),
      strengths: JSON.stringify(result.strengths),
      weaknesses: JSON.stringify(result.weaknesses),
      similarTo: JSON.stringify(result.similar_to),
      analyzedAt: now,
      model,
    })
    .onConflictDoUpdate({
      target: schema.aiAnalysis.postId,
      set: {
        summary: result.summary,
        category: result.category,
        targetAudience: result.target_audience,
        pickReason: result.highlight,
        pickScore,
        tier: result.tier,
        vibeTags: JSON.stringify(result.vibe_tags),
        strengths: JSON.stringify(result.strengths),
        weaknesses: JSON.stringify(result.weaknesses),
        similarTo: JSON.stringify(result.similar_to),
        analyzedAt: now,
        model,
      },
    })
    .run();
  syncPostToFts(sqlite, postId);
}

// ─── Main Worker Loop ────────────────────────────────────────────────────────

async function workerLoop(): Promise<void> {
  console.log("[worker] Starting task queue worker (batch mode)...");
  console.log(`[worker] Poll interval: ${POLL_INTERVAL}ms, Batch size: ${BATCH_SIZE}, Stale timeout: ${STALE_TIMEOUT}s`);

  // Reclaim any stale tasks from a previous crash
  const reclaimed = reclaimStaleTasks(db, STALE_TIMEOUT);
  if (reclaimed > 0) {
    console.log(`[worker] Reclaimed ${reclaimed} stale tasks`);
  }

  let lastStatsLog = Date.now();

  while (running) {
    let tasks: schema.TaskQueue[];
    try {
      // Periodically log stats and reclaim stale tasks
      if (Date.now() - lastStatsLog > STATS_INTERVAL) {
        const stale = reclaimStaleTasks(db, STALE_TIMEOUT);
        if (stale > 0) console.log(`[worker] Reclaimed ${stale} stale tasks`);

        const stats = getQueueStats(db);
        const parts = Object.entries(stats).map(([k, v]) => `${k}=${v}`);
        if (parts.length > 0) {
          console.log(`[worker] Queue stats: ${parts.join(", ")}`);
        }
        lastStatsLog = Date.now();
      }

      // Dequeue a batch of tasks
      tasks = dequeueBatch(db, BATCH_SIZE);
    } catch (err) {
      // Another process held the database past the busy timeout. Nothing was
      // claimed, so wait and try again instead of dying.
      console.error(`[worker] Queue unavailable (${errorMessage(err)}); retrying in ${POLL_INTERVAL}ms`);
      await new Promise((r) => setTimeout(r, POLL_INTERVAL));
      continue;
    }

    if (tasks.length === 0) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL));
      continue;
    }

    console.log(`[worker] Dequeued ${tasks.length} task(s): ${tasks.map(t => `#${t.id}(${t.type}:${t.postId})`).join(", ")}`);
    for (const task of tasks) inFlight.add(task.id);

    try {
      // Separate screenshot-only tasks from AI tasks
      const screenshotTasks = tasks.filter(t => t.type === "screenshot");
      const aiTasks = tasks.filter(t => t.type === "process" || t.type === "analyze");
      const unknownTasks = tasks.filter(t => t.type !== "screenshot" && t.type !== "process" && t.type !== "analyze");

      // Handle unknown task types
      for (const task of unknownTasks) {
        console.warn(`[worker] Unknown task type: ${task.type}`);
        failTask(db, task.id, `Unknown task type: ${task.type}`);
      }

      // Process screenshot-only tasks individually (no AI)
      for (const task of screenshotTasks) {
        console.log(`[worker] Processing screenshot task #${task.id} for post ${task.postId}`);
        await processScreenshot(task);
      }

      // Process AI tasks as a batch
      if (aiTasks.length > 0) {
        await processBatch(aiTasks);
      }
    } finally {
      for (const task of tasks) inFlight.delete(task.id);
      watchdog.disarm();
    }
  }
}

/**
 * Process a batch of AI tasks (process/analyze).
 * Phase 1: Content fetch per-post (sequential for Playwright, parallel for GitHub).
 * Phase 2: Single batch AI call.
 * Phase 3: Write results to DB.
 * Falls back to individual calls if batch fails.
 */
async function processBatch(tasks: schema.TaskQueue[]): Promise<void> {
  const batchStart = Date.now();

  // Phase 1: Fetch content for each post
  const fetchStart = Date.now();
  const batchPosts: FetchedPost[] = [];
  const taskMap = new Map<number, schema.TaskQueue>(); // postId → task

  for (const task of tasks) {
    try {
      watchdog.arm(task.id, "page", PAGE_LIMIT_SECONDS);
      if (task.type === "process") {
        const post = db
          .select({
            id: schema.posts.id,
            title: schema.posts.title,
            url: schema.posts.url,
            storyText: schema.posts.storyText,
            status: schema.posts.status,
          })
          .from(schema.posts)
          .where(eq(schema.posts.id, task.postId))
          .get();

        if (!post || !post.url || post.status !== "active") {
          completeTask(db, task.id);
          console.log(`  [batch] Skipped post ${task.postId} (no url or inactive)`);
          continue;
        }

        const t0 = Date.now();
        const fetched = await fetchProcessContent(task, post as { id: number; title: string; url: string; storyText: string | null; status: string });
        const fetchMs = Date.now() - t0;
        batchPosts.push(fetched);
        taskMap.set(fetched.id, task);

        const contentLen = fetched.pageContent.length;
        const readmeLen = fetched.readmeContent?.length ?? 0;
        console.log(`  [batch] Fetched post ${post.id}: ${contentLen} page chars, ${readmeLen} readme chars, screenshot=${fetched.hasScreenshot} (${fetchMs}ms)`);
      } else if (task.type === "analyze") {
        const post = db
          .select({
            id: schema.posts.id,
            title: schema.posts.title,
            url: schema.posts.url,
            storyText: schema.posts.storyText,
          })
          .from(schema.posts)
          .where(eq(schema.posts.id, task.postId))
          .get();

        if (!post) {
          completeTask(db, task.id);
          console.log(`  [batch] Skipped post ${task.postId} (not found)`);
          continue;
        }

        const t0 = Date.now();
        const fetched = await fetchAnalyzeContent(post);
        const fetchMs = Date.now() - t0;
        batchPosts.push(fetched);
        taskMap.set(fetched.id, task);

        const contentLen = fetched.pageContent.length;
        const readmeLen = fetched.readmeContent?.length ?? 0;
        console.log(`  [batch] Fetched post ${post.id} (analyze): ${contentLen} page chars, ${readmeLen} readme chars, screenshot=${fetched.hasScreenshot} (${fetchMs}ms)`);
      }
    } catch (err) {
      failTask(db, task.id, (err as Error).message);
      console.error(`  [batch] Content fetch failed for post ${task.postId}: ${(err as Error).message}`);
    }
  }

  if (batchPosts.length === 0) return;

  const fetchElapsed = Date.now() - fetchStart;
  console.log(`  [batch] Content fetch phase: ${batchPosts.length} post(s) in ${fetchElapsed}ms`);

  // Phase 2: Batch AI analysis with dynamic sizing
  watchdog.arm(tasks[0].id, "judge", JUDGE_LIMIT_SECONDS);
  const subBatches = buildBatches(batchPosts);
  console.log(`  [batch] Sending ${batchPosts.length} post(s) to AI in ${subBatches.length} sub-batch(es): [${subBatches.map(b => b.length).join(",")}]`);

  subBatchLoop: for (let si = 0; si < subBatches.length; si++) {
    const subBatch = subBatches[si];
    const subLabel = subBatches.length > 1 ? ` (sub ${si + 1}/${subBatches.length})` : "";

    try {
      const { results, model, usage } = await analyzeBatch(subBatch);
      providerFailureStreak = 0;

      // Phase 3: Write results
      for (const [postId, result] of results) {
        const task = taskMap.get(postId)!;
        upsertAnalysis(postId, result, model);
        completeTask(db, task.id);

        const post = subBatch.find(p => p.id === postId)!;
        console.log(`  [batch] ✓ Post ${postId}: [${result.tier}] ${post.title.slice(0, 50)}`);
      }

      // Check for posts missing from response
      const missing = subBatch.filter(p => !results.has(p.id));
      for (const post of missing) {
        const task = taskMap.get(post.id)!;
        failTask(db, task.id, "Missing from batch response");
        console.error(`  [batch] ✗ Post ${post.id}${subLabel}: missing from batch response`);
      }

      console.log(`  [batch]${subLabel} ${results.size}/${subBatch.length} posts, ${usage.durationMs}ms API`);
    } catch (err) {
      console.error(`  [batch] Sub-batch${subLabel} failed: ${(err as Error).message}`);

      // Individual retries help malformed batch output, but amplify provider
      // outages/rate limits into N extra requests. Requeue those as a unit.
      if (!isResponseFormatFailure(err)) {
        const message = errorMessage(err);
        for (const post of subBatch) {
          settleAfterJudgeFailure(taskMap.get(post.id)!.id, message);
        }
        // Posts in later sub-batches were never sent, so they cost no attempt.
        for (let remainingIndex = si + 1; remainingIndex < subBatches.length; remainingIndex++) {
          for (const post of subBatches[remainingIndex]) {
            releaseTask(db, taskMap.get(post.id)!.id, message);
          }
        }
        await backoffAfterProviderFailure(err);
        break subBatchLoop;
      }

      console.log(`  [batch] Malformed batch output; falling back to individual analysis...`);

      // Fallback: process each post individually
      for (let postIndex = 0; postIndex < subBatch.length; postIndex++) {
        const post = subBatch[postIndex];
        const task = taskMap.get(post.id)!;
        try {
          const { result, model } = await analyzePost(
            post.title,
            post.url,
            post.pageContent,
            post.storyText,
            post.readmeContent,
            post.screenshotBase64
          );
          upsertAnalysis(post.id, result, model);
          completeTask(db, task.id);
          providerFailureStreak = 0;
          console.log(`  [batch] ✓ Post ${post.id} (fallback): [${result.tier}] ${post.title.slice(0, 50)}`);
        } catch (innerErr) {
          const message = errorMessage(innerErr);
          console.error(`  [batch] ✗ Post ${post.id} (fallback): ${message}`);

          if (isResponseFormatFailure(innerErr)) {
            failTask(db, task.id, message);
          } else {
            settleAfterJudgeFailure(task.id, message);
            // Do not repeat a provider-wide failure for the rest of this batch.
            // Those posts were never sent, so they cost no attempt.
            for (const skipped of subBatch.slice(postIndex + 1)) {
              releaseTask(db, taskMap.get(skipped.id)!.id, message);
            }
            for (let remainingIndex = si + 1; remainingIndex < subBatches.length; remainingIndex++) {
              for (const skipped of subBatches[remainingIndex]) {
                releaseTask(db, taskMap.get(skipped.id)!.id, message);
              }
            }
            await backoffAfterProviderFailure(innerErr);
            break subBatchLoop;
          }
        }
      }
    }
  }

  const totalMs = Date.now() - batchStart;
  console.log(`  [batch] Complete: ${batchPosts.length} posts, ${totalMs}ms total`);
}

// ─── Graceful Shutdown ───────────────────────────────────────────────────────

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[worker] Received ${signal}, shutting down gracefully...`);
  running = false;

  // Hand unfinished tasks back before anything slow: PM2 kills the process
  // about 1.6 seconds after the signal, and a judged post takes longer.
  if (inFlight.size > 0) {
    try {
      for (const taskId of inFlight) {
        releaseTask(db, taskId, `worker shut down (${signal}) before this task finished`);
      }
      console.log(`[worker] Returned ${inFlight.size} unfinished task(s) to the queue`);
    } catch (err) {
      console.error(`[worker] Could not return unfinished tasks: ${errorMessage(err)}`);
    }
  }

  if (browser) {
    try {
      await browser.close();
      console.log("[worker] Browser closed");
    } catch {
      // ignore
    }
  }

  sqlite.close();
  console.log("[worker] Database closed. Goodbye.");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// ─── Start ───────────────────────────────────────────────────────────────────

workerLoop().catch((err) => {
  console.error("[worker] Fatal error:", err);
  process.exit(1);
});
