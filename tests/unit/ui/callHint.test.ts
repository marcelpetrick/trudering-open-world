// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071: a short hint says why the called car does not come.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCallHint, HINT_MS } from "../../../src/ui/callHint";
import { TestElement } from "./testDom";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const hint = () => {
  const body = new TestElement("body");
  const call = createCallHint(body as unknown as HTMLElement);
  return { body, call, element: body.children[0] as TestElement };
};

describe("the hint of the car call (REQ-071)", () => {
  it("is an empty status region until there is something to say", () => {
    const { body, element } = hint();
    expect(body.children).toHaveLength(1);
    expect(element.textContent).toBe("");
    expect(Object.fromEntries(element.attributes)).toEqual({ id: "call-hint", role: "status" });
  });

  it("shows a text for a short time, counted from the latest one", () => {
    const { call, element } = hint();
    expect(HINT_MS).toBe(3000);
    call.show("Your car is right here.");
    vi.advanceTimersByTime(2000);
    call.show("Your car is on its way.");
    vi.advanceTimersByTime(2999);
    expect(element.textContent).toBe("Your car is on its way.");
    vi.advanceTimersByTime(1);
    expect(element.textContent).toBe("");
  });

  it("shows a longer text for as long as the caller says", () => {
    const { call, element } = hint();
    call.show("There is a new version.", 10_000);
    vi.advanceTimersByTime(9999);
    expect(element.textContent).toBe("There is a new version.");
    vi.advanceTimersByTime(1);
    expect(element.textContent).toBe("");
  });
});
