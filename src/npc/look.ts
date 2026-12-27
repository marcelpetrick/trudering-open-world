// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Original low-poly geometry for NPC people. Every model faces +z and stands on y = 0. The cars have
 * their own models (carForms.ts).
 */
import { BufferGeometry, Float32BufferAttribute } from "three";

type Vec3 = readonly [number, number, number];

interface Style {
  readonly colour: Vec3;
  readonly extra: Readonly<Record<string, number>>;
}

class Builder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly extra = new Map<string, number[]>();

  /**
   * Adds a flat quad a-b-c-d with an area above 0, turned so that its normal points away from
   * `centre`.
   */
  quad(corners: readonly Vec3[], centre: Vec3, style: Style) {
    const [a, b, c, d] = corners as [Vec3, Vec3, Vec3, Vec3];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    let n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const [mx, my, mz] = [
      (a[0] + c[0]) / 2 - centre[0],
      (a[1] + c[1]) / 2 - centre[1],
      (a[2] + c[2]) / 2 - centre[2],
    ];
    const outward = n[0] * mx + n[1] * my + n[2] * mz >= 0;
    const length = Math.hypot(...n);
    n = outward
      ? [n[0] / length, n[1] / length, n[2] / length]
      : [-n[0] / length, -n[1] / length, -n[2] / length];
    const order = outward ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const point of order) {
      this.positions.push(...point);
      this.normals.push(...n);
      this.colours.push(...style.colour);
      for (const [name, value] of Object.entries(style.extra)) {
        const values = this.extra.get(name) ?? [];
        values.push(value);
        this.extra.set(name, values);
      }
    }
  }

  /**
   * Adds a six-sided block from its bottom and top rectangles, each given as
   * [x0, x1, z0, z1] at heights y0 and y1, with one style on all its sides.
   */
  block(
    bottom: readonly [number, number, number, number],
    y0: number,
    top: readonly [number, number, number, number],
    y1: number,
    style: Style,
  ) {
    const corner = (r: typeof bottom, y: number, i: number): Vec3 => [
      i === 0 || i === 3 ? r[0] : r[1],
      y,
      i < 2 ? r[2] : r[3],
    ];
    const low = [0, 1, 2, 3].map((i) => corner(bottom, y0, i));
    const high = [0, 1, 2, 3].map((i) => corner(top, y1, i));
    const centre: Vec3 = [
      (bottom[0] + bottom[1] + top[0] + top[1]) / 4,
      (y0 + y1) / 2,
      (bottom[2] + bottom[3] + top[2] + top[3]) / 4,
    ];
    const sides = [
      low,
      high,
      [low[0], low[3], high[3], high[0]],
      [low[1], low[2], high[2], high[1]],
      [low[0], low[1], high[1], high[0]],
      [low[3], low[2], high[2], high[3]],
    ];
    for (const corners of sides) this.quad(corners as Vec3[], centre, style);
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colours, 3));
    for (const [name, values] of this.extra)
      geometry.setAttribute(name, new Float32BufferAttribute(values, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const WHITE: Vec3 = [1, 1, 1];

/**
 * Which part of a figure swings: legs about the hips, arms about the shoulders. The right arm has an
 * elbow (REQ-088): its forearm swings with it and folds. The left one holds the leash of a dog.
 */
export const LIMB = {
  ...{ body: 0, leftLeg: 1, rightLeg: 2, leftArm: 3, rightArm: 4 },
  rightForearm: 5,
} as const;
/** Which colour a figure vertex takes. */
export const PART = { skin: 0, top: 1, legs: 2, shoes: 3, hair: 4 } as const;
export const HIP_HEIGHT = 0.9;
export const SHOULDER_HEIGHT = 1.4;
export const ELBOW_HEIGHT = 1.1;
/** A folded forearm turns inwards by so many metres for each rad and each metre of its length. */
export const FOLD_INWARDS = 0.215;
/** The arms are so far (m) from the middle, and their hands so high when they hang. */
const ARM_SIDE = 0.245;
const HAND_HEIGHT = 0.78;
/** The forearm goes on above the elbow, so that a folded arm has no gap there. */
const OVERLAP = 0.05;
/** The mouth of a figure. */
export const MOUTH: Vec3 = [0, 1.53, 0.1];

/**
 * REQ-088: the right hand in the frame of its person (x to their left, z ahead), for an arm that is
 * raised and an elbow that is folded by these angles (rad). The shader of the people calculates the
 * same (npc/index.ts).
 */
export function handAt(raise: number, fold: number): [number, number, number] {
  const [upper, fore] = [SHOULDER_HEIGHT - ELBOW_HEIGHT, ELBOW_HEIGHT - HAND_HEIGHT];
  return [
    FOLD_INWARDS * fold * fore - ARM_SIDE,
    SHOULDER_HEIGHT - upper * Math.cos(raise) - fore * Math.cos(raise + fold),
    upper * Math.sin(raise) + fore * Math.sin(raise + fold),
  ];
}

export function createFigureGeometry(): BufferGeometry {
  const builder = new Builder();
  const box = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    limb: number,
    part: number,
  ) => {
    const rect = [x0, x1, z0, z1] as const;
    builder.block(rect, y0, rect, y1, { colour: WHITE, extra: { limb, part } });
  };
  for (const [side, leg, arm] of [
    [1, LIMB.leftLeg, LIMB.leftArm],
    [-1, LIMB.rightLeg, LIMB.rightArm],
  ] as const) {
    const [l0, l1] = [side * 0.03, side * 0.17].sort((a, b) => a - b) as [number, number];
    box(l0, l1, 0.08, HIP_HEIGHT, -0.08, 0.08, leg, PART.legs);
    box(l0, l1, 0, 0.08, -0.08, 0.12, leg, PART.shoes);
    const [a0, a1] = [side * 0.2, side * 0.29].sort((a, b) => a - b) as [number, number];
    const bottom = arm === LIMB.rightArm ? ELBOW_HEIGHT : HAND_HEIGHT;
    box(a0, a1, bottom, 1.42, -0.06, 0.06, arm, PART.top);
  }
  const elbow = ELBOW_HEIGHT + OVERLAP;
  box(-0.29, -0.2, HAND_HEIGHT, elbow, -0.06, 0.06, LIMB.rightForearm, PART.top);
  box(-0.2, 0.2, 0.88, 1.45, -0.11, 0.11, LIMB.body, PART.top);
  box(-0.1, 0.1, 1.45, 1.7, -0.11, 0.1, LIMB.body, PART.skin);
  box(-0.11, 0.11, 1.66, 1.75, -0.12, 0.11, LIMB.body, PART.hair);
  return builder.geometry();
}
