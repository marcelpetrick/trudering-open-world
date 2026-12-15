// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { Matrix4, Vector3 } from "three";
import { lensColor, lensMatrix, lightState } from "../../../src/street/lights";
import type { LensRecord } from "../../../src/street/lights";

const lens = (kind: LensRecord["kind"], group = 0): LensRecord => ({
  x: 0,
  y: 3,
  z: 0,
  heading: 0,
  down: false,
  radius: 0.1,
  kind,
  group,
});

describe("signal lenses", () => {
  it("lights red, amber and green after the cycle", () => {
    const at = (t: number) =>
      (["red", "amber", "green"] as const).map((k) => lensColor(lens(k), lightState(t, [])));
    const [red, amber, green] = at(0);
    expect(green).toEqual([0.1, 1, 0.45]);
    expect(red).toEqual([0.15, 0.015, 0.0075].map((v) => +v.toFixed(6)));
    expect(amber?.[0]).toBe(0.15);
    // Red and amber together at 31 s.
    const [red31, amber31, green31] = at(31);
    expect([red31?.[0], amber31?.[0], green31?.[1]]).toEqual([1, 1, 0.15]);
  });

  it("lights the walk lens while the crossed road is red", () => {
    expect(lensColor(lens("pedGreen"), lightState(20, []))).toEqual([0.2, 1, 0.5]);
    expect(lensColor(lens("pedRed"), lightState(20, []))[0]).toBe(0.15);
    expect(lensColor(lens("pedRed", 1), lightState(20, []))[0]).toBe(1);
  });

  it("keeps lamps warm and flashes the camera of the trap that fired", () => {
    expect(lensColor(lens("lamp"), lightState(0, []))).toEqual([1, 0.86, 0.62]);
    const state = lightState(0, [0, 0.6]);
    expect(lensColor(lens("flash", 1), state)).toEqual([1, 0.15, 0.1]);
    expect(lensColor(lens("flash", 0), state)).toEqual([0.15, 0.0225, 0.015]);
    // At 0 s group 0 drives, so pedestrians cross the group 1 road.
    expect(state.key).toBe("green|red|red|green|0|1");
  });

  it("places a lens facing its heading, or facing down", () => {
    const facing = new Vector3(0, 0, 1).transformDirection(
      lensMatrix({ ...lens("red"), heading: Math.PI / 2 }),
    );
    expect(facing.toArray().map((v) => +v.toFixed(9))).toEqual([0, 0, 1]);
    const down = lensMatrix({ ...lens("lamp"), down: true, radius: 0.25 });
    expect(new Vector3(0, 0, 1).transformDirection(down).y).toBeCloseTo(-1, 12);
    expect(new Vector3().setFromMatrixScale(down).x).toBeCloseTo(0.25, 12);
    expect(new Vector3().setFromMatrixPosition(down).y).toBe(3);
    expect(down).toBeInstanceOf(Matrix4);
  });
});
