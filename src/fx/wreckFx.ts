// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-039: what each event of a thrown car shows and sounds: sparks that fly along its motion,
 * dust where it lands or hits a wall, and a crash sound by its speed and distance.
 */
import { honkGain } from "../audio/bridge";
import { crashLevel, type CrashKind } from "../audio/crash";
import { sparkRate } from "../car/scrape";
import type { RoadSurface } from "../roads/height";

/** Time between two scrape events of a sliding wreck (the fixed flight step), in s. */
export const SCRAPE_STEP = 1 / 60;
/** Most sparks of one hit, and of one landing. */
const HIT_SPARKS = 60;
const LANDING_SPARKS = 40;
/** Most dust particles at a wall, and at a landing. */
const WALL_DUST = 16;
const LANDING_DUST = 24;
/** Share of the wreck velocity the sparks of a hit, and of a scrape, take along. */
const HIT_PUSH = 0.4;
const SCRAPE_PUSH = 0.5;
/** Level of breaking glass next to the player. */
const GLASS_LEVEL = 0.7;

export interface WreckFxEvent {
  readonly kind: "thrown" | "hit" | "ground" | "wall" | "scrape" | "glass" | "panel";
  /** m/s: the closing, landing, wall or sliding speed. */
  readonly speed: number;
  readonly vx: number;
  readonly vz: number;
}

export interface WreckFxPlan {
  readonly sparks: number;
  /** Velocity [x, z] in m/s that the sparks take along. */
  readonly push: readonly [number, number];
  readonly dust: number;
  readonly sound?: { readonly kind: CrashKind; readonly gain: number };
}

export function createWreckFxPlanner() {
  /** Spark share of the scrapes so far that did not make a whole spark yet. */
  let carry = 0;
  const sound = (kind: CrashKind, gain: number) => (gain > 0 ? { sound: { kind, gain } } : {});
  return {
    /** Effects of one event, `distance` m from the player, on the surface below it. */
    plan(event: WreckFxEvent, distance: number, surface: RoadSurface): WreckFxPlan {
      const { kind, speed, vx, vz } = event;
      const along = (share: number): [number, number] => [vx * share, vz * share];
      const hitSparks = Math.min(HIT_SPARKS, Math.round(10 + 2 * speed));
      switch (kind) {
        case "thrown":
        case "hit":
          return {
            sparks: hitSparks,
            push: along(HIT_PUSH),
            dust: 0,
            ...sound("metal", crashLevel(speed, distance)),
          };
        case "wall":
          return {
            sparks: hitSparks,
            push: along(HIT_PUSH),
            dust: Math.min(WALL_DUST, Math.round(2 * speed)),
            ...sound("metal", crashLevel(speed, distance)),
          };
        case "ground":
          return {
            sparks: surface === "carriageway" ? Math.min(LANDING_SPARKS, Math.round(3 * speed)) : 0,
            push: along(HIT_PUSH),
            dust: Math.min(LANDING_DUST, Math.round(3 + 2 * speed)),
            ...sound("ground", crashLevel(speed, distance)),
          };
        case "scrape": {
          carry += sparkRate(speed, surface) * SCRAPE_STEP;
          const sparks = Math.floor(carry + 1e-9);
          carry -= sparks;
          return { sparks, push: along(SCRAPE_PUSH), dust: 0 };
        }
        case "glass":
          return {
            sparks: 0,
            push: [0, 0],
            dust: 0,
            ...sound("glass", GLASS_LEVEL * honkGain(distance)),
          };
        case "panel":
          return { sparks: 0, push: [0, 0], dust: 0 };
      }
    },
  };
}
