import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const appDir = path.join(__dirname, "..");
const harness = path.join(__dirname, "helpers", "watchdog-harness.ts");

/** Runs the stand-in worker in the given mode and reports how it ended. */
function runWorker(mode: string, limitSeconds: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "showhn-watchdog-"));
  const logFile = path.join(dir, "worker-watchdog.log");
  const started = Date.now();
  // One process, as in production where the kill has to hit the worker itself.
  const result = spawnSync(process.execPath, ["--import", "tsx", harness, mode, String(limitSeconds), logFile], {
    cwd: appDir,
    encoding: "utf8",
    timeout: 30_000,
  });
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: result.status, signal: result.signal, stdout: result.stdout, seconds: (Date.now() - started) / 1000, log };
}

test("a worker whose main thread is stuck inside one call is killed once the task is past its limit", () => {
  const run = runWorker("block", 1);

  assert.equal(run.signal, "SIGKILL", `ended with status ${run.status} after ${run.seconds} s`);
  assert.ok(run.seconds < 15, `took ${run.seconds} s`);
  assert.match(run.log, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ watchdog \| task 42 \(loading its page\) ran \d+ s, past its limit of 1 s \| killing the worker so that a fresh one starts\n$/);
});

test("a worker that waits for something that never arrives is killed too", () => {
  const run = runWorker("wait", 1);

  assert.equal(run.signal, "SIGKILL", `ended with status ${run.status} after ${run.seconds} s`);
  assert.match(run.log, /task 43 \(being judged\) ran \d+ s, past its limit of 1 s/);
});

test("a task that finishes in time leaves the worker alone", () => {
  const run = runWorker("disarm", 1);

  assert.equal(run.status, 0);
  assert.match(run.stdout, /still here/);
  assert.equal(run.log, "");
});

test("each new task gets its own limit, so a busy worker is never killed", () => {
  const run = runWorker("progress", 1);

  assert.equal(run.status, 0);
  assert.match(run.stdout, /finished \d+ tasks/);
  assert.equal(run.log, "");
});

test("the watchdog does not keep a finished worker from exiting", () => {
  const run = runWorker("finish", 1);

  assert.equal(run.status, 0);
  assert.ok(run.seconds < 10, `took ${run.seconds} s`);
  assert.match(run.stdout, /done/);
});

test("the worker sets a limit before it loads a page and before it judges, and lifts it when the task is done", () => {
  const worker = fs.readFileSync(path.join(appDir, "scripts", "worker.ts"), "utf8");
  const body = (name: string) => new RegExp(`async function ${name}\\([\\s\\S]*?\\n}\\n`).exec(worker)?.[0] ?? "";

  assert.match(worker, /startTaskWatchdog\(/);
  // Both places that drive the browser, and the judge call.
  assert.match(body("processScreenshot"), /watchdog\.arm\(task\.id, "page", PAGE_LIMIT_SECONDS\)/);
  assert.match(body("processBatch"), /watchdog\.arm\(task\.id, "page", PAGE_LIMIT_SECONDS\)/);
  assert.match(body("processBatch"), /watchdog\.arm\([^)]*"judge", JUDGE_LIMIT_SECONDS\)/);
  // Whatever happens to a batch, the limit is lifted before the next one is taken.
  assert.match(body("workerLoop"), /finally \{[^}]*watchdog\.disarm\(\)/);
});
