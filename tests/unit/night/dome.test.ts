// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the moon with its phase and the light of Munich in the sky of the night.
import { Color, type Vector2, type Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { onScreen } from "../../../src/look/dome";
import { NIGHT, TRUDERING, type Vector } from "../../../src/night/directions";
import { createNightDome } from "../../../src/night/dome";
import { moonOf } from "../../../src/night/moon";
import { horizontalIn, worldOf } from "./secondMethod";

const moon = moonOf(NIGHT, TRUDERING);
const haze = new Color(0x141d31);
const { uniforms, fragmentShader } = createNightDome(moon, haze).material;
const direction = (name: string) =>
  (uniforms[name]?.value as Vector3).toArray() as unknown as Vector;
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe("REQ-075 the dome of the night", () => {
  it("gives its shader each uniform that it asks for", () => {
    const asked = [...fragmentShader.matchAll(/uniform \w+ (\w+);/g)].map(([, name]) => name);
    expect(asked.sort()).toEqual(Object.keys(uniforms).sort());
  });

  it("has the moon in its place, with the lit side towards the sun and its north up", () => {
    expect(direction("moonWay")).toEqual(moon.direction);
    expect(direction("moonLit")).toEqual(moon.litSide);
    const north = direction("moonNorth");
    expect(Math.hypot(...north)).toBeCloseTo(1, 12);
    expect(dot(north, moon.direction)).toBeCloseTo(0, 12);
    expect(dot(north, moon.litSide)).toBeCloseTo(0, 12);
    // Towards the pole of the sky, but for the lean of the moon and of its way; never upside down.
    const pole = worldOf({ height: 48.12, azimuth: 0 });
    const along = dot(pole, moon.direction);
    const upTheDisc = dot(north, pole) / Math.sqrt(1 - along * along);
    expect(upTheDisc).toBeGreaterThan(Math.cos((25 * Math.PI) / 180));
    // The same when the sun is on the other side.
    const [x, y, z] = moon.litSide;
    const other = createNightDome({ ...moon, litSide: [-x, -y, -z] }, haze).material.uniforms;
    (other.moonNorth?.value as Vector3)
      .toArray()
      .forEach((part, axis) => expect(part).toBeCloseTo(north[axis] ?? 9, 12));
  });

  it("lights two thirds of the disc: the angle to the sun as an almanac has it", () => {
    // 66.6 % lit: the cosine is 2 * 0.666 - 1.
    const [across, towards] = (uniforms.moonSun?.value as Vector2).toArray();
    expect(towards).toBeCloseTo(0.332, 2);
    expect(across).toBeCloseTo(Math.sqrt(1 - towards * towards), 12);
  });

  it("ends in the haze, and Munich shines in the west-northwest", () => {
    expect((uniforms.skyHorizon?.value as Color).toArray()).toEqual(onScreen(haze).toArray());
    const [x, z] = (uniforms.cityWay?.value as Vector2).toArray();
    // The Marienplatz stands at 48.137 N, 11.575 E.
    const east = (11.575 - TRUDERING.longitude) * Math.cos((48.12 * Math.PI) / 180);
    const azimuth = 360 + (Math.atan2(east, 48.137 - TRUDERING.latitude) * 180) / Math.PI;
    expect(Math.abs(horizontalIn([x, 0, z]).azimuth - azimuth)).toBeLessThan(1);
  });
});
