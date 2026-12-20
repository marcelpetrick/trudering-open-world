// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Tree variants. Instancing shares one geometry per variant, so a tree takes its look from
 * one of these and its own yaw, lean, width and tint (instances.ts). All lengths are in
 * units of the tree height. The names describe the shape, not a measured species.
 */

/** Leaf atlas of a variant: web/public/textures/trees/<foliage>.webp. */
export type Foliage = "broadleaf" | "conifer";
type Colour = readonly [number, number, number];

interface Common {
  readonly name: string;
  readonly foliage: Foliage;
  readonly seed: number;
  readonly trunkRadius: number;
  readonly bark: Colour;
  readonly leaf: Colour;
}

/** Broadleaf: a trunk that forks into limbs, one leaf clump at the end of each limb. */
export interface CrownVariant extends Common {
  readonly form: "crown";
  readonly trunkTop: number;
  /** Centre height, horizontal radius and vertical half height of the crown ellipsoid. */
  readonly crown: { readonly centre: number; readonly radius: number; readonly half: number };
  readonly limbs: number;
  /** Atlas cell of the near leaf cards (0: rounder leaves, 1: pointed leaves). */
  readonly leafCell: 0 | 1;
}

/** Spruce-like: a straight trunk with whorls of drooping needle sprays in a cone. */
export interface ConeVariant extends Common {
  readonly form: "cone";
  readonly crownBase: number;
  readonly radius: number;
  /** Outline: 1 is a straight cone, smaller values bulge towards a column. */
  readonly taper: number;
  /** Vertical part of a branch direction: below 0 the branches droop, above 0 they rise. */
  readonly rise: number;
  /** More whorls than the base count, for trees nearer than 80 m. */
  readonly density: number;
}

/** Pine-like: a long bare trunk with a few limbs and needle clumps at the top. */
export interface PineVariant extends Common {
  readonly form: "pine";
  readonly crownBase: number;
  readonly crown: { readonly centre: number; readonly radius: number; readonly half: number };
  readonly upperBark: Colour;
}

export type TreeVariant = CrownVariant | ConeVariant | PineVariant;

/** SPECIES in pipeline/species.py has the same order; add new trees at the end. */
export const treeVariants: readonly TreeVariant[] = [
  {
    name: "beech",
    form: "crown",
    foliage: "broadleaf",
    seed: 11,
    trunkRadius: 0.026,
    trunkTop: 0.34,
    crown: { centre: 0.62, radius: 0.34, half: 0.36 },
    limbs: 5,
    leafCell: 0,
    bark: [0.52, 0.52, 0.49],
    leaf: [0.6, 0.76, 0.46],
  },
  {
    name: "oak",
    form: "crown",
    foliage: "broadleaf",
    seed: 23,
    trunkRadius: 0.034,
    trunkTop: 0.3,
    crown: { centre: 0.58, radius: 0.38, half: 0.33 },
    limbs: 6,
    leafCell: 0,
    bark: [0.38, 0.32, 0.26],
    leaf: [0.5, 0.66, 0.4],
  },
  {
    name: "lime",
    form: "crown",
    foliage: "broadleaf",
    seed: 37,
    trunkRadius: 0.024,
    trunkTop: 0.26,
    crown: { centre: 0.6, radius: 0.3, half: 0.4 },
    limbs: 5,
    leafCell: 1,
    bark: [0.42, 0.37, 0.31],
    leaf: [0.62, 0.8, 0.46],
  },
  {
    name: "birch",
    form: "crown",
    foliage: "broadleaf",
    seed: 41,
    trunkRadius: 0.018,
    trunkTop: 0.32,
    crown: { centre: 0.63, radius: 0.2, half: 0.37 },
    limbs: 4,
    leafCell: 1,
    bark: [0.84, 0.82, 0.78],
    leaf: [0.7, 0.84, 0.5],
  },
  {
    name: "spruce",
    form: "cone",
    foliage: "conifer",
    seed: 53,
    trunkRadius: 0.02,
    crownBase: 0.2,
    radius: 0.27,
    taper: 0.85,
    rise: -0.12,
    density: 1.4,
    bark: [0.36, 0.27, 0.2],
    leaf: [0.42, 0.56, 0.44],
  },
  {
    name: "fir",
    form: "cone",
    foliage: "conifer",
    seed: 67,
    trunkRadius: 0.018,
    crownBase: 0.24,
    radius: 0.21,
    taper: 0.85,
    rise: -0.12,
    density: 1.4,
    bark: [0.4, 0.33, 0.27],
    leaf: [0.48, 0.62, 0.44],
  },
  {
    name: "pine",
    form: "pine",
    foliage: "conifer",
    seed: 79,
    trunkRadius: 0.016,
    crownBase: 0.6,
    crown: { centre: 0.84, radius: 0.2, half: 0.12 },
    bark: [0.42, 0.36, 0.31],
    upperBark: [0.72, 0.44, 0.27],
    leaf: [0.56, 0.66, 0.46],
  },
  {
    name: "bush",
    form: "crown",
    foliage: "broadleaf",
    seed: 97,
    trunkRadius: 0.022,
    trunkTop: 0.12,
    crown: { centre: 0.52, radius: 0.58, half: 0.39 },
    limbs: 5,
    leafCell: 1,
    bark: [0.38, 0.33, 0.24],
    leaf: [0.48, 0.68, 0.39],
  },
  {
    name: "maple",
    form: "crown",
    foliage: "broadleaf",
    seed: 103,
    trunkRadius: 0.025,
    trunkTop: 0.24,
    crown: { centre: 0.59, radius: 0.36, half: 0.39 },
    limbs: 6,
    leafCell: 1,
    bark: [0.46, 0.42, 0.37],
    leaf: [0.68, 0.78, 0.36],
  },
  {
    name: "chestnut",
    form: "crown",
    foliage: "broadleaf",
    seed: 113,
    trunkRadius: 0.036,
    trunkTop: 0.2,
    crown: { centre: 0.57, radius: 0.43, half: 0.41 },
    limbs: 7,
    leafCell: 0,
    bark: [0.34, 0.29, 0.25],
    leaf: [0.4, 0.58, 0.32],
  },
  {
    name: "fruit",
    form: "crown",
    foliage: "broadleaf",
    seed: 127,
    trunkRadius: 0.03,
    trunkTop: 0.27,
    crown: { centre: 0.61, radius: 0.47, half: 0.34 },
    limbs: 5,
    leafCell: 0,
    bark: [0.4, 0.34, 0.3],
    leaf: [0.64, 0.74, 0.5],
  },
  {
    name: "blue spruce",
    form: "cone",
    foliage: "conifer",
    seed: 131,
    trunkRadius: 0.02,
    crownBase: 0.08,
    radius: 0.29,
    taper: 0.95,
    rise: 0.02,
    density: 1.5,
    bark: [0.42, 0.35, 0.3],
    leaf: [0.62, 0.8, 0.96],
  },
  {
    name: "larch",
    form: "cone",
    foliage: "conifer",
    seed: 139,
    trunkRadius: 0.017,
    crownBase: 0.3,
    radius: 0.23,
    taper: 0.7,
    rise: 0.05,
    density: 1.2,
    bark: [0.5, 0.36, 0.28],
    leaf: [0.82, 0.92, 0.48],
  },
  {
    name: "thuja",
    form: "cone",
    foliage: "conifer",
    seed: 149,
    trunkRadius: 0.014,
    crownBase: 0.03,
    radius: 0.17,
    taper: 0.45,
    rise: 0.9,
    density: 2,
    bark: [0.44, 0.32, 0.25],
    leaf: [0.5, 0.72, 0.36],
  },
];

/** Class bytes 0 and 1 of tree-landclass.bin give only the leaf type; species start here. */
const FIRST_SPECIES = 2;

/** Leaf type and variant of a class byte (SPECIES in pipeline/species.py has the same order). */
export function treeClass(code: number): { kind: 0 | 1; variant?: number } {
  if (code === 0 || code === 1) return { kind: code };
  const variant = code - FIRST_SPECIES;
  const tree = treeVariants[variant];
  if (!tree || variant === BUSH_VARIANT) throw new Error(`Unknown tree kind ${code}.`);
  return { kind: tree.foliage === "conifer" ? 0 : 1, variant };
}

const BEECH = 0;
const OAK = 1;
const LIME = 2;
const BIRCH = 3;
const SPRUCE = 4;
const FIR = 5;
const PINE = 6;
export const BUSH_VARIANT = 7;

/**
 * The variant of a tree from its kind (0 conifer, 1 broadleaf), its height in metres and a
 * uniform value in [0, 1) from its seed. Conifers over 25 m are pines (as before); small
 * broadleaf trees are birch- or lime-like, tall ones beech- or oak-like.
 */
export function pickVariant(kind: 0 | 1, height: number, chance: number): number {
  if (kind === 0) {
    if (height > 25) return PINE;
    return chance < 0.6 ? SPRUCE : FIR;
  }
  if (height < 9) return chance < 0.5 ? BIRCH : LIME;
  if (height > 18) return chance < 0.55 ? BEECH : OAK;
  return chance < 0.35 ? BEECH : chance < 0.6 ? OAK : chance < 0.85 ? LIME : BIRCH;
}
