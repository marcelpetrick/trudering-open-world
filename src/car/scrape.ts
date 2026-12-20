// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-038: a loose bumper drags its low corner over the ground. Faster than 10 km/h on the
 * asphalt carriageway it throws sparks and scratches the road; on any ground it scrapes.
 */
import type { RoadSurface } from "../roads/height";
import { CLEAN_WEAR, panelState, type DamageState } from "./damage";
import type { CarState } from "./physics";

export type Bumper = "frontBumper" | "rearBumper";

/**
 * Where the low corner of a loose bumper meets the ground, in car space: metres to the left
 * and forwards of the car centre (the loose pose in surfaceDamage.ts puts it there).
 */
export const DRAG_POINTS: Readonly<Record<Bumper, readonly [number, number]>> = {
  frontBumper: [0.7, 1.8],
  rearBumper: [-0.69, -1.63],
};
const BUMPERS = Object.keys(DRAG_POINTS) as Bumper[];

/** Sparks start above this speed (km/h); each km/h above it adds SPARKS_PER_KMH per second. */
export const SPARK_KMH = 10;
const SPARKS_PER_KMH = 9;
/** Below this speed (km/h) the scrape is silent. */
const SILENT_KMH = 1;
const TOLERANCE = 1e-9;

export interface ScrapeSource {
  readonly panel: Bumper;
  /** World position of the dragging corner on the ground. */
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** Car speed in m/s, negative in reverse. */
  readonly speed: number;
  readonly surface: RoadSurface;
  /** Sparks per second; above 0 the corner also scratches the asphalt. */
  readonly rate: number;
}

/** Sparks per second from one dragging corner. */
export function sparkRate(speed: number, surface: RoadSurface): number {
  const kmh = Math.abs(speed) * 3.6;
  if (surface !== "carriageway" || kmh <= SPARK_KMH + TOLERANCE) return 0;
  return SPARKS_PER_KMH * (kmh - SPARK_KMH);
}

/**
 * Level (0 to 0.45) and pitch of the scraping sound: a grinding noise band and, on asphalt, a
 * metal ring. Both rise with speed up to 60 and 120 km/h.
 */
export function scrapeVoice(speed: number, surface: RoadSurface) {
  const kmh = Math.abs(speed) * 3.6;
  if (kmh < SILENT_KMH) return { gain: 0, grindHz: 0, ringGain: 0, ringHz: 0 };
  const asphalt = surface === "carriageway";
  const gain = 0.45 * Math.min(1, kmh / 60) * (asphalt ? 1 : 0.6);
  return {
    gain,
    grindHz: (900 + 30 * Math.min(kmh, 120)) * (asphalt ? 1 : 0.5),
    ringGain: asphalt ? gain / 2 : 0,
    ringHz: 2900 + 12 * Math.min(kmh, 120),
  };
}

/** The dragging corners of the loose bumpers, with the surface under each. */
export function scrapeSources(
  damage: DamageState,
  car: Pick<CarState, "x" | "z" | "heading" | "speed">,
  surfaceAt: (x: number, z: number) => RoadSurface,
): ScrapeSource[] {
  const wear = damage.wear ?? CLEAN_WEAR;
  const cos = Math.cos(car.heading);
  const sin = Math.sin(car.heading);
  return BUMPERS.filter((panel) => panelState(wear.panels[panel]) === "loose").map((panel) => {
    const [side, along] = DRAG_POINTS[panel];
    const x = car.x + side * cos + along * sin;
    const z = car.z - side * sin + along * cos;
    const surface = surfaceAt(x, z);
    return {
      panel,
      x,
      z,
      heading: car.heading,
      speed: car.speed,
      surface,
      rate: sparkRate(car.speed, surface),
    };
  });
}
