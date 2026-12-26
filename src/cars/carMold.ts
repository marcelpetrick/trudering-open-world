// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Collects the triangles of one car (REQ-077). The parts are grids of points; points at one place in
 * one smoothing group share their normal, so a body made of many grids shades as one surface. The
 * order of the vertices and triangles depends only on the calls, never on the values, so that every
 * body type has the same triangles (see carForms.ts).
 */
import type * as finishes from "./carFinish";
import type { Vec3 } from "./carSkin";

/** What a surface is made of. */
export * as FINISH from "./carFinish";
export type Finish = (typeof finishes)[keyof typeof finishes];

/**
 * The parts that move, break, light up or come off, by their number in `piece`. Lamps and bumpers
 * have the order of CarDamage: front left, front right, rear left, rear right.
 */
export const PIECE = {
  body: 0,
  lamp: 1,
  bumper: 5,
  wheel: 7,
  driver: 11,
  stoplamp: 12,
  ground: 13,
  sign: 14,
} as const;
/** The large smooth surfaces: the body, the cabin with the roof, the housings with the floor. */
export const SMOOTH = { body: 1, cabin: 2, housing: 3 } as const;
/** The panes: windscreen, rear window, windows on the right (x < 0) and on the left. */
export const PANE = { front: 1, rear: 2, lowX: 3, highX: 4 } as const;

export interface Look {
  readonly finish: Finish;
  readonly piece?: number;
  /** Glass has a number, and its triangles come last. */
  readonly pane?: number;
  /** Grids of one group are one smooth surface; without a number the grid is one of its own. */
  readonly smooth?: number;
  /** How much light reaches a point (0 to 1), or its place on a lamp or a plate (see pack). */
  readonly light?: (point: Vec3, row: number, column: number) => number;
  /** At the end with the glass, although it is none: a wreck leaves out the ground under it too. */
  readonly last?: boolean;
  /** The exact normal of a point where it is known; else it comes from the triangles. */
  readonly normalAt?: (point: Vec3, row: number, column: number) => Vec3 | undefined;
  /** The rows that are one point, as the middle of a disc: one triangle of each cell there is left out. */
  readonly tip?: "first" | "last" | "both";
  /** The finish of single points, where it is not that of the grid. */
  readonly finishAt?: (row: number, column: number) => Finish;
}

/** A place on a lamp, a plate or a grille, both values from 0 to 1, in one number. */
export const pack = (u: number, v: number): number => Math.round(u * 1000) + v * 0.998;

/** The other side of the car: left and right change places. */
const mirrorPiece = (piece: number) => {
  for (const first of [PIECE.lamp, PIECE.wheel])
    if (piece >= first && piece < first + 4) return first + ((piece - first) ^ 1);
  return piece;
};
const mirrorPane = (pane: number) => (pane >= PANE.lowX ? 7 - pane : pane);

export interface CarForm {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly finishes: Uint8Array;
  /** See Look.light. */
  readonly lights: Float32Array;
  readonly pieces: Uint8Array;
  readonly panes: Uint8Array;
  /** The triangles; those that a wreck can leave out, glass and ground, from `glassFrom` on. */
  readonly index: Uint16Array;
  readonly glassFrom: number;
  /** For each vertex the first one that shares its normal. */
  readonly twins: Uint16Array;
  /** The smoothing group of each vertex: SMOOTH, or a higher number for the other parts. */
  readonly groups: Uint16Array;
}

/** Unit normals of the vertices, by the areas of their triangles; twins share theirs. */
export function smoothNormals(
  positions: ArrayLike<number>,
  index: ArrayLike<number>,
  twins: ArrayLike<number>,
  normals: Float32Array,
): void {
  // Value by value: this runs over all triangles in the frame of a crash.
  const at = (i: number) => positions[i] as number;
  const add = (corner: number, x: number, y: number, z: number) => {
    const twin = 3 * (twins[corner] as number);
    normals[twin] = (normals[twin] as number) + x;
    normals[twin + 1] = (normals[twin + 1] as number) + y;
    normals[twin + 2] = (normals[twin + 2] as number) + z;
  };
  normals.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] as number;
    const b = index[t + 1] as number;
    const c = index[t + 2] as number;
    const ux = at(3 * b) - at(3 * a);
    const uy = at(3 * b + 1) - at(3 * a + 1);
    const uz = at(3 * b + 2) - at(3 * a + 2);
    const vx = at(3 * c) - at(3 * a);
    const vy = at(3 * c + 1) - at(3 * a + 1);
    const vz = at(3 * c + 2) - at(3 * a + 2);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    add(a, nx, ny, nz);
    add(b, nx, ny, nz);
    add(c, nx, ny, nz);
  }
  for (let i = 0; i < twins.length; i++) {
    const twin = twins[i] as number;
    if (twin !== i) {
      normals.copyWithin(3 * i, 3 * twin, 3 * twin + 3);
      continue;
    }
    const x = normals[3 * i] as number;
    const y = normals[3 * i + 1] as number;
    const z = normals[3 * i + 2] as number;
    const length = Math.sqrt(x * x + y * y + z * z);
    // A part that this type does not have is a point: any direction will do.
    if (length < 1e-12) normals[3 * i + 1] = 1;
    else {
      normals[3 * i] = x / length;
      normals[3 * i + 1] = y / length;
      normals[3 * i + 2] = z / length;
    }
  }
}

/** Room for the vertices and for the triangle corners of a body with all its parts. */
const [MOST_POINTS, MOST_CORNERS] = [8192, 32768];

export class Mold {
  /** How many vertices there are. */
  private size = 0;
  // Lists of fixed size: growing ones took half of the time that all bodies need to be built.
  private readonly positions = new Float64Array(3 * MOST_POINTS);
  /** The exact normals; 0, 0, 0 where there is none. */
  private readonly exact = new Float32Array(3 * MOST_POINTS);
  private readonly finishes = new Uint8Array(MOST_POINTS);
  private readonly lights = new Float32Array(MOST_POINTS);
  private readonly pieces = new Uint8Array(MOST_POINTS);
  private readonly panes = new Uint8Array(MOST_POINTS);
  private readonly groups = new Uint16Array(MOST_POINTS);
  private readonly solid = { index: new Uint16Array(MOST_CORNERS), count: 0 };
  private readonly glass = { index: new Uint16Array(MOST_CORNERS), count: 0 };
  private nextGroup = 10;

  /**
   * A surface through the points. Seen from outside, the columns run to the left when the rows run
   * down (or the other way round for both).
   */
  grid(rows: readonly (readonly Vec3[])[], look: Look): void {
    const { finish, piece = 0, pane = 0, smooth = this.nextGroup++ } = look;
    const { light, finishAt, normalAt, tip, last = pane > 0 } = look;
    const start = this.size;
    const width = (rows[0] as readonly Vec3[]).length;
    rows.forEach((row, r) => {
      row.forEach((point, c) => {
        const i = this.size++;
        const normal = normalAt?.(point, r, c);
        if (normal) this.exact.set(normal, 3 * i);
        this.positions.set(point, 3 * i);
        this.finishes[i] = finishAt?.(r, c) ?? finish;
        this.lights[i] = light?.(point, r, c) ?? 1;
        this.pieces[i] = piece;
        this.panes[i] = pane;
        this.groups[i] = smooth;
      });
    });
    // The last corner gives a triangle its finish: here the same for both halves of a cell.
    const list = last ? this.glass : this.solid;
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let c = 0; c + 1 < width; c++) {
        const a = start + r * width + c;
        const [b, d] = [a + 1, a + width];
        if (r > 0 || tip === undefined || tip === "last") this.triangle(list, a, b, d);
        if (r + 2 < rows.length || tip === undefined || tip === "first")
          this.triangle(list, b, d + 1, d);
      }
    }
  }

  private triangle(list: Mold["solid"], a: number, b: number, c: number): void {
    list.index[list.count++] = a;
    list.index[list.count++] = b;
    list.index[list.count++] = c;
  }

  /** Adds the mirror image (x to -x) of everything so far. */
  mirror(): void {
    const { positions, exact, size } = this;
    for (const list of [this.finishes, this.lights, this.groups]) list.copyWithin(size, 0, size);
    for (const list of [positions, exact]) list.copyWithin(3 * size, 0, 3 * size);
    for (let i = size; i < 2 * size; i++) {
      positions[3 * i] = 0 - (positions[3 * i] as number);
      exact[3 * i] = 0 - (exact[3 * i] as number);
      this.pieces[i] = mirrorPiece(this.pieces[i - size] as number);
      this.panes[i] = mirrorPane(this.panes[i - size] as number);
    }
    for (const list of [this.solid, this.glass]) {
      const { index, count } = list;
      const at = (t: number) => size + (index[t] as number);
      for (let t = 0; t < count; t += 3) this.triangle(list, at(t + 1), at(t), at(t + 2));
    }
    this.size = 2 * size;
  }

  /** For each vertex the first one at its place (to 0.1 mm) and in its group. */
  private twins(): Uint16Array {
    const { size, groups } = this;
    const places = new Int32Array(3 * size);
    for (let i = 0; i < places.length; i++)
      places[i] = Math.round((this.positions[i] as number) * 1e4);
    const twins = new Uint16Array(size);
    // The last vertex of each hash, and the one before it with the same hash.
    const last = new Int32Array(4096).fill(-1);
    const before = new Int32Array(size);
    const same = (i: number, k: number) =>
      groups[i] === groups[k] &&
      places[3 * i] === places[3 * k] &&
      places[3 * i + 1] === places[3 * k + 1] &&
      places[3 * i + 2] === places[3 * k + 2];
    for (let i = 0; i < size; i++) {
      const mixed =
        Math.imul(places[3 * i] as number, 73856093) ^
        Math.imul(places[3 * i + 1] as number, 19349663) ^
        Math.imul(places[3 * i + 2] as number, 83492791) ^
        (groups[i] as number);
      const hash = (mixed ^ (mixed >>> 15)) & 4095;
      let other = last[hash] as number;
      while (other >= 0 && !same(i, other)) other = before[other] as number;
      twins[i] = other < 0 ? i : (twins[other] as number);
      before[i] = last[hash] as number;
      last[hash] = i;
    }
    return twins;
  }

  form(): CarForm {
    const { size, solid, glass, exact } = this;
    const positions = Float32Array.from(this.positions.subarray(0, 3 * size));
    const index = new Uint16Array(solid.count + glass.count);
    index.set(solid.index.subarray(0, solid.count));
    index.set(glass.index.subarray(0, glass.count), solid.count);
    const twins = this.twins();
    const normals = new Float32Array(positions.length);
    smoothNormals(positions, index, twins, normals);
    for (let at = 0; at < normals.length; at += 3)
      if (exact[at] || exact[at + 1] || exact[at + 2]) normals.set(exact.subarray(at, at + 3), at);
    return {
      ...{ positions, normals, index, twins, glassFrom: solid.count },
      finishes: this.finishes.slice(0, size),
      lights: this.lights.slice(0, size),
      pieces: this.pieces.slice(0, size),
      panes: this.panes.slice(0, size),
      groups: this.groups.slice(0, size),
    };
  }
}
