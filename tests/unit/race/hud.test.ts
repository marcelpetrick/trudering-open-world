// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: the box and the result of a race on the page.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRaceHud, difference, raceClock, type RaceResult } from "../../../src/race/hud";
import { setLanguage } from "../../../src/text/language";
import { MARKED } from "../text/marked";
import { all, button, TestElement, textOf } from "../ui/testDom";

afterEach(() => setLanguage());

const RESULT: RaceResult = { track: "short", vehicle: "bus", seconds: 62.3, before: 61 };

function setup() {
  const header = new TestElement("header");
  const close = vi.fn();
  const hud = createRaceHud(header as unknown as HTMLElement, close);
  const [box, sheet] = header.children as [TestElement, TestElement];
  return { header, close, hud, box, sheet };
}

it.each([
  [0, "0:00.0"],
  [9.94, "0:09.9"],
  [59.96, "1:00.0"],
  [62.3, "1:02.3"],
  [605, "10:05.0"],
])("writes %d s as %s", (seconds, text) => {
  expect(raceClock(seconds)).toBe(text);
});

it.each([
  [62.3, 61, "+1.3 s"],
  [60.9, 61, "−0.1 s"],
  [61, 61, "±0.0 s"],
  [61, undefined, "–"],
])("compares %d s with %s", (seconds, before, text) => {
  expect(difference({ ...RESULT, seconds, before })).toBe(text);
});

describe("the box", () => {
  it("shows its two lines, writes them only when they change, and hides", () => {
    const { hud, box } = setup();
    expect(box.hidden).toBe(true);
    hud.show(["Gate 3 of 8 · 0:42.3", "Press E to stop the race"], undefined);
    const [line] = box.children as [TestElement];
    const writes: string[] = [];
    let text = line.textContent;
    Object.defineProperty(line, "textContent", {
      get: () => text,
      set: (value: string) => void writes.push((text = value)),
    });
    expect([box.hidden, box.children.map(textOf)]).toEqual([
      ...[false, ["Gate 3 of 8 · 0:42.3", "Press E to stop the race"]],
    ]);
    hud.show(["Gate 3 of 8 · 0:42.3", "Press E to stop the race"], undefined);
    expect(writes).toEqual([]);
    hud.show(undefined, undefined);
    expect([box.hidden, writes]).toEqual([true, [""]]);
  });
});

describe("the result", () => {
  const facts = (sheet: TestElement) =>
    all(sheet, "dt").map((name, index) => [name.textContent, all(sheet, "dd")[index]?.textContent]);

  it("has the time, the best time and the difference, and closes", () => {
    const { hud, sheet, close } = setup();
    hud.show(undefined, RESULT);
    expect(sheet.hidden).toBe(false);
    expect(all(sheet, "h3").map(textOf)).toEqual(["Short round"]);
    expect(facts(sheet)).toEqual([
      ["Time", "1:02.3"],
      ["Best time", "1:01.0"],
      ["Difference", "+1.3 s"],
    ]);
    expect(all(sheet, "p")).toEqual([]);
    button(sheet, "Close").listeners.get("click")?.();
    expect(close).toHaveBeenCalledOnce();
    hud.show(undefined, undefined);
    expect(sheet.hidden).toBe(true);
  });

  it.each([undefined, 63])("says that a time is the best one, before it %s", (before) => {
    const { hud, sheet } = setup();
    hud.show(undefined, { ...RESULT, before });
    expect(facts(sheet)[1]).toEqual(["Best time", "1:02.3"]);
    expect(all(sheet, "p").map(textOf)).toEqual(["New best time!"]);
  });

  it("comes again in another language, and is made only once in one", () => {
    const { hud, sheet } = setup();
    hud.show(undefined, RESULT);
    const [bar] = sheet.children;
    hud.show(undefined, RESULT);
    expect(sheet.children[0]).toBe(bar);
    setLanguage(MARKED);
    hud.show(undefined, RESULT);
    expect(textOf(sheet.children[1] as TestElement)).toBe("⟦Short round⟧");
    expect(sheet.attributes.get("aria-label")).toBe("⟦Race result⟧");
  });
});

it("takes both off the page", () => {
  const { header, hud } = setup();
  hud.remove();
  expect(header.children).toEqual([]);
});
