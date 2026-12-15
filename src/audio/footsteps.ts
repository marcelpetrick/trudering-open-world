// SPDX-License-Identifier: GPL-3.0-or-later
/** Footsteps: when a foot lands, how hard, and what it sounds like on each surface. Pure. */
import { finite } from "./finite";
import type { Random } from "./random";

export const SURFACES = ["asphalt", "paving", "grass", "forest", "indoor"] as const;
export type Surface = (typeof SURFACES)[number];

/** One grain of rustle (grass blades, needles, twigs) after the heel strike. */
export interface Grain {
  /** Delay after the step, in seconds. */
  readonly at: number;
  readonly gain: number;
}

/** How webAudio.ts builds one step: a band-passed noise burst plus a low sine thump. */
export interface StepRecipe {
  readonly noiseHz: number;
  readonly noiseQ: number;
  /** Decay time of the noise burst, in seconds. */
  readonly noiseDecay: number;
  readonly noiseGain: number;
  readonly thumpHz: number;
  readonly thumpDecay: number;
  readonly thumpGain: number;
  readonly grains: readonly Grain[];
}

type Profile = Omit<StepRecipe, "grains"> & { readonly grains: number };

const PROFILES: Record<Surface, Profile> = {
  // Hard soles on asphalt: a short, bright click.
  asphalt: {
    noiseHz: 2500,
    noiseQ: 1.2,
    noiseDecay: 0.05,
    noiseGain: 0.35,
    thumpHz: 110,
    thumpDecay: 0.06,
    thumpGain: 0.3,
    grains: 0,
  },
  // Paving stones: brighter, with a little grit.
  paving: {
    noiseHz: 3200,
    noiseQ: 1.6,
    noiseDecay: 0.045,
    noiseGain: 0.4,
    thumpHz: 130,
    thumpDecay: 0.05,
    thumpGain: 0.3,
    grains: 1,
  },
  // Grass: a soft, dull swish.
  grass: {
    noiseHz: 900,
    noiseQ: 0.7,
    noiseDecay: 0.14,
    noiseGain: 0.3,
    thumpHz: 70,
    thumpDecay: 0.08,
    thumpGain: 0.15,
    grains: 4,
  },
  // Forest floor: needles and small twigs crackle.
  forest: {
    noiseHz: 1500,
    noiseQ: 0.9,
    noiseDecay: 0.12,
    noiseGain: 0.3,
    thumpHz: 60,
    thumpDecay: 0.08,
    thumpGain: 0.15,
    grains: 7,
  },
  // Indoor floor: a hollow knock.
  indoor: {
    noiseHz: 1800,
    noiseQ: 3,
    noiseDecay: 0.035,
    noiseGain: 0.25,
    thumpHz: 160,
    thumpDecay: 0.07,
    thumpGain: 0.45,
    grains: 0,
  },
};

/** Grains fall within this time after the step, in seconds. */
const GRAIN_SPREAD = 0.08;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Number of feet that landed between two gait phases (radians; one cycle is two steps).
 * A foot lands at each leg extreme, where the swing sin(stride) is ±1: stride = π/2 + kπ.
 */
export function footPlants(previousStride: number, stride: number): number {
  const count = (phase: number) => Math.floor((phase - Math.PI / 2) / Math.PI);
  return Math.max(0, count(stride) - count(previousStride));
}

/** 0 standing, 0.5 at walking speed, 1 at running speed (speeds in m/s). */
export function stepIntensity(speed: number, walkSpeed: number, runSpeed: number): number {
  const walk = 0.5 * clamp(speed / walkSpeed, 0, 1);
  const run = 0.5 * clamp((speed - walkSpeed) / (runSpeed - walkSpeed), 0, 1);
  return walk + run;
}

/** One step on the surface; intensity 0..1 (a non-finite value counts as 0); small random changes of pitch (±6 %) and level (±15 %). */
export function stepRecipe(surface: Surface, intensity: number, random: Random): StepRecipe {
  const profile = PROFILES[surface];
  const i = clamp(finite(intensity), 0, 1);
  const pitch = 1 + 0.12 * (random() - 0.5);
  const level = (0.4 + 0.6 * i) * (1 + 0.3 * (random() - 0.5));
  const shorten = 1 - 0.3 * i;
  return {
    noiseHz: profile.noiseHz * pitch,
    noiseQ: profile.noiseQ,
    noiseDecay: profile.noiseDecay * shorten,
    noiseGain: profile.noiseGain * level,
    thumpHz: profile.thumpHz * pitch,
    thumpDecay: profile.thumpDecay * shorten,
    thumpGain: profile.thumpGain * level * (0.7 + 0.6 * i),
    grains: Array.from({ length: profile.grains }, () => ({
      at: random() * GRAIN_SPREAD,
      gain: 0.08 * level * (0.5 + random()),
    })),
  };
}
