// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the errand in the HUD box, and the one region that a screen reader reads out.
import { describe, expect, it } from "vitest";
import type { MissionView } from "../../../src/missions/director";
import { createMissionHud } from "../../../src/ui/missionHud";
import { setLanguage } from "../../../src/text/language";
import { breadErrand } from "../missions/fixtures";
import { MARKED } from "../text/marked";
import { TestElement } from "./testDom";

const TASK = "Buy bread at bakery 300 and bring it home.";
const errand = breadErrand();
const offered = {
  phase: "offered",
  errand,
  confirming: false,
  news: { kind: "offer", errand },
} as unknown as MissionView;
const idle = { phase: "idle", confirming: false } as unknown as MissionView;

function setup() {
  const header = new TestElement("header");
  const hud = createMissionHud(header as unknown as HTMLElement);
  const [box, status] = header.children as [TestElement, TestElement];
  const [line, hint] = box.children as [TestElement, TestElement];
  return { header, hud, box, status, line, hint };
}

describe("the errand in the HUD (REQ-050)", () => {
  it("has a hidden box and a status region that is there before its first text", () => {
    const { header, box, status, line, hint } = setup();
    expect(header.children).toHaveLength(2);
    expect(box.attributes.get("id")).toBe("mission");
    expect(box.hidden).toBe(true);
    expect([line.tag, hint.tag]).toEqual(["p", "p"]);
    expect(Object.fromEntries(status.attributes)).toEqual({ id: "mission-news", role: "status" });
    // The clock runs in the box, so the box itself is not read out.
    expect(box.attributes.has("role")).toBe(false);
    expect(box.attributes.has("aria-live")).toBe(false);
  });

  it("shows the line and the hint, and hides the box when both are empty", () => {
    const { hud, box, line, hint, status } = setup();
    hud.show(offered, false);
    expect(box.hidden).toBe(false);
    expect([line.textContent, hint.textContent]).toEqual([TASK, "Press E to accept"]);
    expect([line.hidden, hint.hidden]).toEqual([false, false]);
    expect(status.textContent).toBe(
      "New errand: Buy bread at bakery 300 and bring it home. Press E to accept.",
    );
    hud.show({ ...offered, phase: "running", target: errand.checkpoints[0], seconds: 5 }, true);
    expect([line.textContent, hint.hidden]).toEqual(["Bread → Shop · 0:05", true]);
    hud.show(idle, false);
    expect([box.hidden, line.hidden, hint.hidden]).toEqual([true, true, true]);
  });

  it("does not offer E for the errand at a house door, where E is the door (REQ-065)", () => {
    const { hud, line, hint, status } = setup();
    hud.show(offered, false, true);
    expect([line.textContent, hint.hidden]).toEqual([TASK, true]);
    expect(status.textContent).toBe(
      "New errand: Buy bread at bakery 300 and bring it home. Step away from the door and press E to accept.",
    );
    hud.show(offered, false, false);
    expect(hint.textContent).toBe("Press E to accept");
    hud.show(offered, true, true);
    expect(hint.textContent).toBe("Tap Errand to accept");
  });

  it("asks on a touch screen in the place of the line, so that the Stop button keeps its place", () => {
    const { hud, box, line, hint } = setup();
    const ask = box.children[2] as TestElement;
    expect([ask.tag, ask.className, ask.hidden]).toEqual(["p", "ask", true]);
    const running = {
      ...{ ...offered, phase: "running", target: errand.checkpoints[0], seconds: 5 },
      ...{ confirming: true, workshop: { name: "Shop" } },
    } as unknown as MissionView;
    const texts = () => [line, hint, ask].map(({ textContent }) => textContent);
    hud.show(running, true);
    // The line and the hint stay and give the box its height (index.html).
    expect(texts()).toEqual([
      "Bread → Shop · 0:05",
      "Tap Paint to paint the car",
      "Tap Stop again to stop the errand",
    ]);
    expect(ask.hidden).toBe(false);
    hud.show({ ...running, confirming: false }, true);
    expect(texts()).toEqual(["Bread → Shop · 0:05", "Tap Paint to paint the car", ""]);
    expect(ask.hidden).toBe(true);
    // The keys do not move, so the hint has its own line there.
    hud.show(running, false);
    expect(texts()).toEqual(["Bread → Shop · 0:05", "Press E again to stop the errand", ""]);
  });

  it("says the last event again in another language (REQ-084)", () => {
    const { hud, status } = setup();
    hud.show(offered, false);
    setLanguage(MARKED);
    hud.show(offered, false);
    expect(status.textContent).toMatch(/^⟦New errand: /);
    setLanguage();
    hud.show(offered, false);
    expect(status.textContent).toMatch(/^New errand: /);
  });

  it("writes a text only when it changes, and each event once", () => {
    const { hud, line, status } = setup();
    const written: string[] = [];
    for (const element of [line, status]) {
      let text = "";
      Object.defineProperty(element, "textContent", {
        get: () => text,
        set: (next: string) => {
          text = next;
          written.push(next);
        },
      });
    }
    const running = { ...offered, phase: "running", target: errand.checkpoints[0] } as MissionView;
    hud.show({ ...running, seconds: 5 }, false);
    hud.show({ ...running, seconds: 5.9 }, false);
    hud.show({ ...running, seconds: 6 }, true);
    expect(written).toEqual([
      "Bread → Shop · 0:05",
      "New errand: Buy bread at bakery 300 and bring it home. Press E to accept.",
      "Bread → Shop · 0:06",
    ]);
  });
});
