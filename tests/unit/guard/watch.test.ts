// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: an error that nobody caught, and a start that takes very long.
import { describe, expect, it } from "vitest";
import { createWatch, LONG_START, STILL } from "../../../src/guard/watch";
import { fakeNotice, fakePage } from "./fakePage";

const STOPPED = "The game stopped because of an error. Load it again.";
const SLOW_START = "The game still loads. If nothing happens, check the connection and load again.";

function setup() {
  const fake = fakePage();
  const notice = fakeNotice();
  let resting = false;
  const watch = createWatch({ page: fake.page, notice, rests: () => resting });
  return { ...fake, fake, notice, watch, rest: (on: boolean) => (resting = on) };
}

describe("REQ-080 the watch over the pictures", () => {
  it("offers to load again when the start takes very long, until the start is over", () => {
    const { pass, notice, watch } = setup();
    pass(LONG_START - 1);
    expect(notice.said).toEqual([]);
    pass(1);
    expect(notice.said).toEqual([["loading", SLOW_START, true]]);
    watch.started();
    expect(notice.said.at(-1)).toEqual(["loading"]);
  });

  it("says nothing about a start that is over in time", () => {
    const { pass, notice, watch } = setup();
    watch.started();
    pass(LONG_START);
    expect(notice.said).toEqual([["loading"]]);
  });

  it("says that the game stopped when no picture follows an error", () => {
    const { pass, send, notice, watch } = setup();
    watch.started();
    watch.drawn();
    send("error", { message: "x is undefined" });
    send("unhandledrejection");
    expect(watch.errors).toBe(2);
    pass(STILL - 1);
    expect(notice.said).not.toContainEqual(["stopped", STOPPED, true]);
    pass(1);
    expect(notice.said.at(-1)).toEqual(["stopped", STOPPED, true]);
    watch.drawn();
    expect(notice.said.at(-1)).toEqual(["stopped"]);
  });

  it("says nothing while pictures follow, and before the first one", () => {
    const { pass, send, notice, watch } = setup();
    watch.started();
    send("error", { message: "early" });
    pass(STILL);
    watch.drawn();
    send("error", { message: "late" });
    watch.drawn();
    pass(STILL);
    expect(watch.errors).toBe(2);
    expect(notice.said).toEqual([["loading"], ["stopped"]]);
  });

  it("waits on while the game rests: a hidden tab or a lost picture", () => {
    const { pass, send, notice, watch, rest } = setup();
    watch.started();
    watch.drawn();
    rest(true);
    send("error", { message: "x" });
    pass(STILL);
    expect(notice.said.at(-1)).toEqual(["stopped"]);
    rest(false);
    pass(STILL);
    expect(notice.said.at(-1)).toEqual(["stopped", STOPPED, true]);
  });

  it("does not count the notification of a ResizeObserver", () => {
    const { send, watch } = setup();
    send("error", { message: "ResizeObserver loop completed with undelivered notifications." });
    expect(watch.errors).toBe(0);
  });
});
