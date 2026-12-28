// SPDX-License-Identifier: GPL-3.0-or-later
// The head: a skull shaped from a sphere with a jaw, chin, nose, brows, cheekbones, lips and
// eye sockets; eyes with iris and pupil; ears; and short hair grown out of the scalp.
import { FigureBuilder, type Rgb, type Vec3 } from "./builder";
import { PALETTE, hair, mix, noise, shade, skin } from "./cloth";
import { BONES, JOINT_Y } from "./dimensions";

const { head: H } = BONES;

/** Centre and half sizes of the skull. */
export const SKULL = { y: JOINT_Y.head + 0.068, z: 0.006, rx: 0.077, ry: 0.118, rz: 0.1 } as const;

const smooth = (t: number) => {
  const k = Math.min(Math.max(t, 0), 1);
  return k * k * (3 - 2 * k);
};
const gauss = (x: number, sigma: number) => Math.exp(-((x / sigma) ** 2));

/** Height of the hairline (elevation) by azimuth from the face (0) round to the back (π). */
export function hairline(azimuth: number): number {
  const a = Math.abs(azimuth);
  if (a < 0.55) return 0.46 - 0.06 * (a / 0.55) ** 2;
  if (a < 1.25) return 0.4 - 0.3 * smooth((a - 0.55) / 0.7);
  if (a < 1.95) return 0.1;
  return 0.1 - 0.62 * smooth((a - 1.95) / 0.8);
}

/** Outward offset of the face features at an azimuth and elevation (m). */
export function relief(azimuth: number, elevation: number): number {
  const side = Math.abs(azimuth);
  const nose =
    0.011 *
      gauss(azimuth, 0.085) *
      smooth((0.05 - elevation) / 0.12) *
      smooth((elevation + 0.33) / 0.06) +
    0.012 * gauss(azimuth, 0.11) * gauss(elevation + 0.25, 0.07) +
    0.005 * gauss(side - 0.13, 0.06) * gauss(elevation + 0.3, 0.05);
  const brow = 0.006 * gauss(side - 0.33, 0.28) * gauss(elevation - 0.13, 0.055);
  const socket = -0.009 * gauss(side - 0.36, 0.13) * gauss(elevation - 0.03, 0.075);
  const cheek = 0.006 * gauss(side - 0.6, 0.2) * gauss(elevation + 0.13, 0.1);
  const lips =
    0.006 * gauss(azimuth, 0.2) * gauss(elevation + 0.45, 0.06) -
    0.002 * gauss(azimuth, 0.18) * gauss(elevation + 0.45, 0.012);
  const chin = 0.008 * gauss(azimuth, 0.25) * gauss(elevation + 0.72, 0.12);
  return nose + brow + socket + cheek + lips + chin;
}

/** Skin colour of the face: lips, brows, a mouth line and a little flush on the cheeks. */
function faceColor(p: Vec3, azimuth: number, elevation: number): Rgb {
  const side = Math.abs(azimuth);
  if (side < 0.24 && Math.abs(elevation + 0.45) < 0.004) return shade(PALETTE.lips, 0.6);
  if (side < 0.24 && Math.abs(elevation + 0.45) < 0.05) {
    return mix(PALETTE.lips, skin(p), smooth((side - 0.16) / 0.08));
  }
  // Level and a whole line, so the face looks friendly.
  const brow = side > 0.14 && side < 0.52 && Math.abs(elevation - 0.165) < 0.02;
  if (brow) return mix(PALETTE.brow, PALETTE.skin, 0.25);
  const flush = 0.12 * gauss(side - 0.6, 0.2) * gauss(elevation + 0.15, 0.1);
  return skin(p, flush);
}

/**
 * Grid of the skull: columns three times as dense over the face as at the back of the head, and
 * rows densest between the brows and the chin.
 */
export function skullGrid(u: number, v: number): { azimuth: number; polar: number } {
  const turn = 2 * Math.PI * u;
  return {
    azimuth: turn - 0.5 * Math.sin(turn),
    polar: Math.PI * v + 0.12 * Math.sin(2 * Math.PI * v),
  };
}

function addSkull(b: FigureBuilder) {
  b.sphere(72, 44, (_dir, u, v) => {
    const { azimuth: turn, polar } = skullGrid(u, v);
    const dx = Math.sin(polar) * Math.sin(turn);
    const dy = Math.cos(polar);
    const dz = Math.sin(polar) * Math.cos(turn);
    const azimuth = Math.atan2(dx, dz);
    const elevation = Math.asin(Math.max(-1, Math.min(1, dy)));
    // Jaw and chin narrow below the cheeks; the back of the head curves into the neck.
    const low = Math.max(0, -dy);
    const width = 1 - 0.2 * smooth((low - 0.1) / 0.9) - 0.16 * smooth((low - 0.6) / 0.4);
    const backPull = 1 - 0.38 * smooth((low - 0.15) / 0.75) * smooth(-dz / 0.5);
    const depth = dz >= 0 ? 1 - 0.1 * smooth((low - 0.5) / 0.5) : backPull;
    const base: Vec3 = [dx * SKULL.rx * width, dy * SKULL.ry, dz * SKULL.rz * depth];
    const line = hairline(azimuth);
    const inHair = smooth((elevation - line) / 0.03);
    const strands = 0.5 + 0.5 * Math.sin(u * 2 * Math.PI * 70 + Math.sin(v * 25) * 2);
    const thickness =
      inHair *
      (0.009 +
        0.013 * smooth(elevation / 0.9) +
        0.003 * noise([u * 30, v * 30, 0]) +
        0.0012 * strands);
    const out = relief(azimuth, elevation) * (1 - inHair) + thickness;
    const length = Math.hypot(...base);
    const p: Vec3 = [
      base[0] + (base[0] / length) * out,
      SKULL.y + base[1] + (base[1] / length) * out,
      SKULL.z + base[2] + (base[2] / length) * out,
    ];
    const color = mix(faceColor(p, azimuth, elevation), hair(u, v), inHair);
    return { p, color, bones: [H, H, 0] as const };
  });
}

/** Where the eye sits: at the socket, a little behind the surface. */
export function eyeCentre(side: number): Vec3 {
  const x = side * 0.033;
  const y = SKULL.y + 0.006;
  const azimuth = Math.atan2(side * 0.33, 0.94);
  const surface = SKULL.rz * Math.sqrt(1 - (x / SKULL.rx) ** 2 - ((y - SKULL.y) / SKULL.ry) ** 2);
  const z = SKULL.z + surface + relief(azimuth, 0.05) - 0.006;
  return [x, y, z];
}

function addEyes(b: FigureBuilder) {
  for (const side of [1, -1]) {
    const [cx, cy, cz] = eyeCentre(side);
    const r = 0.014;
    b.sphere(14, 10, (dir) => {
      // Looking ahead and a little in, as eyes converge on the way ahead.
      const look = dir[2] * Math.cos(0.05) - side * dir[0] * Math.sin(0.05);
      const color = look > 0.97 ? PALETTE.pupil : look > 0.86 ? PALETTE.iris : PALETTE.eyeWhite;
      return { p: [cx + dir[0] * r, cy + dir[1] * r, cz + dir[2] * r], color, bones: [H, H, 0] };
    });
  }
}

function addEars(b: FigureBuilder) {
  for (const side of [1, -1]) {
    const c: Vec3 = [side * (SKULL.rx - 0.004), SKULL.y - 0.012, SKULL.z - 0.012];
    b.sphere(12, 8, (dir) => {
      const rim = 1 - 0.25 * Math.max(0, -dir[0] * side);
      const p: Vec3 = [
        c[0] + dir[0] * 0.011 * rim + side * 0.006,
        c[1] + dir[1] * 0.03,
        c[2] + dir[2] * 0.019 - 0.004 * dir[1],
      ];
      return { p, color: skin(p, 0.3), bones: [H, H, 0] };
    });
  }
}

export function addHead(b: FigureBuilder) {
  addSkull(b);
  addEyes(b);
  addEars(b);
}
