// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-056: the buggy on the steep banks of the shipped map. It may jump over the crest, as any car
// does at 60 km/h, but it does not hover while it climbs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createBuggyModel } from "../../../src/car/buggy";
import type { CarState } from "../../../src/car/physics";
import { buggy } from "../../../src/car/spec";
import { parseTerrain } from "../../../src/game/terrainHeight";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries, surfaceHeight } from "../../../src/roads/height";

const folder = new URL("../../../web/public/world/turnerschule/", import.meta.url);
function binary(name: string) {
  const bytes = readFileSync(new URL(name, folder));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
const manifest = JSON.parse(readFileSync(new URL("manifest.json", folder), "utf8")) as {
  terrain: Parameters<typeof parseTerrain>[0];
  files: Record<"terrain" | "roads", string>;
};
const field = parseTerrain(manifest.terrain, binary(manifest.files.terrain));
const roads = createRoadQueries(parseRoads(binary(manifest.files.roads)).meshes, field);
const groundAt = surfaceHeight(roads.heightAt, field);

/** Every bank of 35 to 65 % over 5 m with free ground before and behind it: x, z and heading. */
const [NORTH, EAST, SOUTH, WEST] = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
const BANKS = [
  [578, -408, WEST],
  [578, -412, WEST],
  [560, -390, NORTH],
  [538, -408, EAST],
  [534, -404, EAST],
  [538, -412, EAST],
  [560, -430, SOUTH],
  [-540, 562, NORTH],
  [68, -402, NORTH],
  [72, -402, NORTH],
  [54, -420, EAST],
  [386, -628, EAST],
  [-2102, -124, WEST],
  [-2132, -94, NORTH],
] as const;

describe("the buggy on the real banks", () => {
  it.each(BANKS)("climbs the bank at %i, %i (heading %f) on its wheels", (x, z, heading) => {
    const model = createBuggyModel();
    const speed = 60 / 3.6;
    let car: CarState = { x, z, heading, speed, steerAngle: 0 };
    model.place(car, groundAt, 0);
    let highest = 0;
    let climbed = 0;
    for (let step = 0; step < 150; step++) {
      const next = {
        ...car,
        x: car.x + (Math.sin(heading) * speed) / 60,
        z: car.z + (Math.cos(heading) * speed) / 60,
      };
      model.ride?.(next, groundAt);
      model.place(next, groundAt, 1 / 60);
      const rise = groundAt(next.x, next.z) - groundAt(car.x, car.z);
      car = next;
      const lift = Math.min(
        ...model.wheels.map(({ steering: { position } }) => {
          const at = {
            x: car.x + position.x * Math.cos(heading) + position.z * Math.sin(heading),
            z: car.z - position.x * Math.sin(heading) + position.z * Math.cos(heading),
          };
          return model.root.position.y + position.y - buggy.wheelRadius - groundAt(at.x, at.z);
        }),
      );
      highest = Math.max(highest, lift);
      if (rise / (speed / 60) < 0.25) continue;
      // Up to 7 cm where a bank gets less steep half way; it was more than 0.3 m on every bank.
      climbed += rise;
      expect(lift, `at ${car.x.toFixed(1)}, ${car.z.toFixed(1)}`).toBeLessThan(0.1);
    }
    expect(climbed).toBeGreaterThan(1);
    expect(highest).toBeLessThan(1);
  });
});
