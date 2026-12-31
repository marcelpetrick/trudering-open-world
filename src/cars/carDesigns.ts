// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The drawn form of each body type (REQ-077), original and without a brand. All lengths are in
 * metres in the frame of the car: x to the left, y up from the road, z ahead of its middle. A place
 * along the outline is a number u from the middle of the nose (0) round the left side to the middle
 * of the tail (5), see carSkin.ts.
 */
import type { Curve } from "./carCurve";

/** A lamp on the skin: from u to u, and its lower and upper edge at both ends. */
export interface LampDesign {
  readonly from: number;
  readonly to: number;
  readonly low: readonly [number, number];
  readonly high: readonly [number, number];
}

export interface CarDesign {
  /** Radius of the tyre, places of the axles, radius of the wheel arches. */
  readonly wheel: number;
  readonly front: number;
  readonly rear: number;
  readonly arch: number;
  /** Lower edge of the body. */
  readonly sill: number;
  /** Height of the shoulder by z, from the tail to the nose, and how far the middle is higher. */
  readonly shoulder: Curve;
  readonly crown: number;
  /** How far the nose and the tail lean in, by the height from the sill (0) to the shoulder (1). */
  readonly nose: Curve;
  readonly tail: Curve;
  /** Nose and tail from above: half width before the corner, bow in the middle, corner length. */
  readonly noseEnd: readonly [half: number, bow: number, corner: number];
  readonly tailEnd: readonly [half: number, bow: number, corner: number];
  /** Foot of the windscreen and of the rear window at the side, and their bows in the middle. */
  readonly cowl: number;
  readonly cowlBow: number;
  readonly base: number;
  readonly baseBow: number;
  /** Front and rear edge of the roof at the side, and its width as a share of the foot. */
  readonly roofFront: number;
  readonly roofRear: number;
  readonly roofWidth: number;
  /**
   * Lines of the side windows at the foot and at the roof: first glass, middle pillar from and to,
   * rear pillar from and to, last glass.
   */
  readonly posts: readonly (readonly [foot: number, roof: number])[];
  /** Parts without glass: the rear side window, the quarter window, the back. */
  readonly closed: { readonly side?: boolean; readonly quarter?: boolean; readonly back?: boolean };
  /** Door gaps along z: front edge, middle, rear edge. */
  readonly doors: readonly [number, number, number];
  readonly headlamp: LampDesign;
  readonly taillamp: LampDesign;
  /** The grille and the lower air intake: to u, lower and upper edge. */
  readonly grille: readonly [number, number, number];
  readonly intake: readonly [number, number, number];
  /** Heights of the number plates. */
  readonly plates: readonly [front: number, rear: number];
  /** Width of the dark plastic round the arches and along the sill; 0 for none. */
  readonly cladding: number;
  readonly rails: boolean;
  /** The sign on the roof of a taxi. */
  readonly sign?: boolean;
  /** A high roof (REQ-103): the windows are only this share as high as they would be without it. */
  readonly brow?: number;
  /**
   * The box of a box van (REQ-103): it begins at this z, half its width, and how high the roof of
   * the cab before it is. The shape has the height of the box.
   */
  readonly box?: { readonly front: number; readonly half: number; readonly cab: number };
}

const HATCH_TAIL: Curve = [
  [0, 0.09],
  [0.14, 0.02],
  [0.32, 0],
  [0.48, 0.008],
  [0.56, 0.035],
  [0.85, 0.05],
  [0.95, 0.07],
  [1, 0.1],
];
const NOSE: Curve = [
  [0, 0.1],
  [0.12, 0.03],
  [0.3, 0],
  [0.5, 0.012],
  [0.7, 0.05],
  [0.85, 0.095],
  [0.95, 0.15],
  [1, 0.21],
];
/** Nearly upright: the doors of a box. */
const BOX_TAIL: Curve = [
  [0, 0.09],
  [0.14, 0.02],
  [0.32, 0],
  [0.48, 0.005],
  [0.85, 0.02],
  [1, 0.05],
];
/** Nearly upright, for the vans. */
const STEEP_NOSE: Curve = [
  [0, 0.09],
  [0.12, 0.02],
  [0.28, 0],
  [0.45, 0.012],
  [0.65, 0.05],
  [0.85, 0.12],
  [0.95, 0.18],
  [1, 0.23],
];

const HATCHBACK: CarDesign = {
  ...{ wheel: 0.315, front: 1.2, rear: -1.22, arch: 0.365, sill: 0.2 },
  shoulder: [
    [-1.95, 0.9],
    [-1.6, 0.945],
    [-0.6, 0.925],
    [0.5, 0.895],
    [0.95, 0.885],
    [1.4, 0.83],
    [1.75, 0.755],
    [1.95, 0.7],
  ],
  crown: 0.05,
  nose: NOSE,
  tail: HATCH_TAIL,
  noseEnd: [0.52, 0.09, 0.34],
  tailEnd: [0.6, 0.06, 0.26],
  ...{ cowl: 0.92, cowlBow: 0.2, base: -1.7, baseBow: -0.07 },
  ...{ roofFront: 0.12, roofRear: -1.36, roofWidth: 0.77 },
  posts: [
    [0.72, 0.02],
    [-0.14, -0.2],
    [-0.23, -0.28],
    [-1.02, -0.92],
    [-1.08, -0.97],
    [-1.34, -1.09],
  ],
  closed: {},
  doors: [0.78, -0.18, -1.05],
  headlamp: { from: 0.72, to: 1.86, low: [0.6, 0.665], high: [0.685, 0.775] },
  taillamp: { from: 3, to: 4.35, low: [0.7, 0.68], high: [0.87, 0.82] },
  grille: [0.66, 0.605, 0.675],
  intake: [0.8, 0.27, 0.39],
  plates: [0.475, 0.63],
  ...{ cladding: 0, rails: false },
};

const SALOON: CarDesign = {
  ...HATCHBACK,
  ...{ wheel: 0.325, front: 1.4, rear: -1.38, arch: 0.375, sill: 0.2 },
  shoulder: [
    [-2.25, 0.9],
    [-2, 0.94],
    [-1.55, 0.945],
    [-0.6, 0.92],
    [0.5, 0.885],
    [1, 0.87],
    [1.5, 0.82],
    [2.05, 0.735],
    [2.25, 0.685],
  ],
  tail: [
    [0, 0.1],
    [0.14, 0.02],
    [0.32, 0],
    [0.5, 0.01],
    [0.58, 0.035],
    [0.88, 0.04],
    [0.96, 0.05],
    [1, 0.075],
  ],
  noseEnd: [0.54, 0.1, 0.36],
  tailEnd: [0.6, 0.07, 0.3],
  ...{ cowl: 0.98, cowlBow: 0.21, base: -1.62, baseBow: -0.09 },
  ...{ roofFront: 0.14, roofRear: -1.02, roofWidth: 0.75 },
  posts: [
    [0.78, 0.05],
    [-0.12, -0.18],
    [-0.21, -0.26],
    [-1, -0.82],
    [-1.05, -0.86],
    [-1.3, -0.93],
  ],
  doors: [0.84, -0.16, -1.06],
  headlamp: { from: 0.72, to: 1.86, low: [0.585, 0.65], high: [0.67, 0.755] },
  taillamp: { from: 3, to: 4.45, low: [0.71, 0.7], high: [0.85, 0.83] },
  grille: [0.68, 0.555, 0.665],
  intake: [0.85, 0.27, 0.36],
  plates: [0.45, 0.62],
};

const ESTATE: CarDesign = {
  ...SALOON,
  ...{ front: 1.44, rear: -1.4 },
  shoulder: [
    [-2.3, 0.92],
    [-2, 0.955],
    [-0.6, 0.925],
    [0.5, 0.89],
    [1, 0.875],
    [1.5, 0.825],
    [2.1, 0.74],
    [2.3, 0.69],
  ],
  tail: HATCH_TAIL,
  tailEnd: [0.62, 0.06, 0.26],
  ...{ cowl: 1.02, base: -2.06, baseBow: -0.06, roofFront: 0.18, roofRear: -1.8, roofWidth: 0.77 },
  posts: [
    [0.82, 0.09],
    [-0.1, -0.16],
    [-0.19, -0.24],
    [-1.02, -0.96],
    [-1.09, -1.02],
    [-1.78, -1.58],
  ],
  doors: [0.88, -0.14, -1.06],
  taillamp: { from: 3, to: 4.3, low: [0.7, 0.69], high: [0.88, 0.85] },
  grille: [0.68, 0.565, 0.67],
  plates: [0.455, 0.64],
  rails: true,
};

const VAN: CarDesign = {
  ...{ wheel: 0.335, front: 1.62, rear: -1.42, arch: 0.385, sill: 0.22 },
  shoulder: [
    [-2.45, 1.02],
    [-2.1, 1.04],
    [0.6, 1.03],
    [1.5, 1.01],
    [1.85, 0.98],
    [2.2, 0.9],
    [2.45, 0.82],
  ],
  crown: 0.05,
  nose: STEEP_NOSE,
  tail: HATCH_TAIL,
  noseEnd: [0.6, 0.09, 0.32],
  tailEnd: [0.72, 0.03, 0.16],
  ...{ cowl: 1.72, cowlBow: 0.24, base: -2.3, baseBow: -0.03 },
  ...{ roofFront: 0.92, roofRear: -2.2, roofWidth: 0.86 },
  posts: [
    [1.42, 0.78],
    [0.52, 0.42],
    [0.42, 0.33],
    [-0.82, -0.82],
    [-0.9, -0.9],
    [-2.12, -2.04],
  ],
  closed: {},
  doors: [1.22, 0.47, -0.86],
  headlamp: { from: 0.8, to: 1.86, low: [0.7, 0.76], high: [0.8, 0.92] },
  taillamp: { from: 3, to: 3.75, low: [0.7, 0.7], high: [1, 0.98] },
  grille: [0.74, 0.7, 0.79],
  intake: [0.85, 0.3, 0.44],
  plates: [0.55, 0.72],
  ...{ cladding: 0, rails: false },
};

const SMALL: CarDesign = {
  ...HATCHBACK,
  ...{ wheel: 0.295, front: 1.13, rear: -1.14, arch: 0.345, sill: 0.2 },
  shoulder: [
    [-1.775, 0.91],
    [-1.45, 0.955],
    [-0.5, 0.94],
    [0.5, 0.915],
    [0.9, 0.9],
    [1.3, 0.845],
    [1.6, 0.775],
    [1.775, 0.72],
  ],
  noseEnd: [0.44, 0.1, 0.38],
  tailEnd: [0.52, 0.07, 0.3],
  ...{ cowl: 0.9, cowlBow: 0.18, base: -1.55, baseBow: -0.07 },
  ...{ roofFront: 0.2, roofRear: -1.3, roofWidth: 0.78 },
  posts: [
    [0.71, 0.1],
    [-0.28, -0.33],
    [-0.37, -0.41],
    [-1.02, -0.92],
    [-1.05, -0.95],
    [-1.2, -1.06],
  ],
  closed: { quarter: true },
  doors: [0.76, -0.32, -0.32],
  headlamp: { from: 0.7, to: 1.86, low: [0.6, 0.65], high: [0.72, 0.795] },
  taillamp: { from: 3, to: 4.05, low: [0.7, 0.7], high: [0.89, 0.88] },
  grille: [0.6, 0.625, 0.675],
  intake: [0.95, 0.28, 0.42],
  plates: [0.5, 0.6],
};

const SUV: CarDesign = {
  ...HATCHBACK,
  ...{ wheel: 0.36, front: 1.35, rear: -1.34, arch: 0.415, sill: 0.28 },
  shoulder: [
    [-2.225, 1.02],
    [-1.9, 1.075],
    [-0.6, 1.055],
    [0.5, 1.03],
    [0.95, 1.02],
    [1.5, 0.985],
    [2, 0.915],
    [2.225, 0.84],
  ],
  noseEnd: [0.6, 0.08, 0.32],
  tailEnd: [0.64, 0.06, 0.26],
  ...{ cowl: 0.94, cowlBow: 0.2, base: -1.98, baseBow: -0.06 },
  ...{ roofFront: 0.16, roofRear: -1.62, roofWidth: 0.78 },
  posts: [
    [0.74, 0.06],
    [-0.16, -0.22],
    [-0.25, -0.31],
    [-1.08, -0.98],
    [-1.14, -1.04],
    [-1.6, -1.36],
  ],
  doors: [0.82, -0.2, -1.1],
  headlamp: { from: 0.78, to: 1.86, low: [0.76, 0.8], high: [0.85, 0.915] },
  taillamp: { from: 3, to: 4.4, low: [0.84, 0.82], high: [0.99, 0.94] },
  grille: [0.74, 0.65, 0.82],
  intake: [0.8, 0.35, 0.47],
  plates: [0.565, 0.72],
  ...{ cladding: 0.055, rails: true },
};

const DELIVERY: CarDesign = {
  ...VAN,
  ...{ wheel: 0.345, front: 1.55, rear: -1.42, arch: 0.395, sill: 0.25 },
  shoulder: [
    [-2.45, 1.12],
    [-2.05, 1.14],
    [0.55, 1.13],
    [1.45, 1.11],
    [1.8, 1.08],
    [2.15, 0.99],
    [2.45, 0.9],
  ],
  tail: BOX_TAIL,
  noseEnd: [0.6, 0.1, 0.34],
  tailEnd: [0.75, 0.02, 0.14],
  ...{ cowl: 1.67, cowlBow: 0.25, base: -2.33, baseBow: -0.015 },
  ...{ roofFront: 0.87, roofRear: -2.28, roofWidth: 0.88 },
  posts: [
    [1.35, 0.71],
    [0.47, 0.39],
    [0.37, 0.3],
    [-0.7, -0.7],
    [-0.78, -0.78],
    [-2.15, -2.15],
  ],
  closed: { side: true, quarter: true, back: true },
  doors: [1.15, 0.42, -0.62],
  headlamp: { from: 0.8, to: 1.86, low: [0.78, 0.83], high: [0.9, 1.01] },
  taillamp: { from: 2.97, to: 3.6, low: [0.72, 0.72], high: [1.05, 1.05] },
  grille: [0.74, 0.72, 0.87],
  intake: [0.85, 0.34, 0.5],
  plates: [0.61, 0.78],
  cladding: 0.03,
};

const TAXI: CarDesign = {
  ...SALOON,
  ...{ wheel: 0.33, front: 1.47, rear: -1.43, arch: 0.38 },
  shoulder: [
    [-2.35, 0.92],
    [-2.1, 0.965],
    [-1.62, 0.965],
    [-0.6, 0.94],
    [0.5, 0.905],
    [1.05, 0.89],
    [1.6, 0.835],
    [2.15, 0.75],
    [2.35, 0.7],
  ],
  ...{ cowl: 1.03, base: -1.68, roofFront: 0.18, roofRear: -1.06 },
  posts: [
    [0.83, 0.09],
    [-0.1, -0.16],
    [-0.19, -0.24],
    [-1.02, -0.84],
    [-1.07, -0.88],
    [-1.34, -0.96],
  ],
  doors: [0.9, -0.14, -1.09],
  headlamp: { from: 0.76, to: 1.86, low: [0.59, 0.655], high: [0.685, 0.77] },
  grille: [0.72, 0.54, 0.68],
  plates: [0.44, 0.64],
  sign: true,
};

/** The saloon with all places along the car moved together, as short as the police car. */
const SHORT = 4.1 / 4.5;
const POLICE: CarDesign = {
  ...SALOON,
  ...{ front: 1.4 * SHORT, rear: -1.38 * SHORT, cowl: 0.98 * SHORT, base: -1.62 * SHORT },
  ...{ roofFront: 0.14 * SHORT, roofRear: -1.02 * SHORT },
  shoulder: SALOON.shoulder.map(([z, y]) => [z * SHORT, y]),
  posts: SALOON.posts.map(([foot, roof]) => [foot * SHORT, roof * SHORT]),
  doors: [0.84 * SHORT, -0.16 * SHORT, -1.06 * SHORT],
};

/** REQ-103: long and high, with one row of seats and a roof that rises over the windscreen. */
const HIGH: CarDesign = {
  ...DELIVERY,
  ...{ wheel: 0.36, front: 1.95, rear: -1.7, arch: 0.41, sill: 0.27 },
  shoulder: [
    [-2.95, 1.17],
    [-2.5, 1.19],
    [0.9, 1.18],
    [1.8, 1.16],
    [2.2, 1.12],
    [2.6, 1.02],
    [2.95, 0.92],
  ],
  noseEnd: [0.68, 0.09, 0.32],
  tailEnd: [0.78, 0.02, 0.13],
  ...{ cowl: 2.08, cowlBow: 0.26, base: -2.8, baseBow: -0.015 },
  ...{ roofFront: 1.05, roofRear: -2.83, roofWidth: 0.86, brow: 0.72 },
  posts: [
    [1.74, 0.86],
    [0.84, 0.68],
    [0.74, 0.58],
    [-0.52, -0.52],
    [-0.6, -0.6],
    [-2.62, -2.62],
  ],
  doors: [1.55, 0.79, -0.44],
  headlamp: { from: 0.82, to: 1.86, low: [0.8, 0.85], high: [0.94, 1.05] },
  taillamp: { from: 2.98, to: 3.6, low: [0.74, 0.74], high: [1.12, 1.12] },
  grille: [0.76, 0.74, 0.9],
  intake: [0.88, 0.36, 0.52],
  plates: [0.63, 0.8],
};

/** REQ-103: the cab of a van, and behind it a box with flat walls that stands out over the body. */
const BOX: CarDesign = {
  ...HIGH,
  ...{ wheel: 0.37, front: 2.2, rear: -1.75, arch: 0.425, sill: 0.3 },
  shoulder: [
    [-3.25, 0.95],
    [1, 0.95],
    [1.35, 1.15],
    [2.1, 1.14],
    [2.5, 1.1],
    [2.9, 1],
    [3.25, 0.9],
  ],
  tailEnd: [0.84, 0.02, 0.13],
  ...{ cowl: 2.38, base: -3.12, roofFront: 1.72, roofRear: -3.21, brow: 1 },
  box: { front: 1.15, half: 1.04, cab: 2.2 },
  posts: [
    [2.04, 1.58],
    [1.32, 1.3],
    [1.15, 1.15],
    [1.12, 1.12],
    [1.06, 1.06],
    [-3.02, -3.12],
  ],
  doors: [1.88, 1.25, 1.25],
  headlamp: { from: 0.82, to: 1.86, low: [0.78, 0.83], high: [0.92, 1.03] },
  taillamp: { from: 3, to: 3.6, low: [0.62, 0.62], high: [0.82, 0.82] },
  grille: [0.76, 0.72, 0.88],
  plates: [0.62, 0.66],
};

/**
 * REQ-026: a tiny city car with two seats. The wheels stand at its corners, the bonnet is a hand long,
 * and one long door ends at a broad pillar with a small window behind it.
 */
const TINY: CarDesign = {
  ...SMALL,
  ...{ wheel: 0.285, front: 0.87, rear: -0.89, arch: 0.33, sill: 0.21 },
  shoulder: [
    [-1.35, 0.92],
    [-1.1, 0.965],
    [-0.3, 0.96],
    [0.4, 0.95],
    [0.72, 0.93],
    [1, 0.88],
    [1.2, 0.815],
    [1.35, 0.75],
  ],
  crown: 0.035,
  noseEnd: [0.44, 0.07, 0.28],
  tailEnd: [0.54, 0.05, 0.24],
  ...{ cowl: 0.72, cowlBow: 0.15, base: -1.16, baseBow: -0.04 },
  ...{ roofFront: 0.12, roofRear: -1.06, roofWidth: 0.82 },
  posts: [
    [0.5, 0.02],
    [-0.36, -0.38],
    [-0.44, -0.45],
    [-0.62, -0.62],
    [-0.68, -0.67],
    [-1, -0.94],
  ],
  closed: { side: true },
  doors: [0.53, -0.4, -0.4],
  headlamp: { from: 0.7, to: 1.84, low: [0.59, 0.64], high: [0.735, 0.82] },
  taillamp: { from: 3, to: 3.85, low: [0.64, 0.64], high: [0.9, 0.89] },
  grille: [0.5, 0.62, 0.66],
  intake: [0.92, 0.28, 0.42],
  plates: [0.505, 0.6],
  cladding: 0.035,
};

/** One design for each entry of CAR_SHAPES. */
export const CAR_DESIGNS: readonly CarDesign[] = [
  ...[HATCHBACK, SALOON, ESTATE, VAN],
  ...[SMALL, SUV, DELIVERY, TAXI, POLICE, HIGH, BOX, TINY],
];
