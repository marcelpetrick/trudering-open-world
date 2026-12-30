// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the end of the city race: who won, the names of those who finished, and the best times.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RaceLine, TimeRow } from "../../../../../src/modes/cityRace/view/contract";
import {
  createResultScreen,
  outcomeOf,
  SETTLE_MS,
  type Outcome,
} from "../../../../../src/modes/cityRace/view/resultScreen";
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

/** The lines as the rules give them: the best first, and at the end who gave up. */
function linesOf(red?: number, blue?: number): RaceLine[] {
  const times = [red, blue].map((seconds, racer) => ({ racer, seconds }));
  return times
    .map(({ racer, seconds }) => ({
      ...{ racer, seconds },
      place:
        seconds === undefined
          ? undefined
          : 1 + times.filter((other) => (other.seconds ?? Infinity) < seconds).length,
    }))
    .toSorted((a, b) => (a.place ?? 9) - (b.place ?? 9));
}
/** Twelve visible characters, as src/modes/cityRace/name.ts has them. */
const cutName = (text: string) =>
  Array.from(new Intl.Segmenter("en").segment(text), ({ segment }) => segment)
    .slice(0, 12)
    .join("");

function setup(lines = linesOf(260.5, 262)) {
  const parent = new PageElement("div");
  const [onAgain, onBack] = [vi.fn(), vi.fn()];
  let rows: TimeRow[] = [{ place: 1, name: "Ann", seconds: 250 }];
  const onName = vi.fn((name: string, seconds: number) => {
    if (name === "slow") return;
    rows = [...rows, { place: 0, name, seconds }]
      .toSorted((a, b) => a.seconds - b.seconds)
      .map((row, _index, all) => ({
        ...row,
        place: 1 + all.filter((other) => other.seconds < row.seconds).length,
      }));
  });
  const storage = { works: true };
  const screen = createResultScreen(parent as unknown as HTMLElement, {
    ...{
      stored: () => storage.works,
      times: () => rows,
      clock: (seconds) => `<${seconds}>`,
      cutName,
    },
    ...{ onName, onAgain, onBack },
  });
  const dialog = one(tagged(parent, "dialog"));
  screen.open(lines);
  const forms = () => tagged(dialog, "form");
  const inputs = () => tagged(dialog, "input");
  const input = (at: number) => inputs()[at] as PageElement;
  const type = (at: number, value: string) => {
    input(at).value = value;
    input(at).fire("input", { isComposing: false });
  };
  const save = (at: number) => (forms()[at] as PageElement).fire("submit");
  const all = { parent, screen, dialog, storage, onAgain, onBack, onName };
  return { ...all, forms, inputs, input, type, save };
}

describe("the result", () => {
  it.each<[Outcome, RaceLine[], string]>([
    ["red", linesOf(1, 2), "Red wins!"],
    ["blue", linesOf(3, 2), "Blue wins!"],
    ["blue", linesOf(undefined, 2), "Blue wins!"],
    ["draw", linesOf(1, 1), "A draw!"],
    ["nobody", linesOf(), "Nobody finished."],
  ])("%s", (outcome, lines, text) => {
    expect(outcomeOf(lines)).toBe(outcome);
    const { dialog } = setup(lines);
    const line = one(classed(dialog, "race-outcome"));
    expect(textOf(line)).toBe(text);
    expect(line.attributes.get("data-outcome")).toBe(outcome);
  });

  it("has the time of each racer, and no time for one who gave up", () => {
    const { dialog, forms } = setup(linesOf(260.5));
    const [red, blue] = classed(dialog, "race-one") as [PageElement, PageElement];
    expect(textOf(red)).toMatch(/^Red<260.5>/);
    expect(textOf(blue)).toBe("Bluegave up");
    // Only who finished has a name to give.
    expect(forms()).toHaveLength(1);
  });
});

describe("the names", () => {
  it.each([
    ["Ann", "Ann"],
    ["Maximilian Müller", "Maximilian M"],
    ["Žo\u0308e Šš Čč Ćć Đđ", "Žo\u0308e Šš Čč Ćć"],
    ["👩‍👩‍👧‍👦".repeat(13), "👩‍👩‍👧‍👦".repeat(12)],
    ["一二三四五六七八九十甲乙丙丁", "一二三四五六七八九十甲乙"],
  ])("%s is kept as %s: twelve visible characters", (typed, kept) => {
    const { type, input } = setup();
    type(0, typed);
    expect(input(0).value).toBe(kept);
  });

  it("are not cut while an input method composes a character", () => {
    const { input } = setup();
    const typed = "yi er san si wu liu";
    input(0).value = typed;
    input(0).fire("input", { isComposing: true });
    expect(input(0).value).toBe(typed);
    input(0).fire("compositionend");
    expect(input(0).value).toBe("yi er san si");
  });

  it("go out one by one; the list shows the new time, and the next field is ready", () => {
    const { dialog, type, save, input, inputs, onName } = setup();
    type(0, " Zoë ");
    expect(save(0).prevented).toBe(true);
    expect(onName.mock.calls).toEqual([["Zoë", 260.5, "red"]]);
    expect(input(0).disabled).toBe(true);
    expect(textOf(one(classed(dialog, "race-saved")))).toBe("Saved");
    expect(tagged(dialog, "li").map(textOf)).toEqual(["Ann<250>", "Zoë<260.5>"]);
    const marks = () => tagged(dialog, "li").map((row) => row.attributes.get("aria-current") ?? "");
    expect(marks()).toEqual(["", "true"]);
    expect(PageElement.focused).toBe(input(1));
    // Without a name the time still counts, and no word of one language goes into the list.
    type(1, "  ");
    save(1);
    expect(onName.mock.lastCall).toEqual(["", 262, "blue"]);
    expect(tagged(dialog, "li").map(textOf)[2]).toBe("–<262>");
    expect(marks()).toEqual(["", "true", "true"]);
    expect(inputs().every(({ disabled }) => disabled)).toBe(true);
    // No button has the focus: Enter is still down.
    expect(PageElement.focused).toBe(dialog);
    save(1);
    expect(onName).toHaveBeenCalledTimes(2);
  });

  it("say so when the browser does not keep them, until it does", () => {
    const { dialog, type, save, storage } = setup();
    const said = () => classed(dialog, "race-saved").map(textOf);
    storage.works = false;
    type(0, "Zoë");
    save(0);
    expect(said()).toEqual([TEXTS.en.results.notKept]);
    // Both times go out together, as soon as the storage takes them.
    storage.works = true;
    save(1);
    expect(said()).toEqual(["Saved", "Saved"]);
  });

  it("mark the new ones of equal times, which share a place", () => {
    const { dialog, type, save } = setup(linesOf(250, 250));
    const rows = () =>
      tagged(dialog, "li").map((row) => [
        ...[textOf(row), row.attributes.get("value"), row.attributes.has("aria-current")],
      ]);
    type(1, "Bo");
    save(1);
    expect(rows()).toEqual([
      ["Ann<250>", "1", false],
      ["Bo<250>", "1", true],
    ]);
    type(0, "Zoë");
    save(0);
    expect(rows()).toEqual([
      ["Ann<250>", "1", false],
      ["Bo<250>", "1", true],
      ["Zoë<250>", "1", true],
    ]);
  });

  it("mark no row for a time that is not among the best", () => {
    const { dialog, type, save } = setup();
    type(0, "slow");
    save(0);
    expect(tagged(dialog, "li").some((row) => row.attributes.has("aria-current"))).toBe(false);
  });

  it("wait a moment for the focus, so that the last keys of the race do not land in them", () => {
    const { dialog, input } = setup();
    expect(PageElement.focused).toBe(dialog);
    vi.advanceTimersByTime(SETTLE_MS - 1);
    expect(PageElement.focused).toBe(dialog);
    vi.advanceTimersByTime(1);
    expect(PageElement.focused).toBe(input(0));
  });

  it("do not take the focus from somebody who works already, or when nobody finished", () => {
    const { input } = setup();
    input(1).focus();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(PageElement.focused).toBe(input(1));
    const none = setup(linesOf());
    vi.advanceTimersByTime(SETTLE_MS);
    expect(PageElement.focused).toBe(none.dialog);
  });

  it("ignore a key that is held since the race, and keep all keys from the game", () => {
    const { input } = setup();
    expect(input(0).fire("keydown", { repeat: true })).toEqual({ prevented: true, stopped: true });
    expect(input(0).fire("keydown", { repeat: false })).toEqual({
      ...{ prevented: false, stopped: true },
    });
    // From now on a held key writes again.
    expect(input(0).fire("keydown", { repeat: true }).prevented).toBe(false);
  });
});

describe("the way on", () => {
  it.each(["Race again", "Back to the city"])("%s first keeps each time, typed or not", (text) => {
    const { dialog, type, onName, onAgain, onBack } = setup();
    type(1, "Bo");
    pressed(dialog, text).fire("click");
    expect(onName.mock.calls).toEqual([
      ["", 260.5, "red"],
      ["Bo", 262, "blue"],
    ]);
    expect([onAgain.mock.calls.length, onBack.mock.calls.length]).toEqual(
      text === "Race again" ? [1, 0] : [0, 1],
    );
  });

  it("does not leave by Escape, which is still the pause for the hands", () => {
    const { dialog, onBack } = setup();
    expect(dialog.fire("cancel").prevented).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("keeps the typed names in another language", () => {
    const { dialog, type, input, save } = setup();
    type(0, "Zoë");
    save(0);
    type(1, "Bo");
    setLanguage({ language: "zh", start: en, numbers: words("zh") });
    expect(textOf(one(tagged(dialog, "h2")))).toBe(TEXTS.zh.results.title);
    expect([input(0).value, input(0).disabled, input(1).value, input(1).disabled]).toEqual([
      ...["Zoë", true, "Bo", false],
    ]);
  });

  it("begins anew with the next race, and does not touch the focus after it is closed", () => {
    const { screen, type, save, input, dialog } = setup();
    type(0, "Zoë");
    save(0);
    screen.close();
    screen.open(linesOf(9, 9));
    expect([input(0).value, input(0).disabled]).toEqual(["", false]);
    expect(classed(dialog, "race-saved")).toEqual([]);
    screen.close();
    PageElement.focused = undefined;
    vi.advanceTimersByTime(SETTLE_MS);
    expect(PageElement.focused).toBeUndefined();
    screen.remove();
  });
});
