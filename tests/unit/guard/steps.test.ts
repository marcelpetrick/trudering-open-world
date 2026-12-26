// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: long work in steps.
import { expect, it, vi } from "vitest";
import { allAtOnce, inTurns, nextTurn, TURN, type Steps } from "../../../src/guard/steps";

/** Three steps of these lengths on a clock that the test owns. */
function work(lengths: readonly number[]) {
  const log: string[] = [];
  const clock = { now: 100 };
  function* steps(): Steps<string> {
    for (const [i, length] of lengths.entries()) {
      log.push(`step ${i}`);
      clock.now += length;
      yield;
    }
    return "done";
  }
  const wait = vi.fn(() => {
    log.push("others");
    // The others need time too; it does not count for the next turn.
    clock.now += 500;
    return Promise.resolve();
  });
  return { log, wait, steps, now: () => clock.now };
}

it("does all steps in one go", () => {
  const { log, steps } = work([10, 10]);
  expect(allAtOnce(steps())).toBe("done");
  expect(log).toEqual(["step 0", "step 1"]);
});

it("lets the others go first when a turn is over, and not before", async () => {
  const { log, wait, steps, now } = work([TURN - 1, 1, TURN - 1, 0, 900]);
  expect(await inTurns(steps(), wait, now)).toBe("done");
  expect(log).toEqual(["step 0", "step 1", "others", "step 2", "step 3", "step 4", "others"]);
});

it("hands on the error of a step", async () => {
  // eslint-disable-next-line require-yield -- it fails in its first step
  function* broken(): Steps<string> {
    throw new Error("broken houses");
  }
  await expect(inTurns(broken())).rejects.toThrow("broken houses");
});

it("a turn of the page comes after what waits already", async () => {
  const log: string[] = [];
  const { port1, port2 } = new MessageChannel();
  const other = new Promise<void>((done) => {
    port1.onmessage = () => {
      log.push("other");
      port1.close();
      done();
    };
  });
  port2.postMessage(undefined);
  await nextTurn();
  log.push("next turn");
  await other;
  expect(log).toEqual(["other", "next turn"]);
});
