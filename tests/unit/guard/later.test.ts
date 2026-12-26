// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080: a part of the game that loads after the start.
import { describe, expect, it, vi } from "vitest";
import { createLater, IDLE_WAIT, notLoaded, whenIdle } from "../../../src/guard/later";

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

  it("names the part and what the player can do", () => {
    expect(notLoaded("The menu")).toBe(
      "The menu did not load. Check the connection and try again, or load the page again.",
    );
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
