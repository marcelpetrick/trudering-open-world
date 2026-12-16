// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-005 acceptance: walking into 10 sampled walls of the real slice stops within 0.35 m.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCollider, parseCollision, type Point } from "../../src/game/collision";
import { parseTrees } from "../../src/game/trees";
import { repackTrees } from "../../src/look/format2";
import { RADIUS, spawnWalker, stepWalker, type WalkerWorld } from "../../src/game/walker";

function worldFile(name: string) {
  const bytes = readFileSync(
    new URL(`../../web/public/world/turnerschule/${name}`, import.meta.url),
  );
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const rings = parseCollision(worldFile("collision.bin"));
// World format 2 keeps the tree classes in their own file.
const trees = parseTrees(repackTrees(worldFile("trees.bin"), worldFile("tree-landclass.bin")));
const collider = createCollider(rings, trees);
const manifest = JSON.parse(
  readFileSync(
    new URL("../../web/public/world/turnerschule/manifest.json", import.meta.url),
    "utf8",
  ),
) as { counts: { buildings: number }; spawn: { player: number[] } };
const world: WalkerWorld = {
  resolve: (px, pz, x, z) => collider.resolve(px, pz, x, z, RADIUS),
  heightAt: () => 0,
};

function distanceToRing(ring: Point[], x: number, z: number) {
  let best = Infinity;
  ring.forEach((a, index) => {
    const b = ring[(index + 1) % ring.length] ?? a;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(a.x + t * dx - x, a.z + t * dz - z));
  });
  return best;
}

interface Sample {
  ring: Point[];
  startX: number;
  startZ: number;
  yaw: number;
}

/**
 * Takes the middle of the longest wall of every 97th building (a fixed stride, so the
 * sample is repeatable). The walk starts 2 m outside the wall. Starts that are not free
 * (another building or a trunk within 1 m, as in a terrace row) are skipped, because the
 * walk would not reach the sampled wall. Starts inside another footprint (a wall shared
 * with the next house of a row) are skipped too.
 */
function sampleWalls(count: number) {
  const samples: Sample[] = [];
  for (let index = 0; index < rings.length && samples.length < count; index += 97) {
    const ring = rings[index] ?? [];
    let longest = { length: 0, mx: 0, mz: 0, nx: 0, nz: 0 };
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] ?? a;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length > longest.length) {
        longest = {
          length,
          mx: (a.x + b.x) / 2,
          mz: (a.z + b.z) / 2,
          nx: (b.z - a.z) / length,
          nz: (a.x - b.x) / length,
        };
      }
    });
    const startX = longest.mx + 2 * longest.nx;
    const startZ = longest.mz + 2 * longest.nz;
    const free =
      collider.clearance(startX, startZ, 1) === 1 && !collider.insideFootprint(startX, startZ);
    if (longest.length < 3 || !free) continue;
    samples.push({ ring, startX, startZ, yaw: Math.atan2(-longest.nx, -longest.nz) });
  }
  return samples;
}

describe("real Turnerschule collision data", () => {
  it("has one ring per building and the spawn is free", () => {
    expect(rings.length).toBe(manifest.counts.buildings);
    const [x = NaN, , z = NaN] = manifest.spawn.player;
    expect(collider.insideFootprint(x, z)).toBe(false);
    expect(collider.clearance(x, z, 5)).toBe(5);
  });

  it("stops the walker at 10 sampled walls within 0.35 m of the footprint", () => {
    const samples = sampleWalls(10);
    expect(samples).toHaveLength(10);
    for (const sample of samples) {
      let state = spawnWalker(sample.startX, sample.startZ, sample.yaw, world);
      for (let step = 0; step < 180; step++) {
        state = stepWalker(state, { forward: 1, strafe: 0, run: true }, sample.yaw, world);
        expect(collider.insideFootprint(state.x, state.z)).toBe(false);
      }
      const distance = distanceToRing(sample.ring, state.x, state.z);
      expect(distance).toBeGreaterThanOrEqual(RADIUS - 1e-3);
      expect(distance).toBeLessThanOrEqual(0.35);
    }
  });

  it("would let the walker pass through the wall without collision", () => {
    const [sample] = sampleWalls(1);
    expect(sample).toBeDefined();
    const ghost: WalkerWorld = { resolve: (_px, _pz, x, z) => ({ x, z }), heightAt: () => 0 };
    const { startX = 0, startZ = 0, yaw = 0 } = sample ?? {};
    let state = spawnWalker(startX, startZ, yaw, ghost);
    for (let step = 0; step < 60; step++) {
      state = stepWalker(state, { forward: 1, strafe: 0, run: true }, yaw, ghost);
    }
    expect(collider.insideFootprint(state.x, state.z)).toBe(true);
  });

  it("walks forward from the spawn for 2 s without hitting anything", () => {
    const [x = NaN, , z = NaN, heading = NaN] = manifest.spawn.player;
    let state = spawnWalker(x, z, heading, world);
    for (let step = 0; step < 120; step++) {
      state = stepWalker(state, { forward: 1, strafe: 0, run: false }, heading, world);
    }
    expect(Math.hypot(state.x - x, state.z - z)).toBeGreaterThan(2.6);
  });
});
