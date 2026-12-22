// SPDX-License-Identifier: GPL-3.0-or-later
import type { RoadSurface } from "../roads/height";
import { CAR_STEP_SECONDS, type CarState } from "./physics";
import {
  createCarCollisionGrid,
  type CarCollisionGrid,
  type CollisionRing,
  type CrashContact,
} from "./collision";
import type { StreetLifeData } from "../street/furniture";
import { redHatchback, type VehicleSpec } from "./spec";

export interface RoadProbe {
  readonly surfaceAt: (x: number, z: number) => RoadSurface;
  readonly groundAt: (x: number, z: number) => number;
}

/** Side and end of the car at which each tyre stands. */
const TYRES = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

/** Crossing a raised sidewalk edge; grade changes and flush crossings are free. */
export function kerbContact(
  before: CarState,
  after: CarState,
  road: RoadProbe,
  spec: Pick<VehicleSpec, "track" | "wheelBase"> = redHatchback,
): CrashContact | undefined {
  const x = after.x - before.x;
  const z = after.z - before.z;
  const distance = Math.hypot(x, z);
  if (distance < 1e-6) return;
  const at = (car: CarState, side: number, along: number) =>
    [
      car.x + side * Math.cos(car.heading) + along * Math.sin(car.heading),
      car.z - side * Math.sin(car.heading) + along * Math.cos(car.heading),
    ] as const;
  const contacts = TYRES.flatMap(([sideways, end]): CrashContact[] => {
    const side = (sideways * spec.track) / 2;
    const along = (end * spec.wheelBase) / 2;
    const from = at(before, side, along);
    const point = at(after, side, along);
    const fromSurface = road.surfaceAt(...from);
    const toSurface = road.surfaceAt(...point);
    const crossing =
      fromSurface === "carriageway" &&
      toSurface === "sidewalk" &&
      road.groundAt(...point) - road.groundAt(...from) >= 0.04;
    const [px, pz] = point;
    const r = 0.16;
    const across = (lx: number, lz: number, hx: number, hz: number) => {
      const first = road.surfaceAt(lx, lz);
      const last = road.surfaceAt(hx, hz);
      if (first === last || first === "other" || last === "other") return 0;
      const rise = road.groundAt(lx, lz) - road.groundAt(hx, hz);
      return Math.abs(rise) < 0.04 ? 0 : rise;
    };
    const nx = across(px - r, pz, px + r, pz);
    const nz = across(px, pz - r, px, pz + r);
    const length = Math.hypot(nx, nz);
    if (!crossing && length === 0) return [];
    const normal =
      length > 0
        ? ([nx / length, nz / length] as const)
        : ([-x / distance, -z / distance] as const);
    const impactSpeed = crossing
      ? Math.max(0, -(x * normal[0] + z * normal[1]) / CAR_STEP_SECONDS)
      : 0;
    const slideSpeed = Math.abs(x * normal[1] - z * normal[0]) / CAR_STEP_SECONDS;
    if (!crossing && slideSpeed < 1) return [];
    return [{ kind: "kerb", point, normal, impactSpeed, slideSpeed }];
  });
  return contacts.sort((a, b) => b.impactSpeed - a.impactSpeed)[0];
}

/** Adds mapped barriers and thin posts to the same swept collision grid as walls and trunks. */
export function withStreetObstacles(
  grid: CarCollisionGrid,
  street: StreetLifeData,
): CarCollisionGrid {
  const fences: CollisionRing[] = [...street.fences, ...street.hedges].flatMap(
    ({ p, h }, barrier) =>
      p.flatMap(([ax, az], i): CollisionRing[] => {
        const end = p[i + 1];
        if (!end) return [];
        const [x, z] = end;
        const length = Math.hypot(x - ax, z - az);
        if (length < 0.01 || h < 0.2) return [];
        const width = barrier < street.fences.length ? 0.025 : 0.4;
        const dx = ((z - az) / length) * width;
        const dz = ((ax - x) / length) * width;
        return [
          [
            [ax + dx, az + dz],
            [x + dx, z + dz],
            [x - dx, z - dz],
            [ax - dx, az - dz],
          ],
        ];
      }),
  );
  const posts = [
    ...street.lamps.map(([x, z]) => ({ x, z, radius: 0.07 })),
    ...street.signs.map(([x, z]) => ({ x, z, radius: 0.04 })),
    ...street.bollards.map(([x, z]) => ({ x, z, radius: 0.08 })),
    ...street.signals.map(({ x, z }) => ({ x, z, radius: 0.075 })),
  ];
  const cells = new Map(grid.cells);
  for (const added of [
    createCarCollisionGrid(fences, [], grid.cellSize, "fence"),
    createCarCollisionGrid([], posts, grid.cellSize, "post"),
  ]) {
    for (const [key, items] of added.cells) cells.set(key, [...(cells.get(key) ?? []), ...items]);
  }
  return { ...grid, cells };
}
