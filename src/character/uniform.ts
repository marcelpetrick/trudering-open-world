// SPDX-License-Identifier: GPL-3.0-or-later
// The uniform of the officers (REQ-061): dark blue cloth, a reflective vest, a peaked cap and a
// baton in the right hand. It carries no emblem, no lettering and no rank.
import { shoulderBones, type Outfit } from "./body";
import type { FigureBuilder, Influence, Rgb, Ring, Vec3 } from "./builder";
import { PALETTE, rgb, shade } from "./cloth";
import { BONES, JOINT_Y, SHOULDER_OUT } from "./dimensions";
import { SKULL } from "./head";

const X: Vec3 = [1, 0, 0];
const Z: Vec3 = [0, 0, 1];
const { pelvis: P, spine: S, chest: C, head: H } = BONES;

/** sRGB colours of the uniform. */
export const UNIFORM = {
  cloth: 0x1b2742,
  trousers: 0x18213a,
  vest: 0xc9e01c,
  band: 0xe4e8ea,
  cap: 0x17213b,
  peak: 0x0c0d10,
  cord: 0xaeb4bb,
  baton: 0x101114,
} as const;

const cloth = rgb(UNIFORM.cloth);
const trousers = rgb(UNIFORM.trousers);
const vest = rgb(UNIFORM.vest);
const bright = rgb(UNIFORM.band);
const cap = rgb(UNIFORM.cap);
const peak = rgb(UNIFORM.peak);
const cord = rgb(UNIFORM.cord);
const baton = rgb(UNIFORM.baton);

type VestRow = readonly [y: number, half: number, front: number, back: number, bones: Influence];

/** The vest over the jacket; at the shoulders it is narrower, so that the sleeves come out. */
const VEST: readonly VestRow[] = [
  [0.95, 0.187, 0.121, 0.134, [P, P, 0]],
  [1.0, 0.18, 0.118, 0.126, [P, S, 0.25]],
  [1.06, 0.175, 0.119, 0.119, [P, S, 0.65]],
  [1.13, 0.174, 0.126, 0.116, [S, C, 0.15]],
  [1.19, 0.178, 0.134, 0.118, [S, C, 0.5]],
  [1.28, 0.182, 0.14, 0.124, [C, C, 0]],
  [1.35, 0.183, 0.133, 0.124, [C, C, 0]],
  [1.405, 0.178, 0.114, 0.11, [C, C, 0]],
  [1.44, 0.164, 0.094, 0.096, [C, C, 0]],
  [1.468, 0.125, 0.081, 0.083, [C, C, 0]],
];
/** The two bright bands round the vest, from and to (m above the ground). */
const BANDS = [
  [1.015, 1.065],
  [1.155, 1.205],
] as const;

/** The vest at a height, between two rows of its table. */
function vestAt(y: number): Ring {
  const above = VEST.findIndex((row) => row[0] >= y);
  const high = VEST[above] as VestRow;
  const low = VEST[Math.max(0, above - 1)] as VestRow;
  const t = low === high ? 0 : (y - low[0]) / (high[0] - low[0]);
  const between = (k: 1 | 2 | 3) => low[k] + (high[k] - low[k]) * t;
  return { c: [0, y, -0.002], a: between(1), front: between(2), back: between(3), bones: high[4] };
}

function addVest(b: FigureBuilder) {
  // Two rings close together at each edge of a band, so that the colours do not run.
  const edges = BANDS.flat().flatMap((y) => [y - 0.0006, y + 0.0006]);
  const rows = [...VEST.map((row) => row[0]), ...edges].sort((one, two) => one - two);
  b.tube(rows.map(vestAt), {
    sides: 64,
    axisA: X,
    axisB: Z,
    exponent: 2.5,
    bones: shoulderBones,
    color: (_angle, _ring, [x, y, z]) => {
      const round = BANDS.some(([from, to]) => y > from && y < to);
      const over = y > BANDS[1][1] && Math.abs(Math.abs(x) - 0.105) < 0.02;
      if (round || over) return bright;
      return z > 0 && Math.abs(x) < 0.01 ? shade(vest, 0.45) : vest;
    },
  });
}

type CapRow = readonly [up: number, half: number, front: number, back: number, colour: Rgb];

/** The cap, from the brows up: a band with a cord, then the wide crown. */
const CAP: readonly CapRow[] = [
  [0.045, 0.092, 0.11, 0.115, cap],
  [0.055, 0.093, 0.112, 0.116, cap],
  [0.056, 0.095, 0.114, 0.118, cord],
  [0.064, 0.095, 0.114, 0.118, cord],
  [0.065, 0.093, 0.112, 0.116, cap],
  [0.094, 0.098, 0.118, 0.118, cap],
  [0.13, 0.126, 0.148, 0.134, cap],
  [0.141, 0.121, 0.143, 0.129, cap],
  [0.149, 0.062, 0.074, 0.068, cap],
];
/** The cap sits a little lower at the back of the head than over the brows. */
const tilt = (z: number) => 0.09 * (z - SKULL.z);
const PEAK_COLUMNS = 12;

function addCap(b: FigureBuilder) {
  const bones: Influence = [H, H, 0];
  b.tube(
    CAP.map(([up, a, front, back]) => ({
      c: [0, SKULL.y + up, SKULL.z] as const,
      a,
      front,
      back,
      bones,
    })),
    {
      sides: 52,
      axisA: X,
      axisB: Z,
      capEnd: true,
      warp: ([x, y, z]) => [x, y + tilt(z), z],
      color: (_angle, ring) => (CAP[ring] as CapRow)[4],
    },
  );
  // The peak: a bent half ring over the brows, with a side for the view from above and below.
  for (const under of [0, 0.004]) {
    const rows = [0, 0.03, 0.055].map((out) =>
      Array.from({ length: PEAK_COLUMNS + 1 }, (_, i) => {
        const angle = 1.15 * ((2 * i) / PEAK_COLUMNS - 1);
        const reach = out * Math.cos(angle * 1.1);
        const z = SKULL.z + (0.109 + reach) * Math.cos(angle);
        const y = SKULL.y + 0.052 + tilt(z) - 0.45 * reach - under;
        return b.vertex([(0.091 + reach) * Math.sin(angle), y, z], peak, bones);
      }),
    );
    rows.slice(1).forEach((far, k) => {
      const near = rows[k] as number[];
      for (let i = 0; i < PEAK_COLUMNS; i++) {
        const [a, c, d, e] = [near[i], far[i], far[i + 1], near[i + 1]] as [
          number,
          number,
          number,
          number,
        ];
        if (under) b.quad(e, d, c, a);
        else b.quad(a, c, d, e);
      }
    });
  }
}

/** The baton: [along from the fist, radius]; it points half forwards, half along the arm. */
const BATON = [
  [-0.1, 0.012],
  [-0.095, 0.018],
  [0.03, 0.018],
  [0.035, 0.0145],
  [0.44, 0.0155],
  [0.45, 0.009],
] as const;

function addBaton(b: FigureBuilder) {
  const { hand } = BONES.arm[1];
  b.tube(
    BATON.map(([along, r]): Ring => {
      const step = along * Math.SQRT1_2;
      const c: Vec3 = [0.012 - SHOULDER_OUT, JOINT_Y.wrist - 0.075 - step, step];
      return { c, a: r, front: r, bones: [hand, hand, 0] };
    }),
    { sides: 12, axisA: X, axisB: Z, capStart: true, capEnd: true, color: () => baton },
  );
}

export const OFFICER: Outfit = {
  colours: {
    ...PALETTE,
    jacket: cloth,
    rib: shade(cloth, 0.8),
    zipper: peak,
    shirt: rgb(0x9fb4cf),
    denim: trousers,
    denimLight: shade(trousers, 1.25),
    shoe: rgb(0x141518),
    shoeTrim: peak,
    sole: rgb(0x1c1d20),
    lace: peak,
  },
  detail: 0.42,
  extras(b) {
    addVest(b);
    addCap(b);
    addBaton(b);
  },
};
