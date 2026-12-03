/** Raised when work was given up because it had not finished within its limit. */
export class DeadlineError extends Error {
  constructor(what: string, limitMs: number) {
    super(`${what} did not finish within ${limitMs / 1000} s`);
    this.name = "DeadlineError";
  }
}

/**
 * The result of `work`, or a DeadlineError once `limitMs` have passed without
 * one. For a call that can be left without any answer, where waiting on it
 * would wait for ever.
 *
 * The work itself is not stopped. Whatever it answers after the limit, a
 * result or a failure, is ignored.
 */
export function withDeadline<T>(work: Promise<T>, limitMs: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DeadlineError(what, limitMs)), limitMs);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
