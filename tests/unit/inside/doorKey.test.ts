// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  DOOR_RULE,
  INSIDE_CONTROLS,
  NOT_INSIDE,
  doorHint,
  useKey,
} from "../../../src/inside/doorKey";

describe("the key E (REQ-065, A-64)", () => {
  it("means the door at a door, and the errand everywhere else", () => {
    expect(useKey(true)).toBe("door");
    expect(useKey(false)).toBe("errand");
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
    expect(doorHint({ door, errand, touch })).toBe(text);
  });

  it("is explained in the help and in the key help of the house", () => {
    expect(DOOR_RULE).toContain("E is only the door");
    expect(INSIDE_CONTROLS).toContain("E at the door go out");
  });

  it("has an answer for the keys without a use inside", () => {
    expect(NOT_INSIDE).toBe("Not in the house: go out first");
  });
});
