// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { CAR_LENGTH, CAR_WIDTH } from "../../../src/car/spec";
import { parseCollision, type Point } from "../../../src/game/collision";
import { heightAt, parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";

import { terrainTriangleHeight } from "../../../src/roads/drape";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries, surfaceHeight } from "../../../src/roads/height";

const world = new URL("../../../web/public/world/turnerschule/", import.meta.url);
function worldBytes(name: string) {
  const data = readFileSync(new URL(name, world));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}
const manifest = JSON.parse(readFileSync(new URL("manifest.json", world), "utf8")) as {
  terrain: TerrainGrid;
  spawn: Record<"car" | "player", [number, number, number, number]>;
  bounds: Record<"xMin" | "zMin" | "xMax" | "zMax", number>;
  area: { circles: [x: number, z: number, radius: number][] };
  files: { streetlife: string };
};
/** The playable circles (REQ-049): the Turnerschule first, then the Markgrafenschule. */
export const areaCircles = manifest.area.circles;
export const areaBounds = manifest.bounds;
const signals = (
  JSON.parse(readFileSync(new URL(manifest.files.streetlife, world), "utf8")) as {
    signals: Point[];
  }
).signals;

/**
 * The index of the traffic signal at (x, z) in streetlife.json. The order changes when the
 * world grows (REQ-049), so tests name a signal by its position.
 */
export function signalAt(x: number, z: number) {
  const index = signals.findIndex((signal) => Math.hypot(signal.x - x, signal.z - z) < 0.001);
  if (index < 0) throw new RangeError(`No signal stands at (${x}, ${z}).`);
  return index;
}
const field = parseTerrain(manifest.terrain, worldBytes("terrain.bin"));
export const terrainAt = ({ x, z }: Point) => heightAt(field, x, z);
export const drawnTerrainAt = ({ x, z }: Point) => terrainTriangleHeight(field, x, z);
const roads = createRoadQueries(parseRoads(worldBytes("roads.bin")).meshes, field);
const groundAt = surfaceHeight(roads.heightAt, field);
export const contactAt = ({ x, z }: Point) => groundAt(x, z);
const rings = parseCollision(worldBytes("collision.bin"));
const footprints = rings.map((points) => {
  const xs = points.map(({ x }) => x);
  const zs = points.map(({ z }) => z);
  return {
    points,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
});

export function insideFootprint({ x, z }: Point) {
  let winding = 0;
  for (const { points, minX, maxX, minZ, maxZ } of footprints) {
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
    let previous = points.at(-1);
    for (const b of points) {
      const a = previous;
      previous = b;
      if (!a) break;
      const height = z - a.z;
      const crosses = a.z > z !== b.z > z;
      if (!crosses) continue;
      const crossingX = a.x + (height * (b.x - a.x)) / (b.z - a.z);
      if (crossingX > x) winding += Math.sign(b.z - a.z);
    }
  }
  return winding !== 0;
}

/**
 * The wall whose edge midpoint lies at (x, z). The ring order in collision.bin changes when the
 * world grows (REQ-049), so scene tests name a wall by its position.
 */
export function wallAt(x: number, z: number) {
  for (const [ring, points] of rings.entries()) {
    for (const [edge, a] of points.entries()) {
      const b = points[(edge + 1) % points.length] as Point;
      if (Math.hypot((a.x + b.x) / 2 - x, (a.z + b.z) / 2 - z) < 0.001) return wall(ring, edge);
    }
  }
  throw new RangeError(`No wall has its midpoint at (${x}, ${z}).`);
}

export function wall(ring: number, edge: number) {
  const points = rings[ring];
  const a = points?.[edge];
  const b = points?.[(edge + 1) % points.length];
  if (!a || !b) throw new RangeError(`Missing footprint ${ring}, edge ${edge}.`);
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const nx = (b.z - a.z) / length;
  const nz = (a.x - b.x) / length;
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  return {
    midpoint: { x: mx, z: mz },
    start(distance: number): SceneGroundStart {
      return { x: mx + distance * nx, z: mz + distance * nz, heading: Math.atan2(-nx, -nz) };
    },
    normalDistance: ({ x, z }: Point) => {
      return (x - mx) * nx + (z - mz) * nz;
    },
    segmentDistance({ x, z }: Point) {
      const projection = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / length ** 2;
      const t = Math.max(0, Math.min(1, projection));
      return Math.hypot(x - (a.x + t * (b.x - a.x)), z - (a.z + t * (b.z - a.z)));
    },
  };
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** A fixed local view of the actor and obstacle, with the distant world outside the frame. */
export function overhead(spec: SceneStart & Pick<SceneSpec, "player" | "car">): SceneCamera {
  const mode = spec.mode === "fly" ? spec.returnTo : spec.mode;
  const actor = mode === "car" ? "car" : "player";
  const [spawnX, , spawnZ] = manifest.spawn[actor];
  const { x, z } = spec[actor] ?? { x: spawnX, z: spawnZ };
  const y = terrainAt({ x, z });
  return { eye: { x, y: y + 18, z: z - 4 }, target: { x, y, z } };
}

export function carCorners(car: SceneGroundStart) {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  return [-CAR_WIDTH / 2, CAR_WIDTH / 2].flatMap((side) =>
    [-CAR_LENGTH / 2, CAR_LENGTH / 2].map((along) => ({
      x: car.x + side * cos + along * sin,
      z: car.z - side * sin + along * cos,
    })),
  );
}

export function bodyDistance(car: SceneGroundStart, point: Point) {
  const dx = point.x - car.x;
  const dz = point.z - car.z;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  return Math.hypot(
    Math.max(0, Math.abs(dx * cos - dz * sin) - CAR_WIDTH / 2),
    Math.max(0, Math.abs(dx * sin + dz * cos) - CAR_LENGTH / 2),
  );
}
