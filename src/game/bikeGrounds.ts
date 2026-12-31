// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: the ground on which no bicycle stands, because a race, a ramp or the tank garage needs it.
 * Pure; src/street/bikes.ts places the bicycles.
 */
import { isDry, isOffTracks } from "./keepOff";
import { FORECOURT, placeAt } from "../city/garage/site";
import { CITY_COURSE } from "../modes/cityRace/course";
import { TRACKS, type Gate } from "../race/tracks";
import type { Ground } from "../street/bikes";
import type { Ramp } from "../street/ramps";

/** Round a gate of a race, and round the way between two gates off the road (m). */
const GATE = 14;
/** Beside the posts of an arch (m). */
const ARCH = 2.5;
/** Before the low end of a ramp, behind its edge, to each side of its line, and from point to point (m). */
const RAMP = { before: 40, behind: 60, beside: 6, every: 6 } as const;

/** From one gate towards the next. */
function between(from: Gate, to: Gate): Ground[] {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const count = Math.ceil(Math.hypot(dx, dz) / GATE);
  return Array.from({ length: count }, (_, i) => ({
    ...{ x: from.x + (dx * i) / count, z: from.z + (dz * i) / count },
    radius: GATE,
  }));
}

export function bikeGrounds(
  ramps: readonly Pick<Ramp, "x" | "z" | "heading" | "length">[],
): Ground[] {
  return [
    ...TRACKS.flatMap(({ id, gates }) =>
      // No street leads round the field.
      id === "field"
        ? gates.flatMap((from, i) => between(from, gates[(i + 1) % gates.length] as Gate))
        : gates.map(({ x, z }) => ({ x, z, radius: GATE })),
    ),
    ...CITY_COURSE.gates.map(({ x, z, width }) => ({ x, z, radius: width / 2 + ARCH })),
    { ...placeAt(FORECOURT / 2, 0), radius: FORECOURT + 3 },
    ...ramps.flatMap(({ x, z, heading, length }) => {
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const count = Math.ceil((RAMP.before + length + RAMP.behind) / RAMP.every);
      return Array.from({ length: count + 1 }, (_, i) => {
        const along = i * RAMP.every - RAMP.before;
        return { x: x + along * sin, z: z + along * cos, radius: RAMP.beside };
      });
    }),
  ];
}

/** The land inside the map: the ponds and the tracks are in no other list of the game. */
export const onLand =
  (contains: (x: number, z: number) => boolean) =>
  (x: number, z: number): boolean =>
    contains(x, z) && isDry(x, z, 0) && isOffTracks(x, z, 0);
