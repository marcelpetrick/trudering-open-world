// SPDX-License-Identifier: GPL-3.0-or-later
// What the browser tests of taken cars, bicycles and the red line share (REQ-098, REQ-101, REQ-102).
import type { Page } from "@playwright/test";
import type { Pose } from "./police";

/** On the street in the east, 22 m before the red line; the heading leads straight out. */
export const EAST: Pose = { x: 965.4, z: 122.2, heading: 1.331 };
const LINE = 22;

type Spot = Pick<Pose, "x" | "z">;

export const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Metres from the place where the way of the tests crosses the red line. */
export const fromLine = (at: Spot) =>
  apart(at, {
    x: EAST.x + LINE * Math.sin(EAST.heading),
    z: EAST.z + LINE * Math.cos(EAST.heading),
  });
/** Metres beyond the red line on that way; below 0 inside the map. */
export const beyondLine = ({ x, z }: Spot) =>
  (x - EAST.x) * Math.sin(EAST.heading) + (z - EAST.z) * Math.cos(EAST.heading) - LINE;

/** The place so far (m) ahead of a pose and to the left of it, with another heading. */
export const beside = ({ x, z, heading }: Pose, ahead: number, left: number, turn = 0): Pose => ({
  x: x + ahead * Math.sin(heading) + left * Math.cos(heading),
  z: z + ahead * Math.cos(heading) - left * Math.sin(heading),
  heading: heading + turn,
});

/** Puts the walker or the vehicle there; the vehicle can roll at `speed` m/s. */
export const put = (page: Page, who: "walker" | "car", { x, z, heading }: Pose, speed = 0) =>
  page.evaluate(
    ([who, ...pose]) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: string, ...pose: readonly number[]) => void;
      };
      __teleport(who, ...pose);
    },
    [who, x, z, heading, speed] as const,
  );

/** The game at one moment. */
export const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, car, player, edge, take, bikes, police, race } = window.__game ?? {};
    if (!mode || !car || !player || !edge || !take || !bikes || !police || !race)
      throw new Error("a part of the game is not there");
    const { x, z, heading, speed, health, vehicle, taken, siren, wreck, respawns } = car;
    return {
      ...{ mode, take, phase: police.phase, quiz: police.quiz },
      car: { x, z, heading, speed, health, vehicle, taken, siren, wreck, respawns },
      player: { x: player.x, z: player.z },
      edge: { throws: edge.throws ?? NaN, flying: edge.flying ?? false },
      bikes: { places: bikes.places, riding: bikes.riding, moved: bikes.moved },
      race: { ...race },
    };
  });

/** The parked cars of the map. Call it before the page loads, and wait for it after that. */
export async function parkedCars(page: Page): Promise<readonly Pose[]> {
  const answer = await page.waitForResponse(/\/streetlife\.json(\?|$)/);
  const { parkedCars } = (await answer.json()) as { parkedCars: [number, number, number][] };
  return parkedCars.map(([x, z, heading]) => ({ x, z, heading }));
}
