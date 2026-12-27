// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the result of an errand with the best five results.
import { describe, expect, it, vi } from "vitest";
import type { MissionResult } from "../../../src/missions/director";
import type { HighScore } from "../../../src/missions/score";
import { createMissionResult } from "../../../src/ui/missionResult";
import { setLanguage } from "../../../src/text/language";
import { breadErrand } from "../missions/fixtures";
import { MARKED } from "../text/marked";
import { TestElement, all, button, textOf } from "./testDom";

const score = (points: number, change: Partial<HighScore> = {}): HighScore => ({
  errand: "bread",
  place: "Bäckerei <b>Müller</b> 🥨",
  points,
  seconds: 100,
  targetSeconds: 120,
  ...change,
});
const result: MissionResult = {
  errand: breadErrand(),
  points: 900,
  seconds: 148.5,
  targetSeconds: 198.2,
  rank: 2,
};

function setup() {
  const body = new TestElement("body");
  const onClose = vi.fn();
  const box = createMissionResult(body as unknown as HTMLElement, onClose);
  const [element] = body.children as [TestElement];
  return { box, element, onClose };
}

describe("the result box (REQ-050)", () => {
  it("is a hidden, named region without a result", () => {
    const { box, element } = setup();
    box.show(undefined, []);
    expect(element.hidden).toBe(true);
    expect(Object.fromEntries(element.attributes)).toEqual({
      id: "mission-result",
      role: "region",
      "aria-label": "Errand result",
    });
    // REQ-084: also while it is hidden.
    setLanguage(MARKED);
    box.show(undefined, []);
    expect(element.attributes.get("aria-label")).toBe("⟦Errand result⟧");
    setLanguage();
  });

  it("shows the time, the target time, the points and the best five results", () => {
    const { box, element } = setup();
    box.show(
      result,
      [950, 900, 800, 700, 600, 500].map((points) => score(points)),
    );
    expect(element.hidden).toBe(false);
    expect(textOf(all(element, "h2")[0] as TestElement)).toBe("Errand done");
    const texts = (tag: string) => all(element, tag).map(textOf);
    expect(texts("dt")).toEqual(["Points", "Time", "Target time"]);
    expect(texts("dd")).toEqual(["900", "2:28", "3:18"]);
    // The names come from the map: they are text, never markup.
    expect(texts("li")).toEqual(
      [950, 900, 800, 700, 600].map(
        (points) => `${points} · 1:40 · Bread, Bäckerei <b>Müller</b> 🥨`,
      ),
    );
    expect(all(element, "li").map(({ attributes }) => attributes.get("aria-current"))).toEqual([
      undefined,
      "true",
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("says why there are no points when the player only jumped, and leaves out an empty list", () => {
    const { box, element } = setup();
    box.show({ ...result, points: 0, targetSeconds: 0, rank: undefined }, []);
    expect(all(element, "dd").map(textOf)).toEqual(["0", "2:28", "–"]);
    expect(all(element, "ol")).toEqual([]);
    expect(all(element, "h3")).toEqual([]);
  });

  it("asks for the language only when it shows, so nothing keeps it after the errands (REQ-080)", () => {
    const { box, element } = setup();
    box.show(undefined, []);
    const english = element.attributes.get("aria-label");
    setLanguage(MARKED);
    expect(element.attributes.get("aria-label")).toBe(english);
    box.show(undefined, []);
    expect(element.attributes.get("aria-label")).toBe(MARKED.start.mission.result.name);
    setLanguage();
  });

  it("is built once per result and closes with its button", () => {
    const { box, element, onClose } = setup();
    box.show(result, [score(950)]);
    const [first] = element.children;
    box.show(result, [score(950)]);
    expect(element.children[0]).toBe(first);
    button(element, "Close").listeners.get("click")?.();
    expect(onClose).toHaveBeenCalledOnce();
    box.show(undefined, []);
    expect(element.hidden).toBe(true);
    box.show(result, [score(950)]);
    expect(element.hidden).toBe(false);
  });
});
