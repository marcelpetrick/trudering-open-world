// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073, REQ-080: a part of the game that is not in the code of the start. It loads ahead in the
 * idle time after the start, or when the player asks for it first. After a failed load the next
 * wish loads again.
 */

import type { Steps } from "./steps";

export interface LaterOptions<T> {
  readonly load: () => Promise<T>;
  /** Says that the part did not load; `asked` is true when the player waits for it. */
  readonly failed: (error: unknown, asked: boolean) => void;
}

export function createLater<T>({ load, failed }: LaterOptions<T>) {
  let part: T | undefined;
  let loading: Promise<void> | undefined;
  /** What the player asked for last while the part was still loading. */
  let wish: ((part: T) => void) | undefined;

  function takeWish() {
    const work = wish;
    wish = undefined;
    return work;
  }
  function ahead(): Promise<void> {
    loading ??= load().then(
      (ready) => {
        part = ready;
        takeWish()?.(ready);
      },
      (error: unknown) => {
        loading = undefined;
        failed(error, takeWish() !== undefined);
      },
    );
    return loading;
  }
  return {
    /** The part, once it has loaded. */
    get now() {
      return part;
    },
    /** Loads the part, if it is not here or on its way. Never fails: `failed` hears of it. */
    ahead,
    /** Does something with the part, at once or as soon as it is here. The last wish counts. */
    use(work: (part: T) => void) {
      if (part) work(part);
      else {
        wish = work;
        void ahead();
      }
    },
  };
}

/** So long at most work waits for a moment in which the page has nothing to do (ms). */
export const IDLE_WAIT = 3000;

type Page = Pick<Window, "setTimeout"> & Partial<Pick<Window, "requestIdleCallback">>;

/** Runs work when the page has nothing to do. Safari does not tell, so there it waits instead. */
export function whenIdle(page: Page, work: () => void) {
  if (page.requestIdleCallback) page.requestIdleCallback(work, { timeout: IDLE_WAIT });
  else page.setTimeout(work, IDLE_WAIT);
}

/** So long (ms) `idly` works in one idle turn. */
export const WORK = 5;

/** Does the steps in idle turns, so that no picture waits for them. */
export async function idly<T>(page: Page, steps: Steps<T>): Promise<T> {
  for (;;) {
    await new Promise<void>((done) => {
      whenIdle(page, done);
    });
    const end = performance.now() + WORK;
    do {
      const step = steps.next();
      if (step.done) return step.value;
    } while (performance.now() < end);
  }
}
