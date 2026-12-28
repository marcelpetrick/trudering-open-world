// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: a person has the same colours in the street and on a seat of the bus.
import { expect, it } from "vitest";
import { coloursOf, HAIRS, LEGS, SKINS, TOPS } from "../../../src/npc/palette";

it("reads each colour from its own bits of the look", () => {
  expect(coloursOf(0)).toEqual({ top: TOPS[0], legs: LEGS[0], skin: SKINS[0], hair: HAIRS[0] });
  const look = (3 << 12) + (2 << 8) + (1 << 4);
  expect(coloursOf(look)).toEqual({
    top: TOPS[look % TOPS.length],
    legs: LEGS[(look >>> 4) % LEGS.length],
    skin: SKINS[(look >>> 8) % SKINS.length],
    hair: HAIRS[3],
  });
  expect(new Set([TOPS.length, LEGS.length, SKINS.length])).toEqual(new Set([9, 6, 5]));
});
