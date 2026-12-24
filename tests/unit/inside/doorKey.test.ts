// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  CROW_RULE,
  DOOR_RULE,
  INSIDE_CONTROLS,
  NOT_INSIDE,
  doorHint,
  errandWaits,
  useKey,
} from "../../../src/inside/doorKey";

describe("the key E (REQ-065, A-64)", () => {
  it("means the door at a door, and the errand everywhere else", () => {
    for (const door of ["in", "out"] as const) {
      expect(useKey({ door, crows: false, errand: false })).toBe("door");
      expect(useKey({ door, crows: true, errand: true })).toBe("door");
    }
    expect(useKey({ door: undefined, crows: false, errand: false })).toBe("errand");
    expect(useKey({ door: undefined, crows: false, errand: true })).toBe("errand");
  });

  it("belongs to an errand that is offered, done or asks for a second press", () => {
    const waits = (phase: string, confirming = false) => errandWaits({ phase, confirming });
    expect(["idle", "offered", "running", "finished"].map((phase) => waits(phase))).toEqual([
      ...[false, true, false, true],
    ]);
    expect(waits("running", true)).toBe(true);
    expect(errandWaits(undefined)).toBe(false);
  });

  it("feeds the crows on the sports ground, unless an errand waits for it (REQ-070)", () => {
    expect(useKey({ door: undefined, crows: true, errand: false })).toBe("crows");
    expect(useKey({ door: undefined, crows: true, errand: true })).toBe("errand");
    const hint = { door: undefined, crows: true, errand: false };
    expect(doorHint({ ...hint, touch: false })).toBe("Press E to feed the crows");
    expect(doorHint({ ...hint, touch: true })).toBe("Tap Feed to feed the crows");
    expect(doorHint({ ...hint, errand: true, touch: false })).toBe("");
    expect(doorHint({ ...hint, door: "in", touch: false })).toBe("Press E to go in");
    expect(CROW_RULE).toContain("unless an errand is offered or done");
  });

  it.each([
    [undefined, false, false, ""],
    [undefined, true, false, ""],
    [undefined, false, true, ""],
    [undefined, true, true, ""],
    ["in", false, false, "Press E to go in"],
    ["in", true, false, "Press E to go in · step away from the door for the errand"],
    ["in", false, true, "Tap Door to go in"],
    ["in", true, true, "Tap Door to go in"],
    ["out", false, false, "Press E to go out"],
    ["out", true, false, "Press E to go out · step away from the door for the errand"],
    ["out", false, true, "Tap Door to go out"],
    ["out", true, true, "Tap Door to go out"],
  ] as const)("door %s, errand %s, touch %s: %s", (door, errand, touch, text) => {
    expect(doorHint({ door, errand, touch, crows: false })).toBe(text);
  });

  it("is explained in the help and in the key help of the house", () => {
    expect(DOOR_RULE).toContain("E is only the door");
    expect(INSIDE_CONTROLS).toContain("E at the door go out");
  });

  it("has an answer for the keys without a use inside", () => {
    expect(NOT_INSIDE).toBe("Not in the house: go out first");
  });
});
