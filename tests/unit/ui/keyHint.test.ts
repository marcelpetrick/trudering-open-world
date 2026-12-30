// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079, A-82: the short line with the most important keys, the first time in each state.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveKeys } from "../../../src/input/keyStore";
import { KEY_ROWS } from "../../../src/ui/controls";
import { FIRST_KEYS, KEYS_SEEN, KEY_HINT_MS, createKeyHint } from "../../../src/ui/keyHint";
import { TestElement, all, textOf } from "./testDom";

const WALK = "WASD walk · Shift run · drag to look · F car";
const CAR = "W/S drive · A/D steer · Space handbrake · F leave";
const FLY = "WASD fly · Space up · C down · V land";

function setup({ stored = "", blocked = false, touch = false } = {}) {
  const added: TestElement[] = [];
  const values = new Map(stored ? [[KEYS_SEEN, stored]] : []);
  const listeners = new Map<string, (event: { code: string }) => void>();
  const footer = {
    ownerDocument: {
      createElement: (tag: string) => new TestElement(tag),
      defaultView: {
        addEventListener: (type: string, listener: (event: { code: string }) => void) =>
          listeners.set(type, listener),
      },
    },
    before: (element: TestElement) => added.push(element),
  };
  const state = { touch };
  const hint = createKeyHint(footer as unknown as HTMLElement, {
    storage: () => {
      if (blocked) throw new Error("blocked");
      return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
      };
    },
    touch: () => state.touch,
  });
  const [element] = added as [TestElement];
  return {
    ...{ hint, element, values, state },
    press: (...codes: string[]) => {
      for (const code of codes) listeners.get("keydown")?.({ code });
    },
    /** What the player sees; undefined when the line is gone. */
    seen: () => (element.className === "gone" ? undefined : textOf(element)),
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the first keys of a state", () => {
  it("are entries of the key line of that state, so they always have a key that works", () => {
    for (const mode of ["walk", "car", "fly"] as const) {
      const line = KEY_ROWS.flatMap((row) => row.hud?.[mode] ?? []);
      expect(line).toEqual(expect.arrayContaining([...FIRST_KEYS[mode]]));
    }
  });
});

describe("createKeyHint", () => {
  it("waits for the start of the game, then shows the keys as key caps, not for screen readers", () => {
    const { hint, element, seen } = setup();
    expect(element.attributes.get("id")).toBe("key-hint");
    expect(element.attributes.get("aria-hidden")).toBe("true");
    hint.mode("walk");
    expect(seen()).toBeUndefined();
    hint.start();
    expect(seen()).toBe(WALK);
    expect(all(element, "kbd").map(textOf)).toEqual(["WASD", "Shift", "F"]);
  });

  it("goes after 10 s", () => {
    const { hint, seen } = setup();
    hint.mode("walk");
    hint.start();
    vi.advanceTimersByTime(KEY_HINT_MS - 1);
    expect(seen()).toBe(WALK);
    vi.advanceTimersByTime(1);
    expect(seen()).toBeUndefined();
    expect(KEY_HINT_MS).toBe(10_000);
  });

  it("goes when the keys were used; the last one, which ends the state, does not count", () => {
    const { hint, seen, press } = setup();
    hint.start();
    hint.mode("car");
    expect(seen()).toBe(CAR);
    press("KeyW", "KeyK", "ArrowLeft");
    expect(seen()).toBe(CAR);
    press("Space");
    expect(seen()).toBeUndefined();
    // Later keys and the old timer change nothing.
    press("Space");
    vi.advanceTimersByTime(KEY_HINT_MS);
    expect(seen()).toBeUndefined();
  });

  it("waits for the keys of now, which the player may have changed (REQ-106)", () => {
    saveKeys({ alone: { back: ["KeyK"], handbrake: ["Digit1"] } });
    const { hint, seen, press } = setup();
    hint.start();
    hint.mode("car");
    expect(seen()).toBe("W/K drive · A/D steer · 1 handbrake · F leave");
    press("KeyS", "KeyA", "Space", "KeyK");
    expect(seen()).toBeDefined();
    press("Digit1");
    expect(seen()).toBeUndefined();
    saveKeys({});
  });

  it("shows each state once, and the new state in place of the old one with a time of its own", () => {
    const { hint, seen, values } = setup();
    hint.start();
    hint.mode("walk");
    vi.advanceTimersByTime(8000);
    hint.mode("car");
    expect(seen()).toBe(CAR);
    vi.advanceTimersByTime(8000);
    // The same state again is no new one.
    hint.mode("car");
    expect(seen()).toBe(CAR);
    hint.mode("walk");
    expect(seen()).toBeUndefined();
    hint.mode("fly");
    expect(seen()).toBe(FLY);
    // The pogo stick and a house have no line.
    hint.mode(undefined);
    expect(seen()).toBeUndefined();
    expect(values.get(KEYS_SEEN)).toBe("walk car fly");
  });

  it("stays away from a player who has seen it on an earlier visit", () => {
    const { hint, seen, values } = setup({ stored: "walk 🚗" });
    hint.start();
    hint.mode("walk");
    expect(seen()).toBeUndefined();
    hint.mode("car");
    expect(seen()).toBe(CAR);
    expect(values.get(KEYS_SEEN)).toBe("walk 🚗 car");
  });

  it("works without a storage", () => {
    const { hint, seen } = setup({ blocked: true });
    hint.start();
    hint.mode("walk");
    expect(seen()).toBe(WALK);
    hint.mode("car");
    hint.mode("walk");
    expect(seen()).toBeUndefined();
  });

  it("shows nothing on a touch screen, and does not count that as seen", () => {
    const { hint, seen, values, state } = setup({ touch: true });
    hint.start();
    hint.mode("walk");
    expect(seen()).toBeUndefined();
    expect(values.size).toBe(0);
    state.touch = false;
    hint.mode("car");
    hint.mode("walk");
    expect(seen()).toBe(WALK);
  });
});
