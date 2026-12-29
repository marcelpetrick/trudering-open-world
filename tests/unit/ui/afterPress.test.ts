// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAfterPress } from "../../../src/ui/afterPress";

const fire = (view: EventTarget, type: string, pointerId = 1) =>
  view.dispatchEvent(Object.assign(new Event(type), { pointerId }));

describe("what waits for the end of a press (REQ-072)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup() {
    const view = new EventTarget();
    const run = vi.fn();
    return { view, run, afterPress: createAfterPress(view, run) };
  }

  it("runs at once while nothing is pressed", () => {
    const { run, afterPress } = setup();
    afterPress();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("waits until the click has found its button", () => {
    const { view, run, afterPress } = setup();
    fire(view, "pointerdown");
    afterPress();
    afterPress();
    vi.advanceTimersByTime(5000);
    fire(view, "pointerup");
    // The browser looks for the button only now.
    vi.advanceTimersByTime(100);
    expect(run).not.toHaveBeenCalled();
    fire(view, "click");
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each(["pointerup", "pointercancel"])("runs soon after a %s without a click", (end) => {
    const { view, run, afterPress } = setup();
    fire(view, "pointerdown");
    afterPress();
    fire(view, end);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("waits for the last finger, and for a press that follows at once", () => {
    const { view, run, afterPress } = setup();
    fire(view, "pointerdown", 1);
    fire(view, "pointerdown", 2);
    afterPress();
    fire(view, "pointerup", 1);
    fire(view, "click", 1);
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
    fire(view, "pointerup", 2);
    fire(view, "pointerdown", 3);
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
    fire(view, "pointerup", 3);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each(["blur", "visibilitychange", "contextmenu"])(
    "forgets a press whose end never comes, on %s",
    (type) => {
      const { view, run, afterPress } = setup();
      fire(view, "pointerdown", 1);
      afterPress();
      fire(view, type);
      vi.advanceTimersByTime(1000);
      expect(run).toHaveBeenCalledTimes(1);
      afterPress();
      expect(run).toHaveBeenCalledTimes(2);
    },
  );

  it("does not wait longer when the window loses the focus after the press", () => {
    const { view, run, afterPress } = setup();
    fire(view, "pointerdown");
    afterPress();
    fire(view, "pointerup");
    vi.advanceTimersByTime(300);
    fire(view, "blur");
    vi.advanceTimersByTime(99);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does nothing after a press when nothing waits", () => {
    const { view, run } = setup();
    fire(view, "pointerdown");
    fire(view, "pointerup");
    fire(view, "click");
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
  });
});
