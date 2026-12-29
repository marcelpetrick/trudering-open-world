// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the light of the street lamps stays out of the rooms, which have places of their own.
import { afterEach, expect, it } from "vitest";
import { DAY, light } from "../../../src/look/light";
import { lampMapStrength, withoutLampMap } from "../../../src/night/lampMap";

afterEach(() => {
  light.set(DAY);
});

it("REQ-075 the lamp map shines at night, but not while a house is drawn", () => {
  const seen: number[] = [];
  const look = () => seen.push(lampMapStrength());
  look();
  light.set({ lamps: 1 });
  look();
  withoutLampMap(look);
  look();
  expect(seen).toEqual([0, 1, 0, 1]);
});

it("REQ-080 comes back when the picture of a house fails", () => {
  light.set({ lamps: 1 });
  expect(() => {
    withoutLampMap(() => {
      throw new Error("draw failed");
    });
  }).toThrow("draw failed");
  expect(lampMapStrength()).toBe(1);
});
