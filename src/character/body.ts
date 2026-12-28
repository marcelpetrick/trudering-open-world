// SPDX-License-Identifier: GPL-3.0-or-later
// The clothed body of the player figure in its bind pose: a zipped canvas jacket, jeans and
// sneakers, with the head and hands from head.ts and hands.ts. All of it is made in code.
import type { BufferGeometry } from "three";
import { FigureBuilder, type Influence, type Ring, type Vec3 } from "./builder";
import { PALETTE, canvas, denim, mix, noise, rib, shade, skin, type Palette } from "./cloth";
import { BONES, HIP_HALF_WIDTH, JOINT_Y, SHOULDER_OUT, SIDES } from "./dimensions";
import { addHands } from "./hands";
import { addHead } from "./head";

/** What a figure wears: the player's clothes, or a uniform (REQ-061). */
export interface Outfit {
  readonly colours: Palette;
  /** Share of the sides of the large tubes and spheres. */
  readonly detail: number;
  /** Adds what is worn over the clothes. */
  readonly extras: (b: FigureBuilder) => void;
}

const X: Vec3 = [1, 0, 0];
const Y: Vec3 = [0, 1, 0];
const Z: Vec3 = [0, 0, 1];

/** Influence of bone b, blended towards bone o by w. */
export const inf = (b: number, o = b, w = 0): Influence => [b, o, w];

const window01 = (x: number, from: number, to: number) =>
  Math.min(Math.max((x - from) / (to - from), 0), 1);
const smooth01 = (t: number) => {
  const k = Math.min(Math.max(t, 0), 1);
  return k * k * (3 - 2 * k);
};
/** 1 inside [from, to], fading to 0 over fade at both ends. */
const band = (x: number, from: number, to: number, fade: number) =>
  Math.min(window01(x, from - fade, from), 1 - window01(x, to, to + fade));

/** Rows of a table: [y, half width, front, back, z of the centre, influence]. */
type Row = readonly [number, number, number, number, number, Influence];

function rings(rows: readonly Row[], x = 0): Ring[] {
  return rows.map(([y, a, front, back, z, bones]) => ({ c: [x, y, z], a, front, back, bones }));
}

const { pelvis: P, spine: S, chest: C, neck: N, head: H } = BONES;

/** Skin binding of cloth on the trunk: over the shoulders it follows the collarbones. */
export function shoulderBones(p: Vec3, ring: Ring): Influence {
  const share = smooth01((Math.abs(p[0]) - 0.12) / 0.06) * smooth01((p[1] - 1.35) / 0.06);
  if (share === 0) return ring.bones;
  return inf(C, BONES.arm[p[0] > 0 ? 0 : 1].clavicle, 0.85 * share);
}

/** The jacket: rolled rib hem, pockets, zip, a seam across the chest and a standing collar. */
function addJacket(b: FigureBuilder, colours: Palette) {
  const rows: Row[] = [
    [0.9, 0.158, 0.094, 0.104, 0, inf(P)],
    [0.874, 0.192, 0.128, 0.126, 0, inf(P)],
    [0.9, 0.192, 0.129, 0.127, 0, inf(P)],
    [0.94, 0.183, 0.124, 0.122, 0, inf(P)],
    [0.99, 0.17, 0.113, 0.113, 0, inf(P, S, 0.2)],
    [1.04, 0.161, 0.105, 0.107, 0, inf(P, S, 0.5)],
    [1.1, 0.159, 0.109, 0.103, 0, inf(S)],
    [1.16, 0.162, 0.117, 0.103, 0, inf(S, C, 0.3)],
    [1.22, 0.166, 0.124, 0.107, 0, inf(S, C, 0.7)],
    [1.28, 0.168, 0.127, 0.111, 0, inf(C)],
    [1.33, 0.17, 0.124, 0.112, 0, inf(C)],
    [1.37, 0.17, 0.114, 0.108, 0, inf(C)],
    [1.405, 0.176, 0.1, 0.096, 0, inf(C)],
    [1.435, 0.172, 0.084, 0.084, -0.004, inf(C)],
    [1.455, 0.157, 0.075, 0.077, -0.006, inf(C)],
    [1.47, 0.11, 0.069, 0.07, -0.008, inf(C)],
    [1.48, 0.084, 0.067, 0.067, -0.008, inf(C, N, 0.15)],
    [1.53, 0.077, 0.068, 0.064, -0.008, inf(C, N, 0.45)],
    [1.548, 0.071, 0.062, 0.059, -0.008, inf(C, N, 0.5)],
    [1.53, 0.062, 0.055, 0.054, -0.008, inf(C, N, 0.5)],
  ];
  const collar = 17;
  b.tube(rings(rows), {
    sides: 64,
    axisA: X,
    axisB: Z,
    exponent: 2.5,
    color: (angle, ring, p) => {
      const [x, y, z] = p;
      // The inner lip of the collar shows the shirt.
      if (ring === rows.length - 1) return colours.shirt;
      if (ring >= collar) return shade(canvas(p, 0.25, colours), 0.92);
      if (ring <= 2 || y < 0.925) return rib(angle, colours);
      const front = z > 0;
      if (front && Math.abs(x) < 0.004) return mix(colours.zipper, colours.jacket, 0.4);
      // Pocket flaps: a slanted opening and the pocket edge.
      const pocketX = Math.abs(x) - 0.105;
      if (front && Math.abs(pocketX) < 0.045 && y > 0.94 && y < 1.07) {
        const slit = Math.abs(y - (1.06 - 0.6 * (pocketX + 0.045)));
        if (slit < 0.004) return shade(colours.rib, 0.7);
        if (Math.abs(pocketX) > 0.041 || y < 0.944) return shade(canvas(p, 0, colours), 0.8);
      }
      // Side seams.
      if (Math.abs(Math.abs(Math.sin(angle)) - 1) < 0.004)
        return shade(canvas(p, 0, colours), 0.85);
      const crease = band(y, 1.0, 1.16, 0.03) * Math.abs(Math.sin(angle)) ** 2;
      return canvas(p, crease * (0.5 + 0.5 * Math.sin(y * 95)), colours);
    },
    // The shoulders of the jacket move with the collarbones.
    bones: shoulderBones,
    push: (angle, ring, p) => {
      if (ring >= collar || ring <= 2) return 0;
      const y = p[1];
      const waist = band(y, 1.0, 1.16, 0.03) * Math.abs(Math.sin(angle)) ** 2;
      const back = band(y, 1.2, 1.32, 0.04) * Math.max(0, -Math.cos(angle)) ** 2;
      return 0.004 * waist * Math.sin(y * 95) + 0.002 * back * Math.sin(Math.sin(angle) * 9);
    },
  });
}

/** Trousers: the seat, then each leg from the hip to the hem over the shoe. */
function addTrousers(b: FigureBuilder, colours: Palette) {
  b.tube(
    rings([
      [1.07, 0.145, 0.09, 0.094, 0, inf(P, S, 0.2)],
      [1.0, 0.152, 0.094, 0.1, 0, inf(P)],
      [0.93, 0.158, 0.096, 0.11, 0, inf(P)],
      [0.875, 0.15, 0.088, 0.106, 0, inf(P)],
      [0.835, 0.1, 0.05, 0.07, 0, inf(P)],
    ]),
    {
      sides: 40,
      axisA: X,
      axisB: Z,
      exponent: 2.4,
      capEnd: true,
      color: (_angle, _ring, p) => denim(p, 0.1, 0, colours),
    },
  );
  SIDES.forEach((side, i) => {
    const { thigh: T, shin: K, foot: F } = BONES.leg[i] as (typeof BONES.leg)[number];
    const rows: Row[] = [
      [1.0, 0.058, 0.07, 0.075, 0, inf(P, T, 0.5)],
      [0.95, 0.07, 0.085, 0.09, 0, inf(P, T, 0.7)],
      [0.9, 0.078, 0.09, 0.094, 0.004, inf(T)],
      [0.84, 0.088, 0.088, 0.094, 0.006, inf(T)],
      [0.76, 0.083, 0.084, 0.088, 0.008, inf(T)],
      [0.68, 0.077, 0.078, 0.08, 0.008, inf(T)],
      [0.61, 0.07, 0.07, 0.072, 0.006, inf(T)],
      [0.56, 0.065, 0.065, 0.066, 0.006, inf(T, K, 0.1)],
      [0.53, 0.062, 0.063, 0.062, 0.008, inf(T, K, 0.3)],
      [0.51, 0.061, 0.063, 0.06, 0.008, inf(T, K, 0.5)],
      [0.49, 0.061, 0.061, 0.06, 0.006, inf(T, K, 0.7)],
      [0.46, 0.062, 0.058, 0.064, 0, inf(T, K, 0.9)],
      [0.42, 0.063, 0.056, 0.068, -0.004, inf(K)],
      [0.36, 0.063, 0.056, 0.068, -0.008, inf(K)],
      [0.3, 0.061, 0.055, 0.064, -0.006, inf(K)],
      [0.24, 0.059, 0.055, 0.06, -0.003, inf(K)],
      [0.18, 0.058, 0.056, 0.058, 0, inf(K)],
      [0.14, 0.059, 0.059, 0.061, 0.002, inf(K, F, 0.2)],
      [0.105, 0.061, 0.063, 0.065, 0.004, inf(K, F, 0.4)],
      [0.118, 0.05, 0.052, 0.054, 0.004, inf(K, F, 0.4)],
    ];
    const x0 = side * HIP_HALF_WIDTH;
    b.tube(rings(rows, x0), {
      sides: 34,
      axisA: X,
      axisB: Z,
      exponent: 2.2,
      color: (angle, ring, p) => {
        const y = p[1];
        // The turned-up hem.
        if (ring === rows.length - 1) return shade(colours.denim, 0.7);
        const front = Math.max(0, Math.cos(angle));
        const wear =
          front * (band(y, 0.66, 0.86, 0.08) * 0.8 + band(y, 0.47, 0.55, 0.05) * 0.9) +
          0.25 * noise([p[0] * 20, y * 6, p[2] * 20]);
        const crease =
          band(y, 0.47, 0.56, 0.03) *
            Math.max(0, -Math.cos(angle)) *
            (0.5 + 0.5 * Math.sin(y * 260)) +
          band(y, 0.105, 0.2, 0.02) * (0.5 + 0.5 * Math.sin(y * 170 + angle * 2));
        return denim(p, wear, crease, colours);
      },
      push: (angle, ring, p) => {
        if (ring >= rows.length - 1) return 0;
        const y = p[1];
        const knee = band(y, 0.47, 0.56, 0.03) * Math.max(0, -Math.cos(angle)) * Math.sin(y * 260);
        const hem = band(y, 0.11, 0.2, 0.02) * Math.sin(y * 170 + angle * 2);
        const thigh =
          band(y, 0.85, 0.95, 0.04) * Math.max(0, Math.cos(angle)) * Math.sin(angle * 5 + y * 40);
        return 0.003 * knee + 0.004 * hem + 0.002 * thigh;
      },
    });
  });
}

/** Sleeves from the shoulder cap to a ribbed cuff over the wrist. */
function addSleeves(b: FigureBuilder, colours: Palette) {
  SIDES.forEach((side, i) => {
    const { clavicle: K, upper: U, fore: F, hand: Hd } = BONES.arm[i] as (typeof BONES.arm)[number];
    const top = JOINT_Y.shoulder;
    const elbow = JOINT_Y.elbow;
    const wrist = JOINT_Y.wrist;
    const rows: Row[] = [
      [top + 0.01, 0.018, 0.024, 0.024, 0, inf(K, U, 0.5)],
      [top + 0.001, 0.036, 0.042, 0.042, 0, inf(K, U, 0.5)],
      [top - 0.003, 0.047, 0.051, 0.051, 0, inf(K, U, 0.6)],
      [top - 0.027, 0.055, 0.059, 0.059, 0, inf(K, U, 0.85)],
      [top - 0.07, 0.055, 0.057, 0.057, 0, inf(U)],
      [top - 0.15, 0.05, 0.051, 0.051, 0, inf(U)],
      [top - 0.21, 0.046, 0.047, 0.047, 0, inf(U)],
      [elbow + 0.04, 0.045, 0.046, 0.046, 0, inf(U, F, 0.2)],
      [elbow + 0.01, 0.044, 0.046, 0.046, 0, inf(U, F, 0.45)],
      [elbow - 0.01, 0.044, 0.046, 0.046, 0, inf(U, F, 0.6)],
      [elbow - 0.04, 0.044, 0.045, 0.045, 0, inf(U, F, 0.85)],
      [elbow - 0.09, 0.043, 0.044, 0.044, 0, inf(F)],
      [elbow - 0.15, 0.041, 0.042, 0.042, 0, inf(F)],
      [wrist + 0.055, 0.039, 0.039, 0.039, 0, inf(F)],
      [wrist + 0.03, 0.039, 0.039, 0.039, 0, inf(F)],
      [wrist + 0.01, 0.039, 0.039, 0.039, 0, inf(F, Hd, 0.1)],
      [wrist + 0.018, 0.032, 0.032, 0.032, 0, inf(F)],
    ];
    const cuff = rows.length - 3;
    // The top of the sleeve leans to the neck, so the shoulder slopes down and out.
    const lean = [0.05, 0.036, 0.014];
    const sleeve = rows.flatMap((row, at) => rings([row], side * (SHOULDER_OUT - (lean[at] ?? 0))));
    b.tube(sleeve, {
      sides: 26,
      axisA: X,
      axisB: Z,
      capStart: true,
      color: (angle, ring, p) => {
        if (ring >= cuff) return rib(angle, colours);
        const y = p[1];
        const inner = band(y, elbow - 0.05, elbow + 0.05, 0.03) * Math.max(0, Math.cos(angle));
        return canvas(p, inner * (0.5 + 0.5 * Math.sin(y * 220)), colours);
      },
      push: (angle, ring, p) => {
        if (ring >= cuff || ring < 3) return 0;
        const y = p[1];
        const inner = band(y, elbow - 0.05, elbow + 0.05, 0.03) * Math.max(0, Math.cos(angle));
        const gather = band(y, wrist + 0.06, wrist + 0.14, 0.02) * Math.sin(y * 150 + angle * 3);
        return 0.003 * inner * Math.sin(y * 220) + 0.0025 * gather;
      },
    });
  });
}

function addNeck(b: FigureBuilder) {
  const n = JOINT_Y.neck;
  b.tube(
    rings([
      [n - 0.02, 0.055, 0.057, 0.051, -0.006, inf(C, N, 0.4)],
      [n + 0.02, 0.053, 0.056, 0.05, -0.006, inf(N, C, 0.2)],
      [n + 0.07, 0.051, 0.054, 0.05, -0.004, inf(N)],
      [n + 0.12, 0.051, 0.052, 0.05, -0.002, inf(N, H, 0.3)],
      [n + 0.17, 0.049, 0.048, 0.048, 0, inf(N, H, 0.7)],
    ]),
    {
      sides: 20,
      axisA: X,
      axisB: Z,
      color: (_angle, _ring, p) => skin(p, 0.08),
      push: (angle, _ring, p) =>
        0.006 * Math.max(0, Math.cos(angle)) ** 8 * band(p[1], n + 0.06, n + 0.09, 0.02),
    },
  );
}

/** Sneakers: a flat sole, a suede upper, toe cap, laces and a heel tab; the front bends with the toe bone. */
function addShoes(b: FigureBuilder, colours: Palette) {
  SIDES.forEach((side, i) => {
    const { foot: F, toe: T } = BONES.leg[i] as (typeof BONES.leg)[number];
    const x0 = side * HIP_HALF_WIDTH;
    // [z, half width, top, centre height]
    const profile: [number, number, number, number][] = [
      [-0.092, 0.024, 0.07, 0.04],
      [-0.086, 0.036, 0.094, 0.046],
      [-0.07, 0.042, 0.104, 0.05],
      [-0.04, 0.045, 0.107, 0.052],
      [0, 0.046, 0.1, 0.05],
      [0.04, 0.049, 0.088, 0.045],
      [0.08, 0.052, 0.073, 0.04],
      [0.11, 0.053, 0.063, 0.035],
      [0.14, 0.052, 0.056, 0.032],
      [0.17, 0.047, 0.049, 0.028],
      [0.19, 0.038, 0.043, 0.025],
      [0.2, 0.024, 0.036, 0.022],
    ];
    const toeShare = (z: number) => Math.min(Math.max((z - 0.11) / 0.04, 0), 1);
    const sole = 0.024;
    b.tube(
      profile.map(([z, a, top, cy]) => ({
        // Slightly turned in at the toe, like a real last.
        c: [x0 - side * 0.006 * Math.max(0, z) * 5, cy, z],
        a,
        front: top - cy,
        back: cy,
        bones: toeShare(z) >= 1 ? inf(T) : inf(F, T, toeShare(z)),
      })),
      {
        sides: 26,
        axisA: X,
        axisB: Y,
        exponent: 3.2,
        capStart: true,
        capEnd: true,
        warp: (p) => [p[0], Math.max(p[1], 0), p[2]],
        color: (_angle, ring, p) => {
          const [x, y, z] = p;
          if (y < 0.004) return shade(colours.sole, 0.8);
          if (y < sole) return y > sole - 0.003 ? shade(colours.sole, 0.85) : colours.sole;
          const top = (profile[ring] as [number, number, number, number])[2];
          const centre = x0 - side * 0.006 * Math.max(0, z) * 5;
          if (z > 0.0 && z < 0.125 && top - y < 0.012 && Math.abs(x - centre) < 0.022) {
            return Math.sin(z * 260) > 0.1 ? colours.lace : shade(colours.shoe, 0.6);
          }
          if (z > 0.15 || z < -0.075 || y < sole + 0.006) return colours.shoeTrim;
          // A side stripe and suede mottling.
          const stripe = Math.abs(y - (0.03 + 0.25 * (z + 0.03))) < 0.005 && z > -0.03 && z < 0.12;
          if (stripe) return colours.sole;
          return shade(colours.shoe, 0.9 + 0.15 * noise([x * 90, y * 90, z * 90]));
        },
      },
    );
  });
}

/** The whole clothed figure in its bind pose, as one geometry; the player's without an outfit. */
export function buildBody(outfit?: Outfit): BufferGeometry {
  const colours = outfit?.colours ?? PALETTE;
  const b = new FigureBuilder(outfit?.detail);
  addJacket(b, colours);
  addTrousers(b, colours);
  addSleeves(b, colours);
  addNeck(b);
  addShoes(b, colours);
  addHands(b);
  addHead(b);
  outfit?.extras(b);
  return b.build();
}
