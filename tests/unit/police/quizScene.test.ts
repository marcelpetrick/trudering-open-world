// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-100: the question after a catch with its real window: the right answer, the wrong one, an entry
// that is none, and an error in the middle of it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import { newCarSession } from "../../../src/car/session";
import { POUND, QUIZ } from "../../../src/police/quiz";
import { bringQuiz, SHOWS } from "../../../src/police/quizScene";
import type { Quiz } from "../../../src/police/scene";
import { sayMenu } from "../../../src/text/sayMenu";
import { flatGame } from "../game/flatGame";
import { gameOfOne } from "../game/players";
import { all, TestElement, textOf } from "../ui/testDom";

/** An element that knows what the window needs of a browser. */
class PageElement extends TestElement {
  value = "";
  disabled = false;
  open = false;
  readonly classes = new Set<string>();
  readonly classList = {
    add: (name: string) => this.classes.add(name),
    contains: (name: string) => this.classes.has(name),
  };
  readonly focus = vi.fn();
  readonly showModal = vi.fn(() => void (this.open = true));
  readonly close = vi.fn(() => void (this.open = false));
  querySelectorAll() {
    return [...all(this, "input"), ...all(this, "button")];
  }
}

class PageButton extends PageElement {}

function setup() {
  const body = new PageElement("body");
  const listeners = new Map<string, (event: object) => void>();
  const page = {
    document: {
      body,
      createElement: (tag: string) =>
        tag === "button" ? new PageButton(tag) : new PageElement(tag),
    },
    addEventListener: (kind: string, listener: (event: object) => void) =>
      void listeners.set(kind, listener),
  };
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", page.document);
  vi.stubGlobal("HTMLButtonElement", PageButton);
  const game = flatGame({}, { mode: { ground: "car", flying: false } });
  const now = { ticks: 1000 };
  const load = { drawn: 5 };
  const detach = vi.fn();
  let quiz: Quiz | undefined;
  const settled = vi.fn(() => Promise.resolve());
  const go = vi.fn(() => {
    game.play.session = newCarSession(POUND);
  });
  const letGo = vi.fn();
  const add = vi.fn<Game["view"]["add"]>();
  bringQuiz(
    gameOfOne({
      ...{ ...game, letGo, wayHome: { go, settled }, frame: { now, load }, view: { add } },
      police: {
        attachQuiz(late: Quiz) {
          quiz = late;
          return detach;
        },
      },
    }),
    7,
    { a: 6, b: 7 },
  );
  if (!quiz) throw new Error("no question");
  const dialog = body.children[0] as PageElement;
  const input = () => all(dialog, "input")[0] as PageElement;
  const status = () => dialog.children[3]?.textContent;
  /** A key while the focus is on the window itself. */
  const press = (key: string, type = "keydown") => {
    const event = { key, type, target: dialog, stopPropagation: vi.fn(), preventDefault: vi.fn() };
    listeners.get(type)?.(event);
    return event;
  };
  const answer = (text: string) => {
    for (const key of text) press(key);
    press("Enter");
  };
  return {
    ...{
      ...game,
      quiz,
      dialog,
      input,
      status,
      press,
      answer,
      now,
      load,
      detach,
      settled,
      go,
      letGo,
    },
    ...{ body, listeners, seen: () => add.mock.lastCall?.[0].police?.quiz },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("REQ-100 the question after a catch", () => {
  it("opens with a line of the officer, lets go of the keys and stops the world", () => {
    const { quiz, dialog, letGo, input } = setup();
    expect([quiz.open, quiz.still]).toEqual([false, false]);
    quiz.ask();
    expect(letGo).toHaveBeenCalledOnce();
    expect([quiz.open, quiz.still, dialog.open]).toEqual([true, true, true]);
    const { title, lines, how } = sayMenu().quiz;
    expect(textOf(dialog)).toContain(title);
    expect(lines).toContain(dialog.children[1]?.textContent);
    expect(textOf(dialog)).toContain("6 × 7 =");
    expect(input().attributes.get("aria-label")).toBe(how({ a: 6, b: 7 }));
    expect(input().focus).toHaveBeenCalledOnce();
  });

  it("right: praise, and the player goes on where they are", async () => {
    const { quiz, answer, status, go, dialog, play } = setup();
    const { car } = play;
    quiz.ask();
    answer("42");
    expect(status()).toBe(sayMenu().quiz.right);
    await pass(SHOWS.praise - 1);
    expect(quiz.open).toBe(true);
    await pass(1);
    expect([quiz.open, quiz.still, dialog.open]).toEqual([false, false, false]);
    expect([quiz.away, quiz.impounded]).toEqual([false, false]);
    expect(go).not.toHaveBeenCalled();
    expect(play.car).toBe(car);
    // The next question is another one.
    quiz.ask();
    expect(textOf(dialog)).not.toContain("6 × 7 =");
  });

  it("wrong: shows the answer, sends the player home, and keeps the vehicle for 60 s", async () => {
    const { quiz, answer, status, input, go, now, load, press } = setup();
    quiz.ask();
    answer("41");
    expect(input().value).toBe("42");
    expect(status()).toBe(sayMenu().quiz.wrong({ a: 6, b: 7, result: 42, seconds: 60 }));
    // Too late for another try.
    answer("42");
    await pass(SHOWS.correction - 1);
    expect([go.mock.calls.length, quiz.still]).toEqual([0, true]);
    await pass(1);
    expect(go).toHaveBeenCalledOnce();
    // The world goes on, but the player still sees and does nothing.
    expect([quiz.open, quiz.still, quiz.away, quiz.impounded]).toEqual([true, false, true, true]);
    expect(press("w").stopPropagation).toHaveBeenCalledOnce();
    await pass(SHOWS.least + 100);
    expect(quiz.open).toBe(true);
    load.drawn += 2;
    await pass(50);
    expect(quiz.open).toBe(false);
    now.ticks = 1000 + QUIZ.impound * 60 - 1;
    expect(quiz.impounded).toBe(true);
    now.ticks += 1;
    expect([quiz.away, quiz.impounded]).toEqual([true, false]);
  });

  it("keeps the vehicle for the whole 60 s, also when the player takes another car (REQ-098)", async () => {
    const { quiz, answer, now, play } = setup();
    quiz.ask();
    answer("41");
    await pass(SHOWS.correction);
    play.session = newCarSession({ x: 22, z: 0, heading: 0 });
    expect([quiz.away, quiz.impounded]).toEqual([false, true]);
    now.ticks = 1000 + QUIZ.impound * 60 - 1;
    expect(quiz.impounded).toBe(true);
    now.ticks += 1;
    expect(quiz.impounded).toBe(false);
  });

  it("keeps the vehicle also from a player on a borrowed bicycle (REQ-101)", async () => {
    const { quiz, answer, play } = setup();
    quiz.ask();
    answer("41");
    await pass(SHOWS.correction);
    play.parked = play.session;
    play.session = newCarSession({ x: 5, z: 5, heading: 0 });
    expect([quiz.away, quiz.impounded]).toEqual([true, true]);
  });

  it("lets the player go on when the files at the start do not come", async () => {
    const { quiz, answer, load, settled } = setup();
    settled.mockReturnValue(new Promise(() => undefined));
    quiz.ask();
    answer("41");
    await pass(SHOWS.correction);
    load.drawn += 2;
    await pass(SHOWS.most - 1);
    expect(quiz.open).toBe(true);
    await pass(1);
    expect(quiz.open).toBe(false);
  });

  it.each(["", "Enter"])("asks again after an entry that is no number (%j)", async (extra) => {
    const { quiz, press, input, status, go } = setup();
    quiz.ask();
    input().value = extra;
    press("Enter");
    expect([status(), input().value]).toEqual([sayMenu().quiz.again, ""]);
    await pass(60_000);
    expect([quiz.still, go.mock.calls.length]).toEqual([true, 0]);
  });

  it("Esc does not close it, and no key reaches the game while it is open", () => {
    const { quiz, press, dialog, input } = setup();
    expect(press("g").stopPropagation).not.toHaveBeenCalled();
    quiz.ask();
    const escape = press("Escape");
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    expect(escape.stopPropagation).toHaveBeenCalledOnce();
    expect(press("g", "keyup").stopPropagation).toHaveBeenCalledOnce();
    // The back gesture of a phone closes it all the same: it opens again.
    dialog.open = false;
    dialog.listeners.get("close")?.();
    expect([dialog.open, quiz.open]).toEqual([true, true]);
    for (const key of ["4", "2", "0", "7"]) press(key);
    expect(input().value).toBe("420");
    press("Backspace");
    expect(input().value).toBe("42");
  });

  it("after the answer no key changes the entry, and the closed window stays closed", async () => {
    const { quiz, answer, press, dialog, input } = setup();
    quiz.ask();
    answer("42");
    press("Backspace");
    press("7");
    expect(input().value).toBe("42");
    await pass(SHOWS.praise);
    // The browser tells of the close a little later.
    dialog.listeners.get("close")?.();
    expect([dialog.open, dialog.showModal.mock.calls.length]).toEqual([false, 1]);
  });

  it("typed in the entry, Enter sends the form, and the next digit takes the hint away", () => {
    const { quiz, dialog, input, status, listeners, seen } = setup();
    quiz.ask();
    expect(seen()).toEqual({
      ...{ open: true, away: false, impounded: false, question: { a: 6, b: 7 } },
    });
    const form = all(dialog, "form")[0] as PageElement;
    const submit = form.listeners.get("submit") as unknown as (event: object) => void;
    const event = { preventDefault: vi.fn() };
    submit(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(status()).toBe(sayMenu().quiz.again);
    // The browser itself types into the entry.
    const key = { key: "4", type: "keydown", target: input(), stopPropagation: vi.fn() };
    listeners.get("keydown")?.(key);
    expect([key.stopPropagation.mock.calls.length, input().value]).toEqual([1, ""]);
    input().value = "42";
    input().listeners.get("input")?.();
    expect(status()).toBe("");
    // Enter on another button is a click on that button, and Ctrl+4 is for the browser.
    const other = { stopPropagation: vi.fn(), target: all(dialog, "button")[1], key: "Enter" };
    listeners.get("keydown")?.({ ...other, type: "keydown" });
    listeners.get("keydown")?.({ ...other, type: "keydown", key: "4", ctrlKey: true });
    expect([input().value, status()]).toEqual(["42", ""]);
    submit(event);
    expect(status()).toBe(sayMenu().quiz.right);
  });

  it("the number pad types, deletes and sends, and no keyboard of the system opens", () => {
    const { quiz, dialog, body, input, status } = setup();
    body.classes.add("touch-active");
    quiz.ask();
    expect(input().focus).not.toHaveBeenCalled();
    expect(input().attributes.get("inputmode")).toBe("none");
    const pad = dialog.children.at(-1) as PageElement;
    const tap = (name: string) =>
      pad.children.find(({ textContent }) => textContent === name)?.listeners.get("click")?.();
    expect(textOf(pad)).toBe("123456789⌫0✓");
    for (const key of ["4", "0", "⌫", "2", "✓"]) tap(key);
    expect(status()).toBe(sayMenu().quiz.right);
  });
});

describe("REQ-080, REQ-100 the player is never locked in", () => {
  it("an error ends the question, and the player is free", async () => {
    const { quiz, parts, press, detach, dialog, go } = setup();
    quiz.ask();
    parts.breakNext("question");
    press("4");
    expect([quiz.open, quiz.still, dialog.open]).toEqual([false, false, false]);
    expect(detach).toHaveBeenCalledOnce();
    await pass(60_000);
    expect(go).not.toHaveBeenCalled();
  });

  it("an error on the way home opens the window too", async () => {
    const { quiz, answer, go, dialog } = setup();
    go.mockImplementation(() => {
      throw new Error("broken");
    });
    quiz.ask();
    answer("41");
    await pass(SHOWS.correction);
    expect([quiz.open, dialog.open]).toEqual([false, false]);
  });

  it("the way home of an older question does not close a new one", async () => {
    const { quiz, answer, listeners, load, go } = setup();
    quiz.ask();
    answer("41");
    await pass(SHOWS.correction);
    expect(go).toHaveBeenCalledOnce();
    // The graphics card is lost on the way, and the police catch the player again at once.
    listeners.get("webglcontextlost")?.({});
    quiz.ask();
    load.drawn += 2;
    await pass(SHOWS.most);
    expect([quiz.open, quiz.still]).toEqual([true, true]);
  });

  it("asked again while it is open, it shows the new question in the same window", () => {
    const { quiz, dialog, press, input } = setup();
    quiz.ask();
    press("4");
    quiz.ask();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    expect(textOf(dialog)).not.toContain("6 × 7 =");
    expect([quiz.open, input().value]).toEqual([true, ""]);
  });

  it("a lost graphics card ends it, and the old answer does nothing any more", async () => {
    const { quiz, answer, listeners, go } = setup();
    listeners.get("webglcontextlost")?.({});
    quiz.ask();
    answer("41");
    listeners.get("webglcontextlost")?.({});
    expect(quiz.open).toBe(false);
    await pass(60_000);
    expect(go).not.toHaveBeenCalled();
    quiz.ask();
    expect(quiz.open).toBe(true);
  });
});
