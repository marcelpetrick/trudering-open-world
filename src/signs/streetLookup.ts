// SPDX-License-Identifier: GPL-3.0-or-later

/** A named road polyline in the local frame (x east, z south), as in signs.json. */
export interface StreetLine {
  name: string;
  points: readonly (readonly [number, number])[];
}

type Segment = readonly [
  name: string,
  order: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
];

const REACH = 25;
const CELL = 25;

function segmentDistance([, , ax, az, bx, bz]: Segment, x: number, z: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSquared = dx * dx + dz * dz;
  const t =
    lengthSquared === 0
      ? 0
      : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / lengthSquared));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}

/** Return a lookup for the street nearest to (x, z) within maxDistance metres, or null. */
export function createStreetLookup(streets: readonly StreetLine[]) {
  const grid = new Map<string, Segment[]>();
  const cell = (value: number) => Math.floor(value / CELL);
  for (const [order, { name, points }] of streets.entries()) {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1] as readonly [number, number];
      const [bx, bz] = points[i] as readonly [number, number];
      const segment: Segment = [name, order, ax, az, bx, bz];
      for (let cx = cell(Math.min(ax, bx)); cx <= cell(Math.max(ax, bx)); cx++) {
        for (let cz = cell(Math.min(az, bz)); cz <= cell(Math.max(az, bz)); cz++) {
          const key = `${cx},${cz}`;
          const cellSegments = grid.get(key);
          if (cellSegments) cellSegments.push(segment);
          else grid.set(key, [segment]);
        }
      }
    }
  }

  return (x: number, z: number, maxDistance = REACH): string | null => {
    let best: string | null = null;
    let bestDistance = Infinity;
    let bestOrder = Infinity;
    for (let cx = cell(x - maxDistance); cx <= cell(x + maxDistance); cx++) {
      for (let cz = cell(z - maxDistance); cz <= cell(z + maxDistance); cz++) {
        for (const segment of grid.get(`${cx},${cz}`) ?? []) {
          const distance = segmentDistance(segment, x, z);
          // On a tie the first listed street wins, whatever cell is searched first.
          const tie = distance === bestDistance && segment[1] < bestOrder;
          if (distance <= maxDistance && (distance < bestDistance || tie)) {
            [best, bestOrder] = segment;
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  };
}

/** Repeat the last answer until intervalMs have passed since the last lookup. */
export function createStreetTicker(
  lookup: (x: number, z: number) => string | null,
  intervalMs = 250,
) {
  let last = -Infinity;
  let name: string | null = null;
  return (x: number, z: number, nowMs: number): string | null => {
    if (nowMs - last >= intervalMs) {
      last = nowMs;
      name = lookup(x, z);
    }
    return name;
  };
}
