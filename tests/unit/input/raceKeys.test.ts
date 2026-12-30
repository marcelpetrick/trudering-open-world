// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, REQ-106: red and blue at one keyboard: each key goes to its racer once, and the page gets none.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRaceKeys, resume, steer } from "../../../src/input/raceKeys";
import { openKeys } from "../../../src/input/keyStore";
import { keyPage } from "./keyPage";

class Field {
  readonly tag = "input";
}
class Button {
  readonly tag = "button";
}
beforeEach(async () => {
  await openKeys(keyPage());
  vi.stubGlobal("HTMLInputElement", Field);
  vi.stubGlobal("HTMLButtonElement", Button);
});
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const document = Object.assign(new EventTarget(), { hidden: false });
  const page = Object.assign(new EventTarget(), { document });
  const [key, pause, lost] = [vi.fn(), vi.fn(() => true), vi.fn()];
  const keys = createRaceKeys(page as unknown as Window, { key, pause, lost });
  /** What the rest of the page hears. */
  const heard = vi.fn();
  page.addEventListener("keydown", heard);
  const send = (type: string, code: string, more: object = {}) => {
    const event = new Event(type, { cancelable: true });
    const { target, ...rest } = more as { target?: object };
    Object.assign(event, { code, repeat: false, ...rest });
    if (target) Object.defineProperty(event, "target", { value: target });
    page.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return {
    ...{ keys, key, pause, lost, heard, page, document },
    down: (code: string, more?: object) => send("keydown", code, more),
    up: (code: string) => send("keyup", code),
  };
}

describe("the keys of the race", () => {
  it("go to red and blue, each of them alone, and never to the page", () => {
    const { keys, key, down, up, heard } = setup();
    expect([down("KeyW"), down("ArrowUp"), down("ArrowLeft")]).toEqual([true, true, true]);
    expect(key.mock.calls).toEqual([
      ["red", "forward", true],
      ["blue", "forward", true],
      ["blue", "left", true],
    ]);
    expect([keys.held("red"), keys.held("blue")]).toEqual([["forward"], ["forward", "left"]]);
    up("ArrowUp");
    expect(key).toHaveBeenLastCalledWith("blue", "forward", false);
    expect([keys.held("red"), keys.held("blue")]).toEqual([["forward"], ["left"]]);
    expect(heard).not.toHaveBeenCalled();
  });

  it("count once while they repeat, and the page does not scroll", () => {
    const { key, down, up } = setup();
    down("Space");
    expect([down("Space", { repeat: true }), down("Space")]).toEqual([true, true]);
    expect(key).toHaveBeenCalledOnce();
    // Its press was before the race had the keys.
    up("KeyA");
    expect(key).toHaveBeenCalledOnce();
  });

  it("let no other key into the game but that of the sound, and leave the browser its own", () => {
    const { key, down, heard } = setup();
    expect(down("KeyP")).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    down("KeyU");
    expect(heard).toHaveBeenCalledOnce();
    // Ctrl and Alt with another key are for the browser, as Ctrl+R; the system has its own key.
    for (const with_ of ["ctrlKey", "metaKey", "altKey"])
      for (const code of ["KeyR", "KeyU"]) expect(down(code, { [with_]: true })).toBe(false);
    expect(down("KeyW", { metaKey: true })).toBe(false);
    expect(heard).toHaveBeenCalledTimes(8);
    expect(key).not.toHaveBeenCalled();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Alt", { altKey: true }],
    ["AltGr, which Windows sends as both", { ctrlKey: true, altKey: true }],
  ])("count while somebody holds %s, and the browser gets none of them", (_, held) => {
    const { keys, key, down, up, heard } = setup();
    const pressed = ["KeyS", "KeyA", "Space", "ArrowLeft"].map((code) => down(code, held));
    expect(pressed).toEqual([true, true, true, true]);
    expect(key.mock.calls).toEqual([
      ["red", "back", true],
      ["red", "left", true],
      ["red", "handbrake", true],
      ["blue", "left", true],
    ]);
    // A keyboard repeats the last key only, with Ctrl and then without it.
    expect([
      down("ArrowLeft", { ...held, repeat: true }),
      down("ArrowLeft", { repeat: true }),
    ]).toEqual([true, true]);
    expect(key).toHaveBeenCalledTimes(4);
    expect(keys.held("red")).toEqual(["back", "left", "handbrake"]);
    up("KeyS");
    expect(key).toHaveBeenLastCalledWith("red", "back", false);
    expect(heard).not.toHaveBeenCalled();
  });

  it("work after the system key goes up: a key that is still down then counts", () => {
    const { keys, key, down, up } = setup();
    down("KeyS", { metaKey: true });
    down("KeyD", { metaKey: true });
    // It goes up before the system key does.
    up("KeyD");
    expect(key).not.toHaveBeenCalled();
    expect(down("KeyS", { repeat: true })).toBe(true);
    expect(key.mock.calls).toEqual([["red", "back", true]]);
    down("KeyS", { repeat: true });
    down("KeyD", { repeat: true });
    expect([key.mock.calls.length, keys.held("red")]).toEqual([1, ["back"]]);
    up("KeyS");
    expect(key).toHaveBeenLastCalledWith("red", "back", false);
    // Its next repeat is none of a press that got lost.
    down("KeyS", { repeat: true });
    expect(key).toHaveBeenCalledTimes(2);
  });

  it("go up with the system key: macOS does not tell when somebody lets go of them then", () => {
    const { keys, key, down } = setup();
    down("KeyW");
    down("KeyF");
    down("ArrowUp");
    down("MetaLeft", { metaKey: true });
    expect([keys.held("red"), keys.held("blue")]).toEqual([[], []]);
    expect(key.mock.calls.slice(3)).toEqual([
      ["red", "forward", false],
      ["red", "enter", false],
      ["blue", "forward", false],
    ]);
    // What is still down counts again with its next repeat, but nobody gets in or out twice.
    down("KeyW", { repeat: true });
    down("KeyF", { repeat: true });
    expect(key.mock.calls.slice(6)).toEqual([["red", "forward", true]]);
  });

  it("do not count from before the window lost the focus", () => {
    const { key, down, page } = setup();
    down("KeyS", { metaKey: true });
    page.dispatchEvent(new Event("blur"));
    down("KeyS", { repeat: true });
    expect(key).not.toHaveBeenCalled();
  });

  it("are letters in a text field, and press the button that has the focus", () => {
    const { key, down } = setup();
    expect(down("KeyW", { target: new Field() })).toBe(false);
    expect([
      down("Enter", { target: new Button() }),
      down("Space", { target: new Button() }),
    ]).toEqual([false, false]);
    expect(key).not.toHaveBeenCalled();
    down("KeyW", { target: new Button() });
    expect(key).toHaveBeenCalledOnce();
  });
});

describe("Esc", () => {
  it("is the pause; a repeat does nothing, and without a race it stays with the page", () => {
    const { pause, down, heard } = setup();
    expect(down("Escape")).toBe(true);
    expect(down("Escape", { repeat: true })).toBe(true);
    expect([pause.mock.calls.length, heard.mock.calls.length]).toEqual([1, 0]);
    pause.mockReturnValue(false);
    expect(down("Escape")).toBe(false);
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe("the end", () => {
  it("lets go of every key when the window loses the focus or is hidden", () => {
    const { keys, key, lost, down, page, document } = setup();
    down("KeyW");
    down("ArrowUp");
    page.dispatchEvent(new Event("blur"));
    expect(key.mock.calls.slice(2)).toEqual([
      ["red", "forward", false],
      ["blue", "forward", false],
    ]);
    expect([keys.held("red"), lost.mock.calls.length]).toEqual([[], 1]);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(lost).toHaveBeenCalledOnce();
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(lost).toHaveBeenCalledTimes(2);
  });

  it("gives the page its keys again", () => {
    const { keys, key, down, heard } = setup();
    keys.stop();
    expect(down("KeyW")).toBe(false);
    expect([key.mock.calls.length, heard.mock.calls.length]).toEqual([0, 1]);
  });
});

describe("the player of a racer", () => {
  it("runs with the key of the boost", () => {
    const act = vi.fn();
    steer({ act }, "boost", true);
    steer({ act }, "left", false);
    expect(act.mock.calls).toEqual([
      ["boost", true],
      ["run", true],
      ["left", false],
    ]);
  });

  it("goes on with what is held, but gets in, opens a door or fires only at a new press", () => {
    const act = vi.fn();
    resume({ act }, ["forward", "enter", "use", "fire"]);
    expect(act.mock.calls).toEqual([["forward", true]]);
  });
});
