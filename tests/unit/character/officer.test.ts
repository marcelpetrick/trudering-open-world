// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: the figure of an officer: the player's body in a dark blue uniform with cap, vest, baton.
import { Color } from "three";
import { describe, expect, it } from "vitest";
import { buildBody } from "../../../src/character/body";
import { BONES } from "../../../src/character/dimensions";
import { OFFICER, UNIFORM } from "../../../src/character/uniform";

const officer = buildBody(OFFICER);
const player = buildBody();
const position = officer.getAttribute("position");
const colour = officer.getAttribute("color");
const bone = officer.getAttribute("skinIndex");
/** Vertices of the player's figure before the officers came. */
const BASE_VERTICES = 8769;
const triangles = (geometry: typeof officer) => (geometry.index?.count ?? 0) / 3;

/** The vertices whose colour is about an sRGB hex colour. */
function painted(hex: number, tolerance = 0.03): number[] {
  const { r, g, b } = new Color(hex);
  return Array.from({ length: position.count }, (_, i) => i).filter(
    (i) =>
      Math.abs(colour.getX(i) - r) < tolerance &&
      Math.abs(colour.getY(i) - g) < tolerance &&
      Math.abs(colour.getZ(i) - b) < tolerance,
  );
}
const heights = (list: readonly number[]) => list.map((i) => position.getY(i));

describe("the figure of an officer (REQ-061)", () => {
  it("has at most half of the triangles of the player's figure", () => {
    expect(triangles(player)).toBeGreaterThan(10_000);
    expect(triangles(officer)).toBeLessThan(triangles(player) / 2);
    expect(triangles(officer)).toBe(8_169);
  });

  it("leaves the player's figure as it was", () => {
    expect(player.getAttribute("position").count).toBe(BASE_VERTICES);
    expect(heights(painted(UNIFORM.vest))).not.toHaveLength(0);
    const { r, g, b } = new Color(UNIFORM.vest);
    const own = player.getAttribute("color");
    for (let i = 0; i < own.count; i++) {
      expect(own.getX(i) === r && own.getY(i) === g && own.getZ(i) === b).toBe(false);
    }
  });

  it("wears a vest with bright bands on the chest, dark blue sleeves and trousers", () => {
    const vest = heights(painted(UNIFORM.vest));
    expect(Math.min(...vest)).toBeGreaterThan(0.9);
    expect(Math.max(...vest)).toBeLessThan(1.5);
    expect(painted(UNIFORM.band, 0.001).length).toBeGreaterThan(60);
    for (let i = 0; i < position.count; i++) {
      const legs = position.getY(i) > 0.2 && position.getY(i) < 0.6;
      const [r, b] = [colour.getX(i), colour.getZ(i)];
      if (legs && bone.getX(i) !== BONES.arm[1].hand) expect(b).toBeGreaterThan(r);
    }
  });

  it("wears a cap with a peak above the face, on the head bone", () => {
    const top = Math.max(...heights([...Array(position.count).keys()]));
    expect(top).toBeGreaterThan(1.77);
    expect(top).toBeLessThan(1.84);
    const peak = painted(UNIFORM.peak, 0.001).filter((i) => position.getY(i) > 1.6);
    expect(Math.max(...peak.map((i) => position.getZ(i)))).toBeGreaterThan(0.15);
    expect(new Set(peak.map((i) => bone.getX(i)))).toEqual(new Set([BONES.head]));
  });

  it("holds a baton of about half a metre in the right hand", () => {
    const baton = painted(UNIFORM.baton, 0.001).filter(
      (i) => bone.getX(i) === BONES.arm[1].hand && position.getX(i) < 0,
    );
    const from = Math.min(...baton.map((i) => position.getZ(i)));
    const to = Math.max(...baton.map((i) => position.getZ(i)));
    expect(Math.hypot(to - from, to - from)).toBeGreaterThan(0.45);
    expect(Math.hypot(to - from, to - from)).toBeLessThan(0.65);
  });
});
