// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: only houses are indestructible. This is the one table of what it takes to break the
 * other obstacles of the car (A-57). The limits hold for the red car; a heavier vehicle needs
 * less speed and loses less of it. Posts have their own rules (posts.ts, REQ-041).
 */
import type { CrashKind } from "../audio/crash";
import { redHatchback } from "../car/spec";

export type BreakKind =
  | "fence"
  | "hedge"
  | "wall"
  | "smallTree"
  | "bigTree"
  | "bench"
  | "bin"
  | "busShelter"
  | "bikeStand"
  | "bicycle"
  | "postBox"
  | "camera"
  | "goal"
  | "floodlight"
  | "hoop"
  | "table"
  | "play"
  | "mat"
  | "parkedCar";

export interface BreakRule {
  /** Least speed into the obstacle that breaks it, in km/h. */
  readonly kmh: number;
  /** Share of its speed that the car keeps. */
  readonly keep: number;
  /** Share of the health that a hit of this speed costs at a house wall (A-32). */
  readonly harm: number;
  readonly sound: CrashKind;
  /** The most that a hit counts for the damage, as a hit of so many km/h at a house wall. */
  readonly most?: number;
  /**
   * A small bump is enough: no car needs more speed than `kmh`, however light it is, and one that
   * pushes on, also from standing, gets through (breakables.ts).
   */
  readonly gentle?: true;
}

/** The numbers hold for this mass, in kg. */
export const REFERENCE_MASS = redHatchback.mass;

/** A vehicle of this mass (kg) or more is a car; a lighter one is a bicycle. */
export const LEAST_CAR_MASS = 500;

/**
 * REQ-093: a hedge is all that gives way to a bicycle. It slips through between the twigs, so it keeps
 * this share of its speed: with less, its rider would stop with a bump (pedal.ts).
 */
const BICYCLE_KEEP = 0.86;

/** A tree of this height (m) or more is a big one. */
export const BIG_TREE = 9;

/** The railing of a bridge breaks as a fence, but by a rule of its own: it holds a slow car. */
export type RuleKind = BreakKind | "railing";

export const BREAK_RULES: Readonly<Record<RuleKind, BreakRule>> = {
  // A bump at 3 km/h is enough, also at 45 degrees, where 2.1 km/h of it go into the fence. Below
  // 8 km/h a hit only scratches the car (A-32).
  fence: { kmh: 2, keep: 0.97, harm: 0.2, most: 7, sound: "wood", gentle: true },
  hedge: { kmh: 2, keep: 0.97, harm: 0, sound: "leaves", gentle: true },
  railing: { kmh: 15, keep: 0.95, harm: 0.2, sound: "wood" },
  wall: { kmh: 35, keep: 0.6, harm: 1, sound: "ground" },
  smallTree: { kmh: 35, keep: 0.6, harm: 0.8, sound: "wood" },
  bigTree: { kmh: 50, keep: 0.35, harm: 1, sound: "wood" },
  bench: { kmh: 15, keep: 0.9, harm: 0.4, sound: "wood" },
  bin: { kmh: 10, keep: 0.95, harm: 0.2, sound: "metal" },
  busShelter: { kmh: 35, keep: 0.75, harm: 0.8, sound: "glass" },
  bikeStand: { kmh: 25, keep: 0.85, harm: 0.6, sound: "metal" },
  // REQ-101: one that somebody has left; it weighs little.
  bicycle: { kmh: 8, keep: 0.97, harm: 0.15, sound: "metal" },
  postBox: { kmh: 25, keep: 0.8, harm: 0.6, sound: "metal" },
  camera: { kmh: 35, keep: 0.75, harm: 0.8, sound: "metal" },
  goal: { kmh: 25, keep: 0.85, harm: 0.4, sound: "metal" },
  floodlight: { kmh: 50, keep: 0.35, harm: 1, sound: "metal" },
  hoop: { kmh: 35, keep: 0.75, harm: 0.8, sound: "metal" },
  table: { kmh: 35, keep: 0.6, harm: 1, sound: "ground" },
  play: { kmh: 35, keep: 0.7, harm: 0.8, sound: "metal" },
  // Soft: it takes speed, but it does not harm the car.
  mat: { kmh: 10, keep: 0.6, harm: 0, sound: "ground" },
  // What the vehicle keeps comes from the hit of the two cars (shoved.ts); this is a hit in the middle.
  parkedCar: { kmh: 25, keep: 0.35, harm: 0.6, sound: "metal" },
};

const TOLERANCE = 1e-9;

export function treeKind(height: number): "smallTree" | "bigTree" {
  return height < BIG_TREE ? "smallTree" : "bigTree";
}

/**
 * Breaking takes the same energy from every vehicle, so the limit (km/h) falls with the root of its
 * mass. A bicycle breaks only hedges.
 */
export function breakLimit(kind: RuleKind, mass: number): number {
  const { kmh, gentle } = BREAK_RULES[kind];
  if (mass < LEAST_CAR_MASS) return kind === "hedge" ? kmh : Infinity;
  const limit = kmh * Math.sqrt(REFERENCE_MASS / mass);
  return gentle ? Math.min(kmh, limit) : limit;
}

/** True when a small push of a vehicle of `mass` kg is enough (`gentle`). */
export function yields(kind: RuleKind, mass: number): boolean {
  return BREAK_RULES[kind].gentle === true && breakLimit(kind, mass) < Infinity;
}

/** True when a vehicle of `mass` kg that drives into the obstacle at `kmh` breaks it. */
export function breaksAt(kind: RuleKind, kmh: number, mass: number): boolean {
  return kmh >= breakLimit(kind, mass) - TOLERANCE;
}

/** REQ-076: a slower touch (km/h) leaves no mark, but a heavy vehicle marks a tree from half its limit. */
const GENTLE_KMH = 10;

/**
 * REQ-076: the damage of one hit at a tree, from 0 to 1. It follows the energy of the hit. At the
 * limit it is 1, so the tree falls at once.
 */
export function hitDamage(kind: BreakKind, kmh: number, mass: number): number {
  const limit = breakLimit(kind, mass);
  if (kmh < Math.min(GENTLE_KMH, limit / 2) - TOLERANCE) return 0;
  return breaksAt(kind, kmh, mass) ? 1 : (kmh / limit) ** 2;
}

/** The share of its speed a vehicle keeps: it shares its momentum with what it carries along. */
export function speedKept(kind: RuleKind, mass: number): number {
  if (mass < LEAST_CAR_MASS) return BICYCLE_KEEP;
  const carried = REFERENCE_MASS * (1 / BREAK_RULES[kind].keep - 1);
  return mass / (mass + carried);
}

/**
 * The speed that costs `harm` times the health of `speed`: the A-32 curve has the power 1.5. A
 * vehicle feels a break by the speed that it loses, so a light one takes more harm and the tank none.
 */
export function softened(kind: RuleKind, speed: number, mass: number): number {
  const { harm, keep, most = Infinity } = BREAK_RULES[kind];
  const felt = speed * harm ** (2 / 3) * ((1 - speedKept(kind, mass)) / (1 - keep));
  return Math.min(felt, most / 3.6);
}
