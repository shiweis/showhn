import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";

/**
 * Kills the worker process when one task has run past its limit.
 *
 * Twice in a week the worker stopped inside a single task and stayed that way
 * for days: no log line, no reaction to a stop signal, while PM2 went on
 * listing it as online. Nothing that runs on the worker's own main thread can
 * be trusted to notice that, because the main thread is the thing that is
 * stuck. So the check runs on a second thread, which only reads a deadline
 * the main thread wrote down before it started the task.
 *
 * Killing the process is the whole remedy. PM2 starts a fresh worker, which
 * hands the stuck task back to the queue; a task that does this on every
 * attempt runs out of attempts and is marked failed like any other.
 */

export type TaskPhase = "page" | "judge";

export type TaskWatchdog = {
  /** From now on, task `taskId` may take `limitSeconds`. Replaces any earlier limit. */
  arm(taskId: number, phase: TaskPhase, limitSeconds: number): void;
  /** Nothing that could hang is running. */
  disarm(): void;
};

// Shared between the two threads: one 64-bit number per slot.
// Times are readings of process.hrtime.bigint(): nanoseconds on a clock that
// only moves forward and is the same in every thread, so a correction of the
// wall clock can never look like a task that overran.
const DEADLINE_NS = 0; // 0 while disarmed
const TASK_ID = 1;
const PHASE = 2;
const ARMED_AT_NS = 3;
const LIMIT_SECONDS = 4;
const SLOTS = 5;

const PHASES: TaskPhase[] = ["page", "judge"];

// Plain JavaScript on purpose: the second thread starts without the
// TypeScript loader, so it has nothing to load and nothing to wait for.
const WATCHER = `
  const { workerData } = require("node:worker_threads");
  const fs = require("node:fs");
  const slots = new BigInt64Array(workerData.shared);
  const read = (slot) => Number(Atomics.load(slots, slot));
  setInterval(() => {
    const deadline = Atomics.load(slots, ${DEADLINE_NS});
    const now = process.hrtime.bigint();
    if (deadline === 0n || now <= deadline) return;
    const doing = read(${PHASE}) === 0 ? "loading its page" : "being judged";
    const ran = Math.round(Number(now - Atomics.load(slots, ${ARMED_AT_NS})) / 1e9);
    const line = new Date().toISOString().slice(0, 19) + "Z watchdog | task " + read(${TASK_ID}) +
      " (" + doing + ") ran " + ran + " s, past its limit of " + read(${LIMIT_SECONDS}) +
      " s | killing the worker so that a fresh one starts\\n";
    // A file, not the worker's own output: that pipe may be what it is stuck on.
    try { fs.appendFileSync(workerData.logFile, line); } catch {}
    process.kill(process.pid, "SIGKILL");
  }, workerData.checkEveryMs);
`;

export function startTaskWatchdog({
  logFile,
  checkEveryMs = 5_000,
}: {
  /** Where the one line explaining a kill is appended. */
  logFile: string;
  checkEveryMs?: number;
}): TaskWatchdog {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const shared = new SharedArrayBuffer(SLOTS * BigInt64Array.BYTES_PER_ELEMENT);
  const slots = new BigInt64Array(shared);
  const write = (slot: number, value: number | bigint) => Atomics.store(slots, slot, BigInt(value));

  const watcher = new Worker(WATCHER, { eval: true, execArgv: [], workerData: { shared, logFile, checkEveryMs } });
  // The watcher must never be the reason the worker stays alive.
  watcher.unref();

  return {
    arm(taskId, phase, limitSeconds) {
      const now = process.hrtime.bigint();
      // The deadline goes in last, so the watcher never reads it next to another task's details.
      write(DEADLINE_NS, 0);
      write(TASK_ID, taskId);
      write(PHASE, PHASES.indexOf(phase));
      write(ARMED_AT_NS, now);
      write(LIMIT_SECONDS, Math.round(limitSeconds));
      write(DEADLINE_NS, now + BigInt(Math.round(limitSeconds * 1e9)));
    },
    disarm() {
      write(DEADLINE_NS, 0);
    },
  };
}
