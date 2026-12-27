// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the graphics card takes the picture away and gives it back, or not.
import { describe, expect, it, vi } from "vitest";
import { guardContext, RESTORE_WAIT } from "../../../src/guard/context";
import { fakeNotice, fakePage } from "./fakePage";

const LOST = "The graphics card took the picture away. The game waits for it.";
const NOT_BACK = "The graphics card does not give the picture back. Load the game again.";

function setup(restore: () => void = () => undefined) {
  const fake = fakePage();
  const notice = fakeNotice();
  const steps: string[] = [];
  const warn = vi.fn();
  const context = guardContext({
    canvas: fake.target,
    notice,
    timers: fake.page,
    warn,
    pause: () => steps.push("pause"),
    restore: () => {
      steps.push("restore");
      restore();
    },
    resume: () => steps.push("resume"),
  });
  return { ...fake, fake, notice, steps, warn, context };
}

describe("REQ-080 a lost graphics context", () => {
  it("pauses, says so, restores and goes on, twice in a row", () => {
    const { send, pass, notice, steps, context } = setup();
    for (const round of [1, 2]) {
      expect(send("webglcontextlost").defaultPrevented).toBe(true);
      expect([context.lost, context.losses]).toEqual([true, round]);
      expect(notice.said.at(-1)).toEqual(["graphics", LOST, false]);
      send("webglcontextrestored");
      expect(context.lost).toBe(false);
      expect(notice.said.at(-1)).toEqual(["graphics"]);
    }
    const round = ["pause", "restore", "resume"];
    expect(steps).toEqual([...round, ...round]);
    pass(RESTORE_WAIT);
    expect(notice.said.at(-1)).toEqual(["graphics"]);
  });

  it("offers to load again when the picture does not come back in time", () => {
    const { send, pass, notice, steps } = setup();
    send("webglcontextlost");
    pass(RESTORE_WAIT - 1);
    expect(notice.said).toHaveLength(1);
    pass(1);
    expect(notice.said.at(-1)).toEqual(["graphics", NOT_BACK, true]);
    // It may still come back later.
    send("webglcontextrestored");
    expect(notice.said.at(-1)).toEqual(["graphics"]);
    expect(steps).toEqual(["pause", "restore", "resume"]);
  });

  it("offers to load again when the restore fails, and does not pause twice", () => {
    let broken = true;
    const { send, notice, steps, warn, context } = setup(() => {
      if (broken) throw new Error("no sky");
    });
    send("webglcontextlost");
    send("webglcontextrestored");
    expect(warn).toHaveBeenCalledWith(new Error("no sky"));
    expect(notice.said.at(-1)).toEqual(["graphics", NOT_BACK, true]);
    expect(context.lost).toBe(true);
    broken = false;
    send("webglcontextlost");
    send("webglcontextrestored");
    expect(steps).toEqual(["pause", "restore", "restore", "resume"]);
  });
});
