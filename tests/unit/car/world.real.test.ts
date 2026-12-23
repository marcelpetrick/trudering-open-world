// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-006: the car collides with the same building rings and tree trunks as the walker.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createWorldCarGrid } from "../../../src/car/collision";
import { stepCar } from "../../../src/car/physics";
import { parseCollision } from "../../../src/game/collision";
import { parseTrees } from "../../../src/game/trees";
import { repackTrees } from "../../../src/look/format2";
import { resolveCarCollision } from "./fixtures";

function worldFile(name: string) {
  const bytes = readFileSync(
    new URL(`../../../web/public/world/turnerschule/${name}`, import.meta.url),
  );
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const manifest = JSON.parse(
  readFileSync(
    new URL("../../../web/public/world/turnerschule/manifest.json", import.meta.url),
    "utf8",
  ),
) as { spawn: { car: number[] } };

describe("car grid of the real slice", () => {
  const started = performance.now();
  const grid = createWorldCarGrid(
    parseCollision(worldFile("collision.bin")),
    // World format 2 keeps the tree classes in their own file.
    parseTrees(repackTrees(worldFile("trees.bin"), worldFile("tree-landclass.bin"))),
  );
  const buildSeconds = (performance.now() - started) / 1000;
  const [x = NaN, , z = NaN, heading = NaN] = manifest.spawn.car;
  const spawn = { x, z, heading, speed: 0, steerAngle: 0 };

  it("builds in under 2 s", () => {
    expect(buildSeconds).toBeLessThan(2);
  });

  it("leaves the car spawn where it is (the spawn is free)", () => {
    expect(resolveCarCollision(grid, spawn, spawn)).toBe(spawn);
  });

  it("lets the car drive 3 s forward from the spawn", () => {
    let car = spawn;
    for (let tick = 0; tick < 180; tick++) {
      car = resolveCarCollision(
        grid,
        car,
        stepCar(car, { throttle: 1, steer: 0, brake: false, handbrake: false }),
      );
    }
    expect(car.speed).toBeGreaterThan(5);
    expect(Math.hypot(car.x - spawn.x, car.z - spawn.z)).toBeGreaterThan(10);
  });

  it("stops at a tree trunk of radius TRUNK_RADIUS", () => {
    const small = createWorldCarGrid([], [{ x: 0, z: 5 }]);
    let car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
    for (let tick = 0; tick < 180; tick++) {
      car = resolveCarCollision(
        small,
        car,
        stepCar(car, { throttle: 1, steer: 0, brake: false, handbrake: false }),
      );
    }
    expect(car.speed).toBe(0);
    expect(car.z + 2.05).toBeCloseTo(5 - 0.25, 5);
  });
});
