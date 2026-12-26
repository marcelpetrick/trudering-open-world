// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The smooth surface of a car body (REQ-077): its outline from above, and how each side leans in with
 * the height. The mesh of the body (carShell.ts) and the parts that lie on it, such as the lamps, use
 * the same surface. Only the left half (x >= 0) is described; the right half is its mirror image.
 */
import { sample, type Curve } from "./carCurve";
import type { CarDesign } from "./carDesigns";
import type { CarShape } from "./carShapes";

export type Vec3 = readonly [number, number, number];

/** How far the flank leans in, by the height from the sill (0) to the shoulder (1). */
const FLANK: Curve = [
  [0, 0.065],
  [0.09, 0.022],
  [0.26, 0.012],
  [0.45, 0],
  [0.6, 0.002],
  [0.68, 0.014],
  [0.85, 0.036],
  [0.94, 0.066],
  [1, 0.11],
];
/** The body gets this much narrower towards its corners. */
const TAPER = 0.045;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The outline is a line from the middle of the nose (u = 0) over the end of its front (1), the corner
 * (to 2), the side (to 3) and the rear corner (to 4) to the middle of the tail (5).
 */
export function createSkin(shape: CarShape, design: CarDesign) {
  const [halfWidth, halfLength] = [shape.width / 2, shape.length / 2];
  const [shoulder, nose, tail, flank] = [design.shoulder, design.nose, design.tail, FLANK].map(
    sample,
  ) as [Sampled, Sampled, Sampled, Sampled];
  const ends = [design.noseEnd, design.tailEnd] as const;
  /** z of the end of each corner, where the straight side begins. */
  const corners = ends.map(([, bow, corner]) => halfLength - bow - corner) as [number, number];
  const side = (z: number) => {
    const out = Math.max(0, Math.abs(z) - 0.5) / (halfLength - 0.5);
    return halfWidth * (1 - TAPER * out ** 2);
  };

  /** One end of the car, v from its middle (0) over the corner (1) to the side (2), as x and z. */
  function end(v: number, which: 0 | 1): [number, number] {
    const [half, bow] = ends[which];
    if (v <= 1) return [half * v, halfLength - bow * v ** 2.2];
    // A curve that leaves the front and reaches the side in their own directions.
    const [x1, z1] = [side(corners[which]), corners[which]];
    const z0 = halfLength - bow;
    const turn = Math.max(z1, z0 - ((2.2 * bow) / half) * (x1 - half));
    const t = v - 1;
    const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
    return [a * half + b * x1 + c * x1, a * z0 + b * turn + c * z1];
  }

  function outline(u: number): [number, number] {
    if (u <= 2) return end(u, 0);
    if (u < 3) {
      const z = mix(corners[0], -corners[1], u - 2);
      return [side(z), z];
    }
    const [x, z] = end(5 - u, 1);
    return [x, -z];
  }

  /** The unit direction out of the body, seen from above. */
  function outward(u: number): [number, number] {
    // On the middle line of the car exactly ahead or back, so that both halves meet.
    if (u === 0 || u === 5) return [0, u === 0 ? 1 : -1];
    const [low, high] = [outline(Math.max(0, u - 0.01)), outline(Math.min(5, u + 0.01))];
    const [dx, dz] = [high[0] - low[0], high[1] - low[1]];
    const length = Math.hypot(dx, dz);
    return [-dz / length, dx / length];
  }

  /** The height of the shoulder; nose and tail are a little higher in their middle. */
  function top(u: number): number {
    const inner = u < 1 ? 1 - u * u : u > 4 ? 1 - (5 - u) ** 2 : 0;
    return shoulder(outline(u)[1]) + design.crown * 0.5 * inner;
  }

  /** What all points above one place of the outline share; kept, because each has many of them. */
  const columns = new Map<number, readonly number[]>();
  function column(u: number): readonly number[] {
    const known = columns.get(u) ?? [...outline(u), ...outward(u), top(u) - design.sill];
    columns.set(u, known);
    return known;
  }

  /** The place on the body at a height, `lift` m outside of it. */
  function at(u: number, y: number, lift = 0): Vec3 {
    const [x, z, nx, nz, high] = column(u) as [number, number, number, number, number];
    const h = (y - design.sill) / high;
    const lean = nx * nx * flank(h) + nz * nz * (nz > 0 ? nose(h) : tail(h));
    return [x - nx * (lean - lift), y, z - nz * (lean - lift)];
  }

  /** The unit normal of the body at a height. */
  function normal(u: number, y: number): Vec3 {
    const step = 0.01;
    const [ax, ay, az] = at(Math.max(0, u - step), y);
    const [bx, by, bz] = at(Math.min(5, u + step), y);
    const [cx, cy, cz] = at(u, y - step);
    const [dx, dy, dz] = at(u, y + step);
    const [px, py, pz] = [bx - ax, by - ay, bz - az];
    const [qx, qy, qz] = [dx - cx, dy - cy, dz - cz];
    const cross = [py * qz - pz * qy, pz * qx - px * qz, px * qy - py * qx] as const;
    const length = Math.hypot(...cross);
    const [nx, ny, nz] = [cross[0] / length, cross[1] / length, cross[2] / length];
    return u === 0 || u === 5 ? [0, ny, nz] : [nx, ny, nz];
  }

  return {
    normal,
    outline,
    outward,
    top,
    at,
    shoulder,
    /** The straight side runs from the first z back to the second. */
    sideFrom: corners[0],
    sideTo: -corners[1],
    /** The u of a place on the straight side. */
    alongside: (z: number) => 2 + (corners[0] - z) / (corners[0] + corners[1]),
  };
}

type Sampled = (at: number) => number;
export type Skin = ReturnType<typeof createSkin>;
