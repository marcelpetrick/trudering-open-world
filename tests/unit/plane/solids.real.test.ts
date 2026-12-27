// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-057 acceptance: 900 low flights of 20 s through the shipped streets, gardens and roofs never
// cross a drawn house triangle, the ground or a plant, and never stand still while W is held.
import { Mesh, Ray, Vector3 } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { heightAt, parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { parseTrees } from "../../../src/game/trees";
import { isStandable } from "../../../src/game/mode";
import { RADIUS } from "../../../src/game/walker";
import { fitsBounds, readWorldArea, type WorldShape } from "../../../src/game/worldArea";
import { repackTrees } from "../../../src/look/format2";
import {
  LONGEST_STEPS,
  steerChute,
  type Chute,
  type ChuteInput,
  type ChuteSearch,
  type GlideWorld,
} from "../../../src/plane/chute";
import {
  launchPlane,
  PLANE_RADIUS,
  stepPlane,
  type Plane,
  type PlaneInput,
} from "../../../src/plane/flight";
import { createSolids, type Solids } from "../../../src/plane/solids";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries } from "../../../src/roads/height";
import { shadowCells } from "../../../src/shadows";
import { createBushRecords, type PlantRecord } from "../../../src/trees/instances";
import { worldFile as binary, worldJson, worldTerrain } from "../worldFile";
import { createStandstill } from "./fixtures";

const manifest = worldJson("manifest.json") as WorldShape & {
  terrain: TerrainGrid;
  files: { roads: string };
};
const area = readWorldArea(manifest);
const field = parseTerrain(manifest.terrain, worldTerrain(manifest.terrain));
const groundAt = (x: number, z: number) => heightAt(field, x, z);
const trees = parseTrees(repackTrees(binary("trees.bin"), binary("tree-landclass.bin")));
const collider = createCollider(parseCollision(binary("collision.bin.gz")), trees);
const roads = createRoadQueries(parseRoads(binary(manifest.files.roads)).meshes, field);
/** The bushes of the game: the same rule as in buildWorld (src/world.ts). */
const bushes = createBushRecords(trees, (x, z, radius) => {
  if (!fitsBounds(area.bounds, x, z, radius)) return false;
  if (collider.insideFootprint(x, z) || collider.clearance(x, z, radius) < radius) return false;
  const rim = [
    [x, z],
    [x - radius, z],
    [x + radius, z],
    [x, z - radius],
    [x, z + radius],
  ] as const;
  return rim.every(([px, pz]) => roads.surfaceAt(px, pz) === "other");
});
/** The edge of the world as src/plane/scene.ts sets it. */
const limit = (spot: { x: number; z: number }) => {
  if (area.contains(spot.x, spot.z)) return;
  Object.assign(spot, area.clampFlyTarget(spot.x, spot.z, 150));
};

const FLIGHTS = 300;
const STEPS = 20 * 60;
const CELL = 4;
const cellKey = (x: number, z: number) =>
  (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;
function sorted<T>() {
  const cells = new Map<number, T[]>();
  return {
    at: (x: number, z: number) => cells.get(cellKey(x, z)) ?? [],
    add(item: T, x0: number, x1: number, z0: number, z1: number) {
      for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) {
        for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
          const key = cellKey(x * CELL, z * CELL);
          const cell = cells.get(key);
          if (cell) cell.push(item);
          else cells.set(key, [item]);
        }
      }
    },
  };
}

type Input = (step: number, random: () => number) => PlaneInput;
/** Turns, height and speed change every half second; W is held for most of the time. */
function randomInput(): Input {
  let input: PlaneInput = { forward: 1, turn: 0, rise: 0, fast: false };
  return (step, random) => {
    if (step % 30 > 0) return input;
    const key = () => Math.floor(random() * 3) - 1;
    const forward = random() < 0.8 ? 1 : key();
    input = { forward, turn: key(), rise: key(), fast: random() < 0.5 };
    return input;
  };
}
const keys: readonly (readonly [string, Input, number])[] = [
  ["W, C and Shift", () => ({ forward: 1, turn: 0, rise: -1, fast: true }), 1000],
  ["W alone", () => ({ forward: 1, turn: 0, rise: 0, fast: false }), 100],
  ["random keys", randomInput(), 300],
];

describe("REQ-057 the plane in the shipped world", () => {
  let solids: Solids;
  /** The house triangles again, found without the code under test. */
  const triangles = sorted<readonly [Vector3, Vector3, Vector3]>();
  const plants = sorted<PlantRecord>();

  beforeAll(async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene } = await loader.parseAsync(binary("buildings.glb.gz"), "");
    const meshes: Mesh[] = [];
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const mesh = object as Mesh;
      if (mesh.geometry.index) mesh.geometry = mesh.geometry.toNonIndexed();
      meshes.push(mesh);
    });
    const houses = shadowCells(meshes).map(({ geometry }) => geometry);
    for (const house of houses) {
      const { array } = house.getAttribute("position");
      for (let i = 0; i < array.length; i += 9) {
        const corner = (at: number) => new Vector3().fromArray(array, i + at);
        const [a, b, c] = [corner(0), corner(3), corner(6)];
        const [x, z] = [
          [a.x, b.x, c.x],
          [a.z, b.z, c.z],
        ] as const;
        triangles.add([a, b, c], Math.min(...x), Math.max(...x), Math.min(...z), Math.max(...z));
      }
    }
    for (const plant of [...trees, ...bushes]) {
      const reach = 2 * PLANE_RADIUS;
      plants.add(plant, plant.x - reach, plant.x + reach, plant.z - reach, plant.z + reach);
    }
    solids = createSolids({ houses, plants: [...trees, ...bushes], groundAt });
  }, 60_000);

  const ray = new Ray();
  const from = new Vector3();
  const to = new Vector3();
  const hit = new Vector3();
  /** How many house triangles lie between two places. */
  function crossings(a: Vector3, b: Vector3) {
    const length = a.distanceTo(b);
    if (length === 0) return 0;
    ray.origin.copy(a);
    ray.direction.copy(b).sub(a).divideScalar(length);
    let count = 0;
    // A move is far shorter than a cell, so its box touches four cells at most.
    const cells = new Set([triangles.at(a.x, a.z), triangles.at(b.x, b.z)]);
    cells.add(triangles.at(a.x, b.z)).add(triangles.at(b.x, a.z));
    const [low, high] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
    for (const cell of cells) {
      for (const [p, q, r] of cell) {
        if (Math.max(p.y, q.y, r.y) < low || Math.min(p.y, q.y, r.y) > high) continue;
        if (ray.intersectTriangle(p, q, r, false, hit) && hit.distanceTo(a) <= length) count++;
      }
    }
    return count;
  }

  /** Distance from the middle of the plane to the nearest trunk (up to 3 m) or bush middle. */
  function toPlant({ x, y, z }: Plane) {
    let nearest = Infinity;
    for (const plant of plants.at(x, z)) {
      const up = y - groundAt(plant.x, plant.z);
      const high = plant.kind === "bush" ? plant.height / 2 : Math.min(up, 3, plant.height / 2);
      nearest = Math.min(nearest, Math.hypot(x - plant.x, up - high, z - plant.z));
    }
    return nearest;
  }

  it.each(keys)(
    "%s: 300 flights of 20 s pass through nothing and never hang",
    (_, input, most) => {
      /** The same sequence in every run. */
      let seed = 57;
      const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
      let plane: Plane | undefined;
      let farthest = 0;
      let crossed = 0;
      /** Checks the last move: how far it went and what lies in between. */
      function moved() {
        if (!plane) return;
        to.set(plane.x, plane.y, plane.z);
        farthest = Math.max(farthest, from.distanceTo(to));
        crossed += crossings(from, to);
        from.copy(to);
      }
      // Each touch belongs to one move, so between two of them the plane moves once at most.
      const touch: Solids["touch"] = (...ball) => {
        moved();
        return solids.touch(...ball);
      };
      const world = { solids: { ...solids, touch }, limit };
      let hits = 0;
      let flights = 0;
      while (flights < FLIGHTS) {
        const x = (random() - 0.5) * 1600;
        const z = (random() - 0.5) * 1600;
        const heading = random() * 2 * Math.PI;
        if (collider.insideFootprint(x, z)) continue;
        const label = `flight ${flights++} from ${x.toFixed(1)}, ${z.toFixed(1)} at ${heading.toFixed(2)}`;
        plane = undefined;
        plane = launchPlane({ x, z }, heading, world);
        from.set(plane.x, plane.y, plane.z);
        farthest = crossed = 0;
        const standstill = createStandstill();
        let lowest = Infinity;
        let nearest = Infinity;
        let longest = 0;
        for (let step = 0; step < STEPS; step++) {
          const now = input(step, random);
          stepPlane(plane, now, world);
          moved();
          if (plane.bump > 4) hits++;
          lowest = Math.min(lowest, plane.y - groundAt(plane.x, plane.z));
          nearest = Math.min(nearest, toPlant(plane));
          longest = Math.max(longest, standstill(plane, now.forward > 0));
        }
        expect(crossed, label).toBe(0);
        expect(farthest, `${label}: longest move`).toBeLessThanOrEqual(PLANE_RADIUS);
        expect(lowest, label).toBeGreaterThan(0.95 * PLANE_RADIUS);
        expect(nearest, label).toBeGreaterThan(0.9 * PLANE_RADIUS);
        expect(longest, `${label}: longest standstill in s`).toBeLessThanOrEqual(0.5);
      }
      // The flights did meet something.
      expect(hits).toBeGreaterThan(most);
    },
    120_000,
  );

  it("REQ-071 CR-15: 900 parachutes over the houses never rise, touch nothing and all land", () => {
    let seed = 71;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const world: GlideWorld = {
      groundAt,
      touches: (x, y, z, radius) => solids.touch(x, y, z, radius) > 0,
      canStand: (x, z) => area.contains(x, z) && isStandable(collider, x, z, RADIUS),
      topAt: (x, z) => Math.max(solids.roofTop(x, z, RADIUS), solids.treeTop(x, z)),
      inside: area.contains,
    };
    const stuck: string[] = [];
    let drifted = 0;
    // REQ-073: a long search goes on in the next steps, as in the game.
    let waited = 0;
    let left = 0;
    const search: ChuteSearch = { more: () => --left > 0 };
    for (let drop = 0; drop < 900;) {
      const x = (random() - 0.5) * 1600;
      const z = (random() - 0.5) * 1600;
      // Two of three start over a house, from just above its roof up to 12 m, so that most drift.
      if (!area.contains(x, z) || (drop % 3 > 0 && !collider.insideFootprint(x, z))) continue;
      solids.prepare(x, z);
      const y = Math.max(world.topAt(x, z), groundAt(x, z) + 3) + 0.5 + random() * 12;
      const input: ChuteInput = {
        strafe: Math.floor(random() * 3) - 1,
        forward: Math.floor(random() * 3) - 1,
        yaw: random() * 2 * Math.PI,
      };
      const label = `drop ${drop++} from ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`;
      let chute: Chute = { x, y, z, heading: input.yaw, lean: 0, steps: 0, target: undefined };
      let [rose, crossed, landed, drifts] = [0, 0, false, false];
      while (!landed) {
        solids.prepare(chute.x, chute.z);
        left = 200;
        const next = steerChute(chute, input, world, search);
        if (search.ways) waited++;
        landed = next.landed;
        if (next.chute.steps === LONGEST_STEPS) {
          stuck.push(label);
          break;
        }
        rose = Math.max(rose, next.chute.y - chute.y);
        crossed += crossings(
          from.set(chute.x, chute.y + 1, chute.z),
          to.set(next.chute.x, next.chute.y + 1, next.chute.z),
        );
        if (next.chute.target) drifts = true;
        chute = next.chute;
      }
      if (drifts) drifted++;
      expect(rose, label).toBeLessThanOrEqual(0);
      expect(crossed, label).toBe(0);
      if (landed) expect(world.canStand(chute.x, chute.z), label).toBe(true);
    }
    expect(drifted).toBeGreaterThan(300);
    expect(waited).toBeGreaterThan(100);
    expect(stuck).toEqual([]);
  }, 180_000);
});
