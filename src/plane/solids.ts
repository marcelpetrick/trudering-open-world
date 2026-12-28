// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the toy airplane cannot fly through (REQ-057): the ground, the drawn triangles of the
 * houses (walls, roofs, chimneys) and the trees and bushes. A ball asks how deep it sits in the
 * nearest surface and in which direction it gets out.
 *
 * The houses come from the shadow cells, which hold every triangle in world space already. A cell
 * is sorted into squares, and a patch of trees gets its shapes, when the plane first comes near.
 */
import type { BufferGeometry } from "three";
import { TRUNK_RADIUS } from "../game/collision";
import { plantShape, type HeightAt, type PlantRecord } from "../trees/instances";
import { treeOutlines } from "./outline";

export interface SolidSource {
  /** Plain triangles in world space, with their bounding spheres (shadowCells). */
  readonly houses: readonly BufferGeometry[];
  readonly plants: readonly PlantRecord[];
  readonly groundAt: HeightAt;
}

/** Edge of a square of house triangles and of a patch of plants, in metres. */
const SQUARE = 4;
const PATCH = 64;
/** House cells this near are sorted at once; one more per call is sorted ahead of the plane. */
const NEAR = 30;
const AHEAD = 90;
/** So high over the ground (m) no slope beside it is as high, so wall() asks for one height, not six. */
const HIGH = 2;
/** No drawn plant is wider than this share of its height, measured from its foot. */
const PLANT_REACH = 0.8;
/** The ground is felt at this share of the radius to each side: the tangent point at 45°. */
const SIDE = Math.SQRT1_2;

interface Squares {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  /** Where the triangles of a square start in `items`; one more entry closes the last square. */
  start: Uint32Array;
  /** First value of each triangle in `position`. */
  items: Uint32Array;
}

interface House {
  x: number;
  z: number;
  reach: number;
  position: ArrayLike<number>;
  squares?: Squares;
}

interface Plant {
  x: number;
  y: number;
  z: number;
  /** The leaning axis of the trunk, a unit vector. */
  ax: number;
  ay: number;
  az: number;
  height: number;
  width: number;
  widest: number;
  outline: Float64Array;
}

function sortTriangles(p: ArrayLike<number>): Squares {
  // West, east, north and south end of each triangle, then the squares these lie in.
  const ends = new Float32Array((p.length / 9) * 4);
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let t = 0, e = 0; t < p.length; t += 9, e += 4) {
    const ax = p[t] as number;
    const az = p[t + 2] as number;
    const bx = p[t + 3] as number;
    const bz = p[t + 5] as number;
    const cx = p[t + 6] as number;
    const cz = p[t + 8] as number;
    minX = Math.min(minX, (ends[e] = Math.min(ax, bx, cx)));
    maxX = Math.max(maxX, (ends[e + 1] = Math.max(ax, bx, cx)));
    minZ = Math.min(minZ, (ends[e + 2] = Math.min(az, bz, cz)));
    maxZ = Math.max(maxZ, (ends[e + 3] = Math.max(az, bz, cz)));
  }
  const cols = Math.floor((maxX - minX) / SQUARE) + 1;
  const rows = Math.floor((maxZ - minZ) / SQUARE) + 1;
  const start = new Uint32Array(cols * rows + 1);
  // Count per square, turn the counts into starts, then fill from the back of each square.
  for (let e = 0; e < ends.length; e += 4) {
    const x0 = (ends[e] = Math.floor(((ends[e] as number) - minX) / SQUARE));
    const x1 = (ends[e + 1] = Math.floor(((ends[e + 1] as number) - minX) / SQUARE));
    const z0 = (ends[e + 2] = Math.floor(((ends[e + 2] as number) - minZ) / SQUARE));
    const z1 = (ends[e + 3] = Math.floor(((ends[e + 3] as number) - minZ) / SQUARE));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) (start[z * cols + x] as number)++;
    }
  }
  for (let i = 1; i < start.length; i++) start[i] = (start[i] as number) + (start[i - 1] as number);
  const items = new Uint32Array(start[start.length - 1] as number);
  for (let e = 0, t = 0; e < ends.length; e += 4, t += 9) {
    const x1 = ends[e + 1] as number;
    const z1 = ends[e + 3] as number;
    for (let z = ends[e + 2] as number; z <= z1; z++) {
      for (let x = ends[e] as number; x <= x1; x++) items[--(start[z * cols + x] as number)] = t;
    }
  }
  return { minX, minZ, cols, rows, start, items };
}

export function createSolids({ houses: geometries, plants, groundAt }: SolidSource) {
  const houses = geometries.map((geometry): House => {
    // shadowCells computes the sphere of every cell.
    const { center, radius } = geometry.boundingSphere as NonNullable<
      BufferGeometry["boundingSphere"]
    >;
    const position = geometry.getAttribute("position").array;
    return { x: center.x, z: center.z, reach: radius, position };
  });

  /** The house cells within NEAR metres of the last prepare(): all that wall() has to ask. */
  const nearby: House[] = [];

  const patchKey = (px: number, pz: number) => (px + 32_768) * 65_536 + pz + 32_768;
  const seeds = new Map<number, PlantRecord[]>();
  let tallest = 0;
  for (const plant of plants) {
    tallest = Math.max(tallest, plant.height);
    const key = patchKey(Math.floor(plant.x / PATCH), Math.floor(plant.z / PATCH));
    const patch = seeds.get(key);
    if (patch) patch.push(plant);
    else seeds.set(key, [plant]);
  }
  const plantReach = PLANT_REACH * tallest;
  const grown = new Map<number, Plant[]>();
  const NONE: Plant[] = [];

  function grow(record: PlantRecord): Plant {
    const { variant, yaw, lean, width } = plantShape(record);
    const outline = treeOutlines[variant] as Float64Array;
    let widest = 0;
    for (let i = 0; i < outline.length; i += 2) widest = Math.max(widest, outline[i] as number);
    return {
      x: record.x,
      y: groundAt(record.x, record.z),
      z: record.z,
      ax: Math.sin(yaw) * Math.sin(lean),
      ay: Math.cos(lean),
      az: Math.cos(yaw) * Math.sin(lean),
      height: record.height,
      width,
      // The walker's trunks have a fixed radius; no trunk is thinner here (see plantTouch).
      widest: Math.max(widest * width, TRUNK_RADIUS),
      outline,
    };
  }

  function patchAt(px: number, pz: number): Plant[] {
    const key = patchKey(px, pz);
    const known = grown.get(key);
    if (known) return known;
    const patch = seeds.get(key)?.map(grow) ?? NONE;
    grown.set(key, patch);
    return patch;
  }

  /** The deepest contact of the last touch() so far. */
  const contact = { depth: 0, nx: 0, ny: 0, nz: 0 };
  function deepest(depth: number, nx: number, ny: number, nz: number) {
    if (depth <= contact.depth) return;
    contact.depth = depth;
    contact.nx = nx;
    contact.ny = ny;
    contact.nz = nz;
  }

  function touchGround(x: number, y: number, z: number, radius: number) {
    const middle = groundAt(x, z);
    const side = SIDE * radius;
    const east = groundAt(x + side, z);
    const west = groundAt(x - side, z);
    const south = groundAt(x, z + side);
    const north = groundAt(x, z - side);
    const rim = Math.max(east, west, south, north) + side;
    const need = Math.max(middle + radius, rim);
    if (y >= need) return;
    const nx = (west - east) / (2 * side);
    const nz = (north - south) / (2 * side);
    const length = Math.hypot(nx, 1, nz);
    // Along the slanted normal the way out of the ground is shorter than straight up.
    deepest((need - y) / length, nx / length, 1 / length, nz / length);
  }

  /** Deepest contact with one triangle: the vector from its nearest point to the centre. */
  function touchTriangle(
    p: ArrayLike<number>,
    t: number,
    x: number,
    y: number,
    z: number,
    radius: number,
  ) {
    const ax = p[t] as number;
    const ay = p[t + 1] as number;
    const az = p[t + 2] as number;
    const by = p[t + 4] as number;
    const cy = p[t + 7] as number;
    if (Math.max(ay, by, cy) < y - radius || Math.min(ay, by, cy) > y + radius) return;
    const abx = (p[t + 3] as number) - ax;
    const aby = by - ay;
    const abz = (p[t + 5] as number) - az;
    const acx = (p[t + 6] as number) - ax;
    const acy = cy - ay;
    const acz = (p[t + 8] as number) - az;
    const apx = x - ax;
    const apy = y - ay;
    const apz = z - az;
    // Nearest point a + v·ab + w·ac by the regions of the corners, the edges and the face.
    const d1 = abx * apx + aby * apy + abz * apz;
    const d2 = acx * apx + acy * apy + acz * apz;
    const bb = abx * abx + aby * aby + abz * abz;
    const cc = acx * acx + acy * acy + acz * acz;
    const bc = abx * acx + aby * acy + abz * acz;
    const d3 = d1 - bb;
    const d4 = d2 - bc;
    const d5 = d1 - bc;
    const d6 = d2 - cc;
    const va = d3 * d6 - d5 * d4;
    const vb = d5 * d2 - d1 * d6;
    const vc = d1 * d4 - d3 * d2;
    let v = 0;
    let w = 0;
    if (d1 <= 0 && d2 <= 0) {
      // Corner a.
    } else if (d3 >= 0 && d4 <= d3) {
      v = 1;
    } else if (d6 >= 0 && d5 <= d6) {
      w = 1;
    } else if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      v = d1 / (d1 - d3);
    } else if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      w = d2 / (d2 - d6);
    } else if (va <= 0 && d4 >= d3 && d5 >= d6) {
      w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      v = 1 - w;
    } else {
      const sum = va + vb + vc;
      v = vb / sum;
      w = vc / sum;
    }
    const dx = apx - v * abx - w * acx;
    const dy = apy - v * aby - w * acy;
    const dz = apz - v * abz - w * acz;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // A triangle without an area gives no number, and a centre on the face no direction.
    if (!(distance > 0 && distance < radius)) return;
    deepest(radius - distance, dx / distance, dy / distance, dz / distance);
  }

  function touchHouses(x: number, y: number, z: number, radius: number, among = houses) {
    for (const house of among) {
      const { squares } = house;
      if (!squares) continue;
      const { minX, minZ, cols, rows, start, items } = squares;
      const x0 = Math.max(0, Math.floor((x - radius - minX) / SQUARE));
      const x1 = Math.min(cols - 1, Math.floor((x + radius - minX) / SQUARE));
      const z0 = Math.max(0, Math.floor((z - radius - minZ) / SQUARE));
      const z1 = Math.min(rows - 1, Math.floor((z + radius - minZ) / SQUARE));
      for (let row = z0; row <= z1; row++) {
        for (let col = x0; col <= x1; col++) {
          const end = start[row * cols + col + 1] as number;
          for (let i = start[row * cols + col] as number; i < end; i++) {
            touchTriangle(house.position, items[i] as number, x, y, z, radius);
          }
        }
      }
    }
  }

  /** Contact with a plant: a circle against its outline in the plane of its axis. */
  function touchPlant(plant: Plant, x: number, y: number, z: number, radius: number) {
    const dx = x - plant.x;
    const dy = y - plant.y;
    const dz = z - plant.z;
    const up = dx * plant.ax + dy * plant.ay + dz * plant.az;
    if (up > plant.height + radius || up < -radius) return;
    const rx = dx - up * plant.ax;
    const ry = dy - up * plant.ay;
    const rz = dz - up * plant.az;
    const out = Math.sqrt(rx * rx + ry * ry + rz * rz);
    if (out > plant.widest + radius) return;
    const { outline, width, height } = plant;
    let best = Infinity;
    let toOut = 0;
    let toUp = 0;
    let r0 = Math.max(TRUNK_RADIUS, (outline[0] as number) * width);
    let h0 = 0;
    for (let i = 2; i < outline.length; i += 2) {
      const h1 = (outline[i + 1] as number) * height;
      // Like the walker, the plane meets every trunk as a pole of at least TRUNK_RADIUS.
      const r1 =
        i === outline.length - 2 ? 0 : Math.max(TRUNK_RADIUS, (outline[i] as number) * width);
      const dr = r1 - r0;
      const dh = h1 - h0;
      const along = ((out - r0) * dr + (up - h0) * dh) / (dr * dr + dh * dh);
      const share = Math.min(1, Math.max(0, along));
      const qOut = out - r0 - share * dr;
      const qUp = up - h0 - share * dh;
      const distance = qOut * qOut + qUp * qUp;
      if (distance < best) {
        best = distance;
        toOut = qOut;
        toUp = qUp;
      }
      r0 = r1;
      h0 = h1;
    }
    const distance = Math.sqrt(best);
    if (!(distance > 0 && distance < radius)) return;
    const sideways = out > 0 ? toOut / (out * distance) : 0;
    const upwards = toUp / distance;
    deepest(
      radius - distance,
      rx * sideways + plant.ax * upwards,
      ry * sideways + plant.ay * upwards,
      rz * sideways + plant.az * upwards,
    );
  }

  function touchPlants(x: number, y: number, z: number, radius: number) {
    if (tallest === 0) return;
    const reach = plantReach + radius;
    const x1 = Math.floor((x + reach) / PATCH);
    const z1 = Math.floor((z + reach) / PATCH);
    for (let px = Math.floor((x - reach) / PATCH); px <= x1; px++) {
      for (let pz = Math.floor((z - reach) / PATCH); pz <= z1; pz++) {
        const patch = patchAt(px, pz);
        for (const plant of patch) touchPlant(plant, x, y, z, radius);
      }
    }
  }

  const sort = (house: House) => (house.squares = sortTriangles(house.position));

  /**
   * Sorts every house cell within `now` metres and the nearest other one within AHEAD. True when
   * there was one of these others left.
   */
  function sortAround(x: number, z: number, now: number) {
    let next: House | undefined;
    let nearest = AHEAD;
    for (const house of houses) {
      if (house.squares) continue;
      const dx = x - house.x;
      const dz = z - house.z;
      const distance = Math.sqrt(dx * dx + dz * dz) - house.reach;
      if (distance < now) sort(house);
      else if (distance < nearest) {
        nearest = distance;
        next = house;
      }
    }
    if (next) sort(next);
    return next !== undefined;
  }

  return {
    contact,
    groundAt,
    /** REQ-059: the tree at this place fell. What lies on the ground stops no plane and no camera. */
    fell(x: number, z: number) {
      const patch = patchAt(Math.floor(x / PATCH), Math.floor(z / PATCH));
      const index = patch.findIndex((plant) => plant.x === x && plant.z === z);
      if (index >= 0) patch.splice(index, 1);
    },
    /** Call before touch() whenever the ball has moved: sorts the house cells near (x, z). */
    prepare(x: number, z: number) {
      sortAround(x, z, NEAR);
      nearby.length = 0;
      for (const house of houses) {
        const dx = x - house.x;
        const dz = z - house.z;
        if (Math.sqrt(dx * dx + dz * dz) - house.reach < NEAR) nearby.push(house);
      }
    },
    /**
     * Call once per frame while no plane flies: sorts one house cell and grows one patch of plants
     * near the player, the nearest first, so that the take-off finds them ready.
     */
    warmUp(x: number, z: number) {
      if (sortAround(x, z, -Infinity)) return;
      const px = Math.floor(x / PATCH);
      const pz = Math.floor(z / PATCH);
      for (let i = 0; i < 9; i++) {
        const [cx, cz] = [px + (i % 3) - 1, pz + Math.floor(i / 3) - 1];
        if (grown.has(patchKey(cx, cz))) continue;
        patchAt(cx, cz);
        return;
      }
    },
    /**
     * How deep a ball sits in the surface it is deepest in; 0 when it is free. `contact` holds
     * the unit vector out of that surface. It only sees surfaces: the middle of a big house is
     * free too, so a ball must get everywhere in moves shorter than its radius.
     */
    touch(x: number, y: number, z: number, radius: number): number {
      contact.depth = 0;
      touchGround(x, y, z, radius);
      touchHouses(x, y, z, radius);
      touchPlants(x, y, z, radius);
      return contact.depth;
    },
    /**
     * The same for the ground and the houses alone: a camera on the road passes the leaves. It knows
     * the houses within NEAR metres of the last prepare(), as it is asked up to 50 times per picture.
     */
    wall(x: number, y: number, z: number, radius: number): number {
      contact.depth = 0;
      if (y < groundAt(x, z) + HIGH) touchGround(x, y, z, radius);
      touchHouses(x, y, z, radius, nearby);
      return contact.depth;
    },
    /** Top of the highest house triangle in the squares within range of (x, z). */
    roofTop(x: number, z: number, range: number): number {
      let top = -Infinity;
      for (const { squares, position } of houses) {
        if (!squares) continue;
        const { minX, minZ, cols, rows, start, items } = squares;
        const x1 = Math.min(cols - 1, Math.floor((x + range - minX) / SQUARE));
        const z1 = Math.min(rows - 1, Math.floor((z + range - minZ) / SQUARE));
        for (let row = Math.max(0, Math.floor((z - range - minZ) / SQUARE)); row <= z1; row++) {
          for (let col = Math.max(0, Math.floor((x - range - minX) / SQUARE)); col <= x1; col++) {
            const end = start[row * cols + col + 1] as number;
            for (let i = start[row * cols + col] as number; i < end; i++) {
              const t = items[i] as number;
              for (let y = t + 1; y < t + 9; y += 3) top = Math.max(top, position[y] as number);
            }
          }
        }
      }
      return top;
    },
    /** Top of the highest plant whose crown can be over (x, z). */
    treeTop(x: number, z: number): number {
      let top = -Infinity;
      for (let px = -1; px <= 1; px++) {
        for (let pz = -1; pz <= 1; pz++) {
          for (const plant of patchAt(Math.floor(x / PATCH) + px, Math.floor(z / PATCH) + pz)) {
            const away = Math.hypot(plant.x - x, plant.z - z);
            if (away < PLANT_REACH * plant.height) top = Math.max(top, plant.y + plant.height);
          }
        }
      }
      return top;
    },
  };
}

export type Solids = ReturnType<typeof createSolids>;
