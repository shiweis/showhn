/**
 * A stand-in for the worker, run as its own process by tests/task-watchdog.test.ts.
 * It starts the watchdog and then behaves in the way named by its first argument.
 * Usage: watchdog-harness.ts <mode> <limit in seconds> <log file>
 */
import { startTaskWatchdog } from "../../src/lib/task-watchdog";

const [mode, limit, logFile] = [process.argv[2], Number(process.argv[3]), process.argv[4]];
const watchdog = startTaskWatchdog({ logFile, checkEveryMs: 100 });

switch (mode) {
  case "block":
    // The main thread stops dead inside one call: no timer or signal handler of its own can run.
    watchdog.arm(42, "page", limit);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    break;
  case "wait":
    // The main thread is free, but the thing it waits for never arrives.
    watchdog.arm(43, "judge", limit);
    setInterval(() => {}, 1000);
    break;
  case "disarm":
    watchdog.arm(44, "page", limit);
    watchdog.disarm();
    setTimeout(() => {
      console.log("still here");
      process.exit(0);
    }, limit * 1000 + 1500);
    break;
  case "progress": {
    // Task after task, each within its limit.
    let task = 100;
    const next = setInterval(() => watchdog.arm((task += 1), "page", limit), (limit * 1000) / 2);
    setTimeout(() => {
      clearInterval(next);
      watchdog.disarm();
      console.log(`finished ${task - 100} tasks`);
      process.exit(0);
    }, limit * 1000 * 3);
    watchdog.arm(task, "page", limit);
    break;
  }
  case "finish":
    // Work that is armed and then simply ends: the watchdog must not keep the process alive.
    watchdog.arm(45, "page", 3600);
    console.log("done");
    break;
  default:
    throw new Error(`unknown mode ${mode}`);
}
