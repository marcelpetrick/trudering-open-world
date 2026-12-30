// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-006, REQ-015, REQ-048: every key and every touch button, once, in one table.
import { describe, expect, it } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import {
  ACTIONS,
  ALL_VEHICLES,
  MOTOR_VEHICLES,
  SEATS,
  TOUCH_GROUPS,
  type ActionId,
  type ActionRow,
} from "../../../src/game/actionTable";
import { STANDARD_KEYS } from "../../../src/input/keyTable";
import { textAt } from "../../../src/text/page";

const { rowAt: actionOf, tapAt: tapOf } = STANDARD_KEYS;
const ROWS = Object.entries(ACTIONS) as [ActionId, ActionRow][];
const idsOf = (press: ActionRow["press"]) =>
  ROWS.filter(([, row]) => row.press === press).map(([id]) => id);

describe("the action table", () => {
  it("knows every vehicle, and each seat once", () => {
    expect(ALL_VEHICLES).toEqual(VEHICLES.map(({ id }) => id));
    expect(MOTOR_VEHICLES).toEqual(["hatchback", "buggy", "tank", "bus"]);
    expect(SEATS).toEqual(["walk", "pogo", "chute", "inside", "fly", ...ALL_VEHICLES]);
  });

  it("gives no key two meanings in one seat, but for a short tap", () => {
    for (const seat of SEATS) {
      const rows = ROWS.filter(([, { seats, press }]) => press !== "tap" && seats.includes(seat));
      const codes = rows.flatMap(([, row]) => row.codes);
      expect(codes.length, seat).toBeGreaterThan(10);
      expect(
        codes.filter((code, at) => codes.indexOf(code) !== at),
        seat,
      ).toEqual([]);
    }
  });

  it("says how each action works", () => {
    expect(idsOf("held")).toEqual(["boost", "honk"]);
    expect(idsOf("once")).toEqual([
      ...["fire", "drop", "load", "enter", "pogo", "picnic", "use", "paint", "fly"],
    ]);
    expect(idsOf("tap")).toEqual(["call"]);
    expect([tapOf("KeyS"), tapOf("ArrowDown"), tapOf("KeyF")]).toEqual([
      "call",
      undefined,
      undefined,
    ]);
    expect(idsOf("menu")).toEqual([
      ...["vehicles", "sound", "map", "help", "about", "options", "news", "minimap"],
    ]);
    expect(idsOf("read")).toEqual([
      ...["move", "turn", "run", "faster", "look", "back", "jump", "handbrake", "climb", "repair"],
      "sink",
    ]);
  });

  it("keeps back what no feature does yet, and the police stop exactly that", () => {
    const with_ = (key: "coming" | "free") => ROWS.filter(([, row]) => row[key]).map(([id]) => id);
    expect(with_("coming")).toEqual([]);
    expect(with_("free")).toEqual(["boost", "honk", "fire", "drop", "load"]);
  });

  it.each([
    ["ShiftLeft", "walk", "run"],
    ["ShiftRight", "tank", "boost"],
    ["ShiftLeft", "bicycle", "boost"],
    ["KeyR", "bicycle", undefined],
    ["ShiftLeft", "fly", "faster"],
    ["KeyB", "tank", "honk"],
    ["KeyB", "pogo", "honk"],
    ["KeyB", "walk", undefined],
    ["KeyT", "tank", "fire"],
    ["KeyT", "fly", "drop"],
    ["KeyT", "buggy", undefined],
    ["KeyX", "fly", "load"],
    ["KeyC", "buggy", "paint"],
    ["KeyC", "fly", "sink"],
    ["KeyE", "inside", "use"],
    ["Space", "pogo", "jump"],
    ["Space", "hatchback", "handbrake"],
    ["Space", "fly", "climb"],
    ["Space", "walk", undefined],
    ["NumpadEnter", "walk", "enter"],
    ["KeyR", "walk", "repair"],
    ["KeyR", "chute", undefined],
    ["KeyS", "walk", "move"],
    ["KeyQ", "bicycle", "back"],
    ["KeyQ", "walk", undefined],
  ] as const)("%s in the seat %s is %s", (code, seat, id) => {
    expect(actionOf(code, seat)).toBe(id);
  });
});

describe("the touch buttons of the table (REQ-015)", () => {
  const spots = Object.entries(TOUCH_GROUPS).flatMap(([group, all]) =>
    all.map((spot) => ({ group, ...spot })),
  );

  it("stand once in their group, and have a name and a label", () => {
    for (const [group, all] of Object.entries(TOUCH_GROUPS)) {
      const buttons = all.map(({ button }) => button);
      expect(new Set(buttons).size, group).toBe(buttons.length);
    }
    for (const { button, text } of spots) {
      expect(textAt(text.name), button).toMatch(/\S/);
      expect(textAt(text.label), button).toMatch(/\S/);
    }
  });

  it("are there for every action that a finger cannot do with the stick or a drag", () => {
    const touched = new Set(spots.map(({ action }) => action));
    const without = ROWS.filter(([id, { press }]) => press !== "menu" && !touched.has(id));
    // The stick turns, runs and flies fast, and a drag looks around and back.
    expect(without.map(([id]) => id)).toEqual(["turn", "run", "faster", "look", "back"]);
  });

  it("have the places of the design", () => {
    const names = (group: keyof typeof TOUCH_GROUPS) =>
      TOUCH_GROUPS[group].map(({ button, cell }) =>
        cell === button ? button : `${button} @${cell}`,
      );
    expect(names("walk")).toEqual([
      ...["callCar", "door @aside", "picnic @aside", "feed @play", "pogo @play", "fly", "enterCar"],
    ]);
    expect(names("pogo")).toEqual(["pogo", "fly", "honk", "jump"]);
    expect(names("chute")).toEqual([]);
    expect(names("inside")).toEqual(["door"]);
    expect(names("fly")).toEqual(["fly", "honk", "load", "descend", "ascend", "drop"]);
    expect(names("car")).toEqual([
      ...["repair", "honk", "handbrake", "exitCar", "paint @context", "fire @context"],
      ...["boost", "brake", "accelerate"],
    ]);
    expect(names("top")).toEqual(["race @errand", "errand"]);
  });
});
