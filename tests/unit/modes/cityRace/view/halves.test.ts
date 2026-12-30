// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the page of the race has a box for each half, and the display of one player is away.
import { expect, it, vi } from "vitest";
import type { Both, HudState, KeyName } from "../../../../../src/modes/cityRace/view/contract";
import { createHalves } from "../../../../../src/modes/cityRace/view/halves";
import { TestElement, textOf } from "../../../ui/testDom";

const STATE: HudState = {
  racer: { status: "racing", laps: 1, next: 2, seconds: undefined, givingUp: 0 },
  ...{ laps: 3, checkpoints: 5, begun: true, seconds: 9, waiting: false, prompts: [] },
};

it("shows each racer in their own box", () => {
  const body = new TestElement("body");
  // The banner of a chase of red moves into their half.
  const banner = new TestElement("div");
  banner.setAttribute("id", "police-banner");
  const page = { querySelector: () => banner };
  Object.assign(body, page);
  const add = vi.fn();
  Object.assign(body, { classList: { add } });
  const keys: Both<KeyName> = { red: () => "W", blue: () => "↑" };
  const halves = createHalves(body as unknown as HTMLElement, keys, (seconds) => `${seconds} s`);
  expect(add).toHaveBeenCalledExactlyOnceWith("two-players");
  expect(body.children.map((one) => one.attributes.get("class"))).toEqual([
    ...["race-view red", "race-view blue", "race-divider"],
  ]);
  expect(halves.boxes).toEqual(body.children.slice(0, 2));
  expect((halves.boxes[0] as unknown as TestElement).children).toContain(banner);
  halves.show(1, STATE);
  const [red, blue] = halves.boxes.map((box) => textOf(box as unknown as TestElement));
  expect([red?.includes("9 s"), blue?.includes("9 s")]).toEqual([false, true]);
  // The view of nobody who races.
  expect(() => {
    halves.show(-1, STATE);
  }).not.toThrow();
});

it("needs no banner: without lanes there are no police (REQ-080)", () => {
  const body = new TestElement("body");
  Object.assign(body, { classList: { add: vi.fn() } });
  const keys: Both<KeyName> = { red: () => "W", blue: () => "↑" };
  const { boxes } = createHalves(body as unknown as HTMLElement, keys, String);
  expect(boxes).toHaveLength(2);
});
