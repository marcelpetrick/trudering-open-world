// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the start screen of the city race: who has which keys, the key test, Start for both, the best
// times, and why the race is not possible here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RACE_KEYS,
  SIDES,
  type RaceKey,
  type Side,
  type TimeRow,
} from "../../../../../src/modes/cityRace/view/contract";
import {
  createStartScreen,
  HOLD_MS,
  problemOf,
  type Problem,
} from "../../../../../src/modes/cityRace/view/startScreen";
import { TEXTS } from "../../../../../src/modes/cityRace/view/texts";
import { en } from "../../../../../src/text/en";
import { setLanguage } from "../../../../../src/text/language";
import { words } from "../../../../../src/text/words";
import { textOf } from "../../../ui/testDom";
import { classed, one, PageElement, pressed, tagged } from "./pageDom";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  setLanguage();
  vi.useRealTimers();
  PageElement.focused = undefined;
});

function setup(problem?: Problem, times: readonly TimeRow[] = []) {
  const parent = new PageElement("div");
  const [onStart, onBack] = [vi.fn(), vi.fn()];
  const now = { problem };
  const screen = createStartScreen(parent as unknown as HTMLElement, {
    keyNames: {
      red: (action) => `r-${action}`,
      blue: (action) => `b-${action}`,
    },
    ...{ problem: () => now.problem, times: () => times, clock: (seconds) => `<${seconds}>` },
    ...{ onStart, onBack },
  });
  const dialog = one(tagged(parent, "dialog"));
  screen.open();
  const half = (side: Side) => classed(dialog, side)[0] as PageElement;
  /** The key cap of an action. */
  const cap = (side: Side, action: RaceKey) => {
    const [, ...rows] = half(side).children;
    return rows[RACE_KEYS.indexOf(action)] as PageElement;
  };
  const look = (side: Side, action: RaceKey) => cap(side, action).attributes.get("data-key");
  const start = () => one(classed(dialog, "race-go"));
  return { parent, now, screen, dialog, onStart, onBack, half, cap, look, start };
}

describe("where the race is possible", () => {
  it.each([
    [{ touch: false, width: 900, height: 600 }, undefined],
    [{ touch: false, width: 899, height: 600 }, "small"],
    [{ touch: false, width: 900, height: 599 }, "small"],
    [{ touch: true, width: 1280, height: 720 }, "touch"],
    [{ touch: true, width: 390, height: 800 }, "touch"],
  ])("%o: %s", (page, problem) => {
    expect(problemOf(page)).toBe(problem);
  });

  it.each([
    ["touch", /touch device/],
    ["small", /900 × 600/],
    ["load", /did not load/],
  ] as const)("says why not: %s, and does not start", (problem, reason) => {
    const { dialog, screen, start, onStart } = setup(problem);
    const [alert] = classed(dialog, "race-problem") as [PageElement];
    expect([alert.hidden, start().disabled]).toEqual([false, true]);
    expect(textOf(alert)).toMatch(reason);
    screen.key("red", "enter", true);
    vi.advanceTimersByTime(2 * HOLD_MS);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("changes with the window", () => {
    const { now, dialog, screen, start } = setup();
    const [alert] = classed(dialog, "race-problem") as [PageElement];
    expect([alert.hidden, start().disabled]).toEqual([true, false]);
    now.problem = "small";
    screen.refresh();
    expect([alert.hidden, start().disabled]).toEqual([false, true]);
    now.problem = undefined;
    screen.refresh();
    expect([alert.hidden, start().disabled, textOf(alert)]).toEqual([true, false, ""]);
  });
});

describe("the keys", () => {
  it("stand below the name of their racer, each with what it does", () => {
    const { half, cap } = setup();
    expect(SIDES.map((side) => textOf(half(side).children[0] as PageElement))).toEqual([
      ...["Red", "Blue"],
    ]);
    for (const [side, letter] of [["red", "r"] as const, ["blue", "b"] as const])
      for (const action of RACE_KEYS)
        expect(textOf(cap(side, action))).toBe(
          `${letter}-${action}${TEXTS.en.start.actions[action]}`,
        );
  });

  it("light up while they are down, and keep a tick", () => {
    const { screen, dialog, look } = setup();
    const count = () => textOf(one(classed(dialog, "race-together")));
    expect([look("red", "boost"), count()]).toEqual(["new", "Keys at once: 0"]);
    screen.key("red", "forward", true);
    screen.key("red", "boost", true);
    screen.key("blue", "handbrake", true);
    // A held key repeats.
    screen.key("red", "boost", true);
    expect([look("red", "boost"), look("blue", "handbrake"), look("blue", "boost")]).toEqual([
      ...["down", "down", "new"],
    ]);
    expect(count()).toBe("Keys at once: 3");
    screen.key("red", "boost", false);
    expect([look("red", "boost"), count()]).toEqual(["seen", "Keys at once: 2"]);
    // The window loses the focus: no key is down any more.
    screen.letGo();
    expect([look("red", "forward"), look("blue", "handbrake"), count()]).toEqual([
      ...["seen", "seen", "Keys at once: 0"],
    ]);
  });

  it("keep their light in another language, and begin anew with the next opening", () => {
    const { screen, dialog, look } = setup();
    screen.key("red", "left", true);
    screen.key("blue", "left", true);
    screen.key("blue", "left", false);
    setLanguage({ language: "de", start: en, numbers: words("de") });
    expect(textOf(one(tagged(dialog, "h2")))).toBe(TEXTS.de.start.title);
    expect(dialog.attributes.get("aria-label")).toBe(TEXTS.de.start.title);
    expect([look("red", "left"), look("blue", "left")]).toEqual(["down", "seen"]);
    screen.close();
    screen.open();
    expect([look("red", "left"), look("blue", "left")]).toEqual(["new", "new"]);
  });

  it("have the note about sticky keys and about keys that the keyboard drops", () => {
    const { dialog } = setup();
    expect(textOf(dialog)).toContain(TEXTS.en.start.sticky);
    expect(textOf(dialog)).toContain(TEXTS.en.start.drops);
  });
});

describe("Start", () => {
  it.each(SIDES)("works for %s with the key that gets into a vehicle, when it is held", (side) => {
    const { screen, onStart, look } = setup();
    screen.key(side, "enter", true);
    vi.advanceTimersByTime(HOLD_MS - 1);
    // The repeats of a held key do not begin again.
    screen.key(side, "enter", true);
    expect(onStart).not.toHaveBeenCalled();
    expect(look(side, "enter")).toBe("down");
    vi.advanceTimersByTime(1);
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("does not come from a short press, another key or a lost focus", () => {
    const { screen, onStart } = setup();
    screen.key("red", "enter", true);
    vi.advanceTimersByTime(HOLD_MS - 1);
    screen.key("red", "enter", false);
    screen.key("blue", "boost", true);
    vi.advanceTimersByTime(2 * HOLD_MS);
    screen.key("blue", "enter", true);
    screen.letGo();
    vi.advanceTimersByTime(2 * HOLD_MS);
    screen.key("blue", "enter", true);
    screen.close();
    vi.advanceTimersByTime(2 * HOLD_MS);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("goes on when one lets go and the other one still holds", () => {
    const { screen, onStart } = setup();
    screen.key("red", "enter", true);
    screen.key("blue", "enter", true);
    vi.advanceTimersByTime(HOLD_MS / 2);
    screen.key("red", "enter", false);
    vi.advanceTimersByTime(HOLD_MS / 2);
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("does not come when the window got too small meanwhile", () => {
    const { screen, now, onStart } = setup();
    screen.key("red", "enter", true);
    now.problem = "small";
    vi.advanceTimersByTime(HOLD_MS);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("is a button for the mouse, and names both keys", () => {
    const { dialog, start, onStart } = setup();
    expect(textOf(start())).toBe("Start");
    expect(textOf(one(classed(dialog, "race-hold")))).toBe("or holdr-enterb-enter");
    start().fire("click");
    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe("the dialog", () => {
  it("has the focus itself, so that no key presses a button", () => {
    const { dialog } = setup();
    expect(PageElement.focused).toBe(dialog);
    expect([dialog.open, dialog.attributes.get("tabindex")]).toEqual([true, "-1"]);
  });

  it("goes back to the city with its button and with Escape", () => {
    const { dialog, onBack } = setup();
    pressed(dialog, "Back to the city").fire("click");
    expect(onBack).toHaveBeenCalledOnce();
    // The one who opened it closes it.
    expect(dialog.fire("cancel").prevented).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("stays when the browser closes it by itself, and goes when the game closes it", () => {
    const { dialog, screen } = setup();
    dialog.close();
    dialog.fire("close");
    expect(dialog.open).toBe(true);
    screen.close();
    dialog.fire("close");
    expect(dialog.open).toBe(false);
  });

  it("shows the best times, or that there is none", () => {
    expect(textOf(one(classed(setup().dialog, "race-times")))).toBe("No time yet.");
    const times = [
      { place: 1, name: "Žofie 🏁", seconds: 250.1 },
      { place: 2, name: "小明", seconds: 260 },
      // Nobody typed a name.
      { place: 2, name: "", seconds: 260 },
    ];
    const { dialog } = setup(undefined, times);
    expect(tagged(dialog, "li").map(textOf)).toEqual(["Žofie 🏁<250.1>", "小明<260>", "–<260>"]);
    // Equal times share a place.
    expect(tagged(dialog, "li").map((row) => row.attributes.get("value"))).toEqual(["1", "2", "2"]);
  });

  it("can be told about the window before it opens", () => {
    const { screen, parent } = setup();
    screen.remove();
    const later = createStartScreen(parent as unknown as HTMLElement, {
      ...{ keyNames: { red: String, blue: String }, problem: () => "small", times: () => [] },
      ...{ clock: String, onStart: vi.fn(), onBack: vi.fn() },
    });
    later.refresh();
    expect(parent.children[0]?.children).toEqual([]);
  });

  it("goes off the page, and does not listen to the language any more", () => {
    const { parent, dialog, screen } = setup();
    screen.remove();
    expect(parent.children).toEqual([]);
    setLanguage({ language: "de", start: en, numbers: words("de") });
    expect(textOf(one(tagged(dialog, "h2")))).toBe("City race for two");
  });
});
