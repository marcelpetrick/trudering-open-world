// SPDX-License-Identifier: GPL-3.0-or-later
// Hands in a relaxed half-curl: a palm, four fingers and a thumb on the hand bone.
import type { FigureBuilder, Vec3 } from "./builder";
import { skin } from "./cloth";
import { BONES, JOINT_Y, SHOULDER_OUT, SIDES } from "./dimensions";

const X: Vec3 = [1, 0, 0];
const Z: Vec3 = [0, 0, 1];

/** Finger offsets along the palm (forward), base heights below the wrist and lengths (m). */
const FINGERS = [
  { z: 0.026, base: 0.088, length: 0.074, r: 0.0092 },
  { z: 0.008, base: 0.092, length: 0.082, r: 0.0095 },
  { z: -0.01, base: 0.09, length: 0.077, r: 0.009 },
  { z: -0.026, base: 0.084, length: 0.062, r: 0.008 },
] as const;

/** Points along a finger that bends towards the palm by curl radians at each of its 3 joints. */
export function fingerPath(
  start: Vec3,
  side: number,
  length: number,
  curl: number,
  forward = 0,
): Vec3[] {
  const shares = [0.45, 0.3, 0.25];
  const path: Vec3[] = [start];
  let angle = 0;
  let [x, y, z] = start;
  for (const share of shares) {
    angle += curl;
    const step = length * share;
    // Curling turns the finger from straight down towards the palm (-side x) and forward.
    const dx = -side * Math.sin(angle) * step;
    const dy = -Math.cos(angle) * step;
    const dz = forward * step;
    path.push([x + dx / 2, y + dy / 2, z + dz / 2]);
    x += dx;
    y += dy;
    z += dz;
    path.push([x, y, z]);
  }
  return path;
}

export function addHands(b: FigureBuilder) {
  SIDES.forEach((side, i) => {
    const { fore: F, hand: Hd } = BONES.arm[i] as (typeof BONES.arm)[number];
    const x0 = side * SHOULDER_OUT;
    const w = JOINT_Y.wrist;
    const out: Vec3 = [side, 0, 0];
    // The palm: wide front to back, thin across; the back of the hand faces outwards.
    b.tube(
      [
        { c: [x0, w + 0.02, 0], a: 0.028, front: 0.018, back: 0.018, bones: [F, Hd, 0.5] },
        { c: [x0, w, 0], a: 0.03, front: 0.017, back: 0.019, bones: [Hd, F, 0.15] },
        { c: [x0, w - 0.025, 0.002], a: 0.039, front: 0.015, back: 0.02, bones: [Hd, Hd, 0] },
        { c: [x0, w - 0.05, 0.002], a: 0.044, front: 0.014, back: 0.02, bones: [Hd, Hd, 0] },
        {
          c: [x0 - side * 0.002, w - 0.075, 0.001],
          a: 0.045,
          front: 0.013,
          back: 0.018,
          bones: [Hd, Hd, 0],
        },
        {
          c: [x0 - side * 0.004, w - 0.093, 0],
          a: 0.04,
          front: 0.011,
          back: 0.014,
          bones: [Hd, Hd, 0],
        },
      ],
      {
        sides: 18,
        axisA: Z,
        axisB: out,
        exponent: 2.6,
        capEnd: true,
        color: (_a, _r, p) => skin(p, 0.12),
      },
    );
    for (const finger of FINGERS) {
      const path = fingerPath(
        [x0 - side * 0.004, w - finger.base, finger.z],
        side,
        finger.length,
        0.32,
      );
      b.tube(
        path.map((c, k) => {
          const r =
            finger.r * (1 - 0.25 * (k / (path.length - 1))) * (k === path.length - 1 ? 0.55 : 1);
          return { c, a: r, front: r, back: r, bones: [Hd, Hd, 0] as const };
        }),
        { sides: 8, axisA: Z, axisB: out, capEnd: true, color: (_a, _r, p) => skin(p, 0.15) },
      );
    }
    const thumb = fingerPath([x0 - side * 0.012, w - 0.03, 0.036], side, 0.068, 0.22, 0.55);
    b.tube(
      thumb.map((c, k) => {
        const r =
          0.0115 * (1 - 0.3 * (k / (thumb.length - 1))) * (k === thumb.length - 1 ? 0.55 : 1);
        return { c, a: r, front: r, back: r, bones: [Hd, Hd, 0] as const };
      }),
      { sides: 8, axisA: X, axisB: Z, capEnd: true, color: (_a, _r, p) => skin(p, 0.15) },
    );
  });
}
