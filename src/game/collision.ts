// SPDX-License-Identifier: GPL-3.0-or-later
/** A point in the local frame: x east, z south (z = -north), in metres. */
export interface Point {
  x: number;
  z: number;
}

/** Radius of a tree trunk as a collision circle, in metres. */
export const TRUNK_RADIUS = 0.25;
/** Edge of a spatial grid cell in metres. */
const CELL = 4;
/** Push passes per move; more than one resolves inner corners. */
const PASSES = 4;
/** Allowed rounding error when checking that a capsule is clear. */
const TOLERANCE = 1e-6;

/**
 * Reads collision.bin: little-endian uint32 ring count, then per ring a uint16 point
 * count and that many (float32 x, float32 z) pairs. Outer rings have a positive
 * shoelace area in (x, z), holes a negative one.
 */
export function parseCollision(bytes: ArrayBuffer): Point[][] {
  const data = new DataView(bytes);
  const need = (end: number, ring: number) => {
    if (end > data.byteLength) throw new Error(`Collision data ends inside ring ${ring}.`);
  };
  need(4, 0);
  const count = data.getUint32(0, true);
  const rings: Point[][] = [];
  let offset = 4;
  for (let ring = 0; ring < count; ring++) {
    need(offset + 2, ring);
    const points = data.getUint16(offset, true);
    offset += 2;
    if (points < 3) {
      throw new Error(`Collision ring ${ring} has ${points} points; a footprint needs at least 3.`);
    }
    need(offset + points * 8, ring);
    const ringPoints: Point[] = [];
    for (let point = 0; point < points; point++, offset += 8) {
      ringPoints.push({ x: data.getFloat32(offset, true), z: data.getFloat32(offset + 4, true) });
    }
    rings.push(ringPoints);
  }
  if (offset !== data.byteLength) {
    throw new Error(`Collision data has ${data.byteLength - offset} extra bytes.`);
  }
  return rings;
}

interface Wall {
  ax: number;
  az: number;
  dx: number;
  dz: number;
  /** Unit normal pointing out of the footprint (to the right of the edge). */
  nx: number;
  nz: number;
  mark: number;
}

interface Trunk extends Point {
  mark: number;
}

interface Ring {
  walls: Wall[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface Cell {
  walls: Wall[];
  trunks: Trunk[];
  rings: Ring[];
}

export interface Collider {
  /** True if (x, z) is inside a footprint (non-zero winding, so holes count as outside). */
  insideFootprint: (x: number, z: number) => boolean;
  /** Free distance from (x, z) to the nearest wall or trunk surface, at most range. */
  clearance(x: number, z: number, range: number): number;
  /**
   * Moves a circle of the given radius from prev to (x, z): pushes it out of walls and
   * trunks, and keeps prev if no free place is found (for example a gap narrower than
   * the circle).
   */
  resolve(
    prevX: number,
    prevZ: number,
    x: number,
    z: number,
    radius: number,
    observe?: (obstacle: SceneObstacle) => void,
  ): Point;
  /** Takes the trunk of a felled tree away (REQ-059); `x` and `z` are its place in the data. */
  readonly removeTrunk: (x: number, z: number) => void;
}

/** The walls of a closed ring, from each point to the next; zero-length walls are dropped. */
function wallsOf(ring: readonly Point[]): Wall[] {
  const walls: Wall[] = [];
  let a = ring.at(-1);
  if (!a) return walls;
  for (const b of ring) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (length > 0)
      walls.push({ ax: a.x, az: a.z, dx, dz, nx: dz / length, nz: -dx / length, mark: 0 });
    a = b;
  }
  return walls;
}

function closestOnWall(wall: Wall, x: number, z: number): Point {
  const along = ((x - wall.ax) * wall.dx + (z - wall.az) * wall.dz) / (wall.dx ** 2 + wall.dz ** 2);
  const t = Math.min(Math.max(along, 0), 1);
  return { x: wall.ax + t * wall.dx, z: wall.az + t * wall.dz };
}

/** Winding number of a closed ring around (x, z). */
function winding(ring: Ring, x: number, z: number): number {
  let count = 0;
  for (const wall of ring.walls) {
    const side = wall.dx * (z - wall.az) - (x - wall.ax) * wall.dz;
    const bz = wall.az + wall.dz;
    if (wall.az <= z && bz > z && side > 0) count++;
    if (wall.az > z && bz <= z && side < 0) count--;
  }
  return count;
}

export function createCollider(rings: readonly Point[][], trunks: readonly Point[]): Collider {
  const grid = new Map<number, Cell>();
  const cellIndex = (value: number) => Math.floor(value / CELL);
  const key = (cx: number, cz: number) => (cx + 32_768) * 65_536 + (cz + 32_768);

  function eachCell(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    visit: (cell: Cell) => void,
    create: boolean,
  ) {
    for (let cx = cellIndex(minX); cx <= cellIndex(maxX); cx++) {
      for (let cz = cellIndex(minZ); cz <= cellIndex(maxZ); cz++) {
        let cell = grid.get(key(cx, cz));
        if (!cell && create) {
          cell = { walls: [], trunks: [], rings: [] };
          grid.set(key(cx, cz), cell);
        }
        if (cell) visit(cell);
      }
    }
  }

  for (const points of rings) {
    const walls = wallsOf(points);
    const xs = points.map((point) => point.x);
    const zs = points.map((point) => point.z);
    const ring = {
      walls,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
    };
    eachCell(ring.minX, ring.minZ, ring.maxX, ring.maxZ, (cell) => cell.rings.push(ring), true);
    for (const wall of walls) {
      const endX = wall.ax + wall.dx;
      const endZ = wall.az + wall.dz;
      eachCell(
        Math.min(wall.ax, endX),
        Math.min(wall.az, endZ),
        Math.max(wall.ax, endX),
        Math.max(wall.az, endZ),
        (cell) => cell.walls.push(wall),
        true,
      );
    }
  }
  for (const { x, z } of trunks) {
    const trunk = { x, z, mark: 0 };
    eachCell(
      x - TRUNK_RADIUS,
      z - TRUNK_RADIUS,
      x + TRUNK_RADIUS,
      z + TRUNK_RADIUS,
      (cell) => cell.trunks.push(trunk),
      true,
    );
  }

  let query = 0;
  /** Walls and trunks in the cells within range of (x, z), each once. */
  function gather(x: number, z: number, range: number) {
    query++;
    const walls: Wall[] = [];
    const found: Trunk[] = [];
    eachCell(
      x - range,
      z - range,
      x + range,
      z + range,
      (cell) => {
        for (const wall of cell.walls) {
          if (wall.mark !== query) {
            wall.mark = query;
            walls.push(wall);
          }
        }
        for (const trunk of cell.trunks) {
          if (trunk.mark !== query) {
            trunk.mark = query;
            found.push(trunk);
          }
        }
      },
      false,
    );
    return { walls, trunks: found };
  }

  function nearest(near: ReturnType<typeof gather>, x: number, z: number, range: number) {
    let best = range;
    for (const wall of near.walls) {
      const point = closestOnWall(wall, x, z);
      best = Math.min(best, Math.hypot(x - point.x, z - point.z));
    }
    for (const trunk of near.trunks) {
      best = Math.min(best, Math.hypot(x - trunk.x, z - trunk.z) - TRUNK_RADIUS);
    }
    return best;
  }

  function insideFootprint(x: number, z: number) {
    const cell = grid.get(key(cellIndex(x), cellIndex(z)));
    let count = 0;
    for (const ring of cell?.rings ?? []) {
      if (x >= ring.minX && x <= ring.maxX && z >= ring.minZ && z <= ring.maxZ) {
        count += winding(ring, x, z);
      }
    }
    return count !== 0;
  }

  return {
    insideFootprint,
    clearance: (x, z, range) => nearest(gather(x, z, range), x, z, range),
    resolve(prevX, prevZ, x, z, radius, observe) {
      const near = gather(x, z, 2 * radius + TRUNK_RADIUS);
      let px = x;
      let pz = z;
      for (let pass = 0; pass < PASSES; pass++) {
        for (const wall of near.walls) {
          const point = closestOnWall(wall, px, pz);
          const distance = Math.hypot(px - point.x, pz - point.z);
          if (distance >= radius) continue;
          observe?.("wall");
          const ux = distance > 0 ? (px - point.x) / distance : wall.nx;
          const uz = distance > 0 ? (pz - point.z) / distance : wall.nz;
          px += ux * (radius - distance);
          pz += uz * (radius - distance);
        }
        for (const trunk of near.trunks) {
          const distance = Math.hypot(px - trunk.x, pz - trunk.z);
          const free = radius + TRUNK_RADIUS;
          if (distance >= free) continue;
          observe?.("trunk");
          const ux = distance > 0 ? (px - trunk.x) / distance : 1;
          const uz = distance > 0 ? (pz - trunk.z) / distance : 0;
          px += ux * (free - distance);
          pz += uz * (free - distance);
        }
      }
      const clear = nearest(near, px, pz, radius) >= radius - TOLERANCE;
      if (clear && !insideFootprint(px, pz)) return { x: px, z: pz };
      observe?.("blocked");
      return { x: prevX, z: prevZ };
    },
    removeTrunk(x, z) {
      eachCell(
        x - TRUNK_RADIUS,
        z - TRUNK_RADIUS,
        x + TRUNK_RADIUS,
        z + TRUNK_RADIUS,
        (cell) => {
          cell.trunks = cell.trunks.filter((trunk) => trunk.x !== x || trunk.z !== z);
        },
        false,
      );
    },
  };
}
