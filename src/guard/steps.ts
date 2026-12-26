// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: long work in steps, so that the page can answer and the loading screen moves in between.
 * The work is a generator that yields after each step. The result is the same in one go and in
 * turns.
 */
export type Steps<T> = Generator<undefined, T>;

/** Does all steps in one go. */
export function allAtOnce<T>(steps: Steps<T>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** So long the page works before it lets others go first (ms). */
export const TURN = 30;

/** Lets everything that waits in the page go first. Unlike a timer it also runs in a hidden tab. */
export function nextTurn(): Promise<void> {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(undefined);
  });
}

/** Does the steps in turns of about `TURN`; a longer step is a turn of its own. */
export async function inTurns<T>(
  steps: Steps<T>,
  wait: () => Promise<void> = nextTurn,
  now: () => number = () => performance.now(),
): Promise<T> {
  let from = now();
  let step = steps.next();
  while (!step.done) {
    if (now() - from >= TURN) {
      await wait();
      from = now();
    }
    step = steps.next();
  }
  return step.value;
}
