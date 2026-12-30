// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: the actions with their keys in the three sets, and the choices of the player on top.
import { describe, expect, it } from "vitest";
import { ACTION_IDS, SEATS, rowOf } from "../../../src/game/actionTable";
import {
  PLACES,
  SETS,
  STANDARD_KEYS,
  createKeys,
  fixedKeys,
  mayChoose,
  meet,
  placesOf,
  type OwnId,
  type Place,
  type SetId,
} from "../../../src/input/keyTable";

const { keysOf, actionOf, rowAt, tapAt } = STANDARD_KEYS;
const place = (set: SetId, id: OwnId) =>
  PLACES.find((one) => one.set === set && one.id === id) as Place;

describe("the standard keys (REQ-106)", () => {
  it("are for a player alone those of the table of the game, with each way for itself", () => {
    expect(placesOf("alone").map(({ id }) => id)).toEqual([
      ...["forward", "back", "call", "left", "right", "run", "boost", "faster", "lookBack"],
      ...["jump", "handbrake", "climb", "repair", "honk", "fire", "drop", "load", "enter"],
      ...["pogo", "picnic", "use", "paint", "sink", "fly"],
    ]);
    expect(keysOf("alone", "forward")).toEqual(["KeyW", "ArrowUp"]);
    expect(keysOf("alone", "back")).toEqual(["KeyS", "ArrowDown"]);
    expect(keysOf("alone", "left")).toEqual(["KeyA", "ArrowLeft"]);
    expect(keysOf("alone", "right")).toEqual(["KeyD", "ArrowRight"]);
    expect(keysOf("alone", "lookBack")).toEqual(["KeyQ"]);
    expect(keysOf("alone", "enter")).toEqual(["KeyF", "Enter", "NumpadEnter"]);
    expect(keysOf("alone", "giveUp")).toEqual([]);
  });

  it("do in each seat what the table of the game says", () => {
    const codes = new Set(ACTION_IDS.flatMap((id) => rowOf(id).codes));
    for (const seat of SEATS)
      for (const code of codes) {
        const row = ACTION_IDS.find((id) => {
          const { press, seats, codes } = rowOf(id);
          return !/tap|menu/.test(press) && codes.includes(code) && seats.includes(seat);
        });
        expect(rowAt(code, seat), `${code} ${seat}`).toBe(row);
      }
    expect([tapAt("KeyS"), tapAt("ArrowDown"), tapAt("KeyF")]).toEqual([
      ...["call", undefined, undefined],
    ]);
  });

  it("are for the race those of the design, 5.1", () => {
    const keys = (set: SetId) => placesOf(set).map(({ id }) => [id, ...keysOf(set, id)].join(" "));
    expect(keys("red")).toEqual([
      ...["forward KeyW", "back KeyS", "left KeyA", "right KeyD", "boost KeyQ"],
      ...["handbrake Space", "fire KeyT", "enter KeyF", "use KeyE", "giveUp KeyX"],
    ]);
    expect(keys("blue")).toEqual([
      ...["forward ArrowUp", "back ArrowDown", "left ArrowLeft", "right ArrowRight", "boost Slash"],
      ...["handbrake ShiftRight", "fire Comma", "enter Enter", "use Backspace", "giveUp Period"],
    ]);
  });

  it("have some that stay: the menus, the sound and Esc", () => {
    expect([...fixedKeys("alone")]).toEqual([
      ...[
        ["KeyG", "vehicles"],
        ["KeyU", "sound"],
        ["KeyM", "map"],
        ["KeyH", "help"],
      ],
      ...[
        ["KeyI", "about"],
        ["KeyO", "options"],
        ["KeyL", "news"],
        ["KeyN", "minimap"],
      ],
      ["Escape", "close"],
    ]);
    expect([...fixedKeys("red")]).toEqual([
      ["Escape", "pause"],
      ["KeyU", "sound"],
    ]);
    expect(fixedKeys("blue")).toBe(fixedKeys("red"));
    expect(keysOf("alone", "help")).toEqual(["KeyH"]);
    expect(keysOf("blue", "pause")).toEqual(["Escape"]);
    expect(actionOf("alone", "KeyO")).toBe("options");
    expect(actionOf("red", "KeyO")).toBeUndefined();
  });

  it("say what a key does, for a player alone by the seat", () => {
    expect(actionOf("alone", "Space", "hatchback")).toBe("handbrake");
    expect(actionOf("alone", "Space", "fly")).toBe("climb");
    expect(actionOf("alone", "Space", "walk")).toBeUndefined();
    expect(actionOf("alone", "Space")).toBe("jump");
    // S held walks back; the short tap is another matter.
    expect(actionOf("alone", "KeyS", "walk")).toBe("back");
    expect(actionOf("red", "KeyQ")).toBe("boost");
    expect(actionOf("blue", "KeyQ")).toBeUndefined();
    expect(actionOf("blue", "Slash")).toBe("boost");
  });

  it("clash nowhere, and all of them may be chosen", () => {
    for (const one of PLACES) {
      expect(one.standard.length, one.id).toBeGreaterThan(0);
      expect(STANDARD_KEYS.at(one)).toEqual(one.standard);
      for (const code of one.standard) {
        expect(mayChoose(code), code).toBe(true);
        expect(fixedKeys(one.set).has(code), code).toBe(false);
      }
    }
  });
});

describe("two actions meet (REQ-106)", () => {
  it("when they work in the same seat", () => {
    expect(meet(place("alone", "handbrake"), place("alone", "jump"))).toBe(false);
    expect(meet(place("alone", "handbrake"), place("alone", "boost"))).toBe(true);
    const back = place("alone", "back");
    expect(meet(back, back)).toBe(false);
  });
  it("but a short tap does not meet a key that is held", () => {
    const call = place("alone", "call");
    expect(meet(call, place("alone", "back"))).toBe(false);
    expect(meet(place("alone", "run"), call)).toBe(false);
    expect(meet(call, place("alone", "enter"))).toBe(true);
    expect(meet(call, place("alone", "fire"))).toBe(false);
  });
  it("when they belong to the racers, but never across the race and the game alone", () => {
    expect(meet(place("red", "boost"), place("blue", "use"))).toBe(true);
    expect(meet(place("red", "boost"), place("red", "use"))).toBe(true);
    expect(meet(place("red", "boost"), place("alone", "boost"))).toBe(false);
    expect(meet(place("alone", "boost"), place("blue", "boost"))).toBe(false);
  });
});

describe("the keys that a player may choose (REQ-106)", () => {
  it.each([
    ...["KeyA", "Digit0", "Numpad5", "NumpadEnter", "Slash", "IntlBackslash", "ShiftRight"],
    ...["Backspace", "PageUp", "Insert"],
  ])("%s may be one", (code) => {
    expect(mayChoose(code)).toBe(true);
  });
  it.each([
    ...["F1", "F5", "F12", "Tab", "AltLeft", "AltRight", "ControlLeft", "MetaLeft", "CapsLock"],
    ...["Escape", "Delete", "NumLock", "ContextMenu", "", "Unidentified", "XKeyA"],
  ])("%s may not", (code) => {
    expect(mayChoose(code)).toBe(false);
  });
});

describe("the choices of the player (REQ-106)", () => {
  it("lie on top of the standard of their set only", () => {
    const keys = createKeys({ alone: { honk: ["KeyK"] }, red: { boost: ["Digit1"] } });
    expect(keys.keysOf("alone", "honk")).toEqual(["KeyK"]);
    expect([keys.rowAt("KeyK", "tank"), keys.rowAt("KeyB", "tank")]).toEqual(["honk", undefined]);
    expect([keys.actionOf("red", "Digit1"), keys.actionOf("red", "KeyQ")]).toEqual([
      ...["boost", undefined],
    ]);
    expect(keys.keysOf("alone", "boost")).toEqual(["ShiftLeft", "ShiftRight"]);
    expect(keys.own.red).toEqual({ boost: ["Digit1"] });
  });

  it("win over a standard key, which then has no key where the two meet", () => {
    const keys = createKeys({ alone: { honk: ["KeyT", "KeyR"] }, blue: { use: ["KeyE"] } });
    expect(keys.keysOf("alone", "honk")).toEqual(["KeyT", "KeyR"]);
    expect(keys.keysOf("alone", "fire")).toEqual([]);
    expect(keys.keysOf("alone", "repair")).toEqual([]);
    expect(keys.keysOf("alone", "enter")).toEqual(["KeyF", "Enter", "NumpadEnter"]);
    expect(keys.keysOf("red", "use")).toEqual([]);
    // One player alone may use a key that a racer uses too.
    expect(keys.keysOf("alone", "use")).toEqual(["KeyE"]);
  });

  it("win over the keys of the gun in the race, which a stored choice may have had before", () => {
    const keys = createKeys({ red: { boost: ["Comma"] }, blue: { handbrake: ["KeyT"] } });
    expect([keys.actionOf("red", "Comma"), keys.actionOf("blue", "KeyT")]).toEqual([
      ...["boost", "handbrake"],
    ]);
    expect([keys.keysOf("red", "fire"), keys.keysOf("blue", "fire")]).toEqual([[], []]);
    // The key of a player alone stays.
    expect(keys.keysOf("alone", "fire")).toEqual(["KeyT"]);
  });

  it("leave an action without a key, and share a key that never meets", () => {
    const keys = createKeys({ alone: { picnic: [], call: ["ArrowUp"] } });
    expect(keys.keysOf("alone", "picnic")).toEqual([]);
    expect(keys.tapAt("ArrowUp")).toBe("call");
    expect(keys.keysOf("alone", "forward")).toEqual(["KeyW", "ArrowUp"]);
  });
});

it("has three sets", () => {
  expect(SETS).toEqual(["alone", "red", "blue"]);
});
