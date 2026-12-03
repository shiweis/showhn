import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DeadlineError, withDeadline } from "../src/lib/deadline";

const never = () => new Promise<never>(() => {});
const later = <T>(ms: number, settle: () => T) => new Promise<T>((resolve, reject) => setTimeout(() => {
  try {
    resolve(settle());
  } catch (error) {
    reject(error);
  }
}, ms));

test("work that finishes in time passes its result through", async () => {
  assert.equal(await withDeadline(later(5, () => "picture"), 1000, "the screenshot"), "picture");
});

test("work that fails in time passes its own error through", async () => {
  await assert.rejects(
    withDeadline(later(5, () => { throw new Error("Target crashed"); }), 1000, "the screenshot"),
    (error: Error) => !(error instanceof DeadlineError) && error.message === "Target crashed",
  );
});

test("work that never answers is given up after the limit, with an error that says what and how long", async () => {
  const started = Date.now();

  await assert.rejects(
    withDeadline(never(), 60, "the screenshot"),
    (error: Error) => error instanceof DeadlineError && error.message === "the screenshot did not finish within 0.06 s",
  );
  assert.ok(Date.now() - started < 1000, "it did not wait longer than the limit");
});

test("a limit of whole seconds is named in whole seconds", async () => {
  await assert.rejects(withDeadline(never(), 1000, "closing the page"), /^DeadlineError: closing the page did not finish within 1 s$/);
});

test("an answer that arrives after the limit is ignored, whether it is a result or a failure", async () => {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", note);
  try {
    await assert.rejects(withDeadline(later(40, () => { throw new Error("too late to matter"); }), 10, "the screenshot"), DeadlineError);
    await assert.rejects(withDeadline(later(40, () => "a late picture"), 10, "the screenshot"), DeadlineError);
    await later(80, () => undefined);
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", note);
  }
});

test("the worker never waits for a screenshot without a limit", () => {
  const worker = fs.readFileSync(path.join(__dirname, "..", "scripts", "worker.ts"), "utf8");
  const calls = worker.match(/page\.screenshot\(/g) ?? [];
  const limited = worker.match(/withDeadline\(\s*page\.screenshot\(/g) ?? [];

  // A tab that crashes while its picture is being taken leaves that call without an answer for good.
  assert.ok(calls.length >= 2, "both places that take a screenshot are still there");
  assert.equal(limited.length, calls.length);
  assert.match(worker, /SCREENSHOT_LIMIT_MS,\s*"the screenshot"/);
});
