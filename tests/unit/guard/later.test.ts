// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080: a part of the game that loads after the start.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLater, IDLE_WAIT, idly, TURN_WAIT, whenIdle, WORK } from "../../../src/guard/later";

/** A part whose loads the test ends by hand. */
function part() {
  const ends: { ready: (part: string) => void; fail: (error: Error) => void }[] = [];
  const load = vi.fn(
    () => new Promise<string>((ready, fail) => ends.push({ ready, fail })) /* one per load */,
  );
  const failed = vi.fn();
  return { later: createLater({ load, failed }), load, failed, ends };
}
const settle = () => new Promise((done) => setTimeout(done, 0));

describe("a part that loads later", () => {
  it("loads ahead once, and is then there for every wish at once", async () => {
    const { later, load, ends } = part();
    expect(load).not.toHaveBeenCalled();
    void later.ahead();
    void later.ahead();
    expect(load).toHaveBeenCalledOnce();
    expect(later.now).toBeUndefined();
    ends[0]?.ready("menus");
    await later.ahead();
    expect(later.now).toBe("menus");
    const work = vi.fn();
    later.use(work);
    expect(work).toHaveBeenCalledExactlyOnceWith("menus");
    expect(load).toHaveBeenCalledOnce();
  });

  it("does the last wish once when the player asks before it is here", async () => {
    const { later, load, failed, ends } = part();
    void later.ahead();
    const [first, last] = [vi.fn(), vi.fn()];
    later.use(first);
    later.use(last);
    expect(load).toHaveBeenCalledOnce();
    ends[0]?.ready("menus");
    await settle();
    expect(first).not.toHaveBeenCalled();
    expect(last).toHaveBeenCalledExactlyOnceWith("menus");
    expect(failed).not.toHaveBeenCalled();
  });

  it("says that it did not load, and the next wish loads again", async () => {
    const { later, load, failed, ends } = part();
    const error = new Error("offline");
    void later.ahead();
    ends[0]?.fail(error);
    await settle();
    // Nobody waited for it.
    expect(failed.mock.calls).toEqual([[error, false]]);

    const lost = vi.fn();
    later.use(lost);
    expect(load).toHaveBeenCalledTimes(2);
    ends[1]?.fail(error);
    await settle();
    expect(failed.mock.calls).toEqual([
      [error, false],
      [error, true],
    ]);

    const work = vi.fn();
    later.use(work);
    ends[2]?.ready("menus");
    await settle();
    expect(work).toHaveBeenCalledExactlyOnceWith("menus");
    // The player has read that the wish before is gone.
    expect(lost).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(3);
  });
});

it("waits for an idle moment, or a fixed time where the browser does not tell", () => {
  const work = vi.fn();
  const [requestIdleCallback, setTimeout] = [vi.fn(), vi.fn()];
  whenIdle({ requestIdleCallback, setTimeout }, work);
  expect(requestIdleCallback.mock.calls).toEqual([[work, { timeout: IDLE_WAIT }]]);
  expect(setTimeout).not.toHaveBeenCalled();
  whenIdle({ setTimeout }, work);
  expect(setTimeout.mock.calls).toEqual([[work, IDLE_WAIT]]);
  expect(work).not.toHaveBeenCalled();
});

describe("work in idle turns (REQ-073)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("does some milliseconds of steps in each turn, and gives the result", async () => {
    let time = 0;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    const turns: number[] = [];
    let steps = 0;
    const page = {
      setTimeout: vi.fn(),
      requestIdleCallback: (work: () => void) => {
        turns.push(steps);
        queueMicrotask(work);
        return 0;
      },
    } as unknown as Parameters<typeof idly>[0];
    function* work() {
      for (; steps < 5; steps++) {
        time += WORK / 2;
        yield;
      }
      return "done";
    }
    expect(await idly(page, work())).toBe("done");
    // Two steps of half the time in each turn.
    expect(turns).toEqual([0, 1, 3]);
  });

  it("waits only a moment between the turns, with and without idle callbacks (REQ-103)", async () => {
    let time = 0;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    function* work() {
      for (let i = 0; i < 3; i++) {
        time += WORK;
        yield;
      }
    }
    const setTimeout = vi.fn((done: () => void) => (queueMicrotask(done), 0));
    await idly({ setTimeout }, work());
    expect(setTimeout.mock.calls).toEqual(Array(4).fill([expect.any(Function), TURN_WAIT]));

    const requestIdleCallback = vi.fn((done: () => void) => (queueMicrotask(done), 0));
    const page = { setTimeout: vi.fn(), requestIdleCallback } as unknown as Window;
    await idly(page, work());
    const wait = [expect.any(Function), { timeout: TURN_WAIT }];
    expect(requestIdleCallback.mock.calls).toEqual(Array(4).fill(wait));
    // The menu's vehicles need about 460 turns: that is half a minute and not 23.
    expect((460 * (TURN_WAIT + WORK)) / 1000).toBeLessThan(30);
  });

  it("fails with the error of a step", async () => {
    const page = { setTimeout: (work: () => void) => (work(), 0) } as unknown as Window;
    // eslint-disable-next-line require-yield -- it fails at once
    function* broken(): Generator<undefined, never> {
      throw new Error("no form");
    }
    await expect(idly(page, broken())).rejects.toThrow("no form");
  });
});
