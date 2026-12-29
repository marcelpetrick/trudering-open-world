// SPDX-License-Identifier: GPL-3.0-or-later
// What the browser tests of taken cars, bicycles and the red line share (REQ-098, REQ-101, REQ-102).
import { expect, type Page } from "@playwright/test";
import type { Pose } from "./police";
import { TICKS_PER_SECOND, ticks, ticksPassed } from "./simTime";

/** On the street in the east, 22 m before the red line; the heading leads straight out. */
export const EAST: Pose = { x: 965.4, z: 122.2, heading: 1.331 };
const LINE = 22;
/** Up to so far (m) from the middle of a lane a car is in the way; the next lane is 3 m away. */
const LANE_SIDE = 2.4;
/** So long (s, game time) `putInGap` waits for a free lane. */
const GAP_SECONDS = 60;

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

/**
 * Puts the vehicle on a lane at the moment when no car or wreck is there, from `behind` m behind the
 * place to `ahead` m ahead of it. On top of a car the game pushes the vehicle aside, and that car waits
 * for it: then neither gets away. The vehicle must not hold up the traffic at the place while it waits.
 */
export async function putInGap(
  page: Page,
  pose: Pose,
  speed: number,
  { behind, ahead }: { readonly behind: number; readonly ahead: number },
) {
  const until = (await ticks(page)) + GAP_SECONDS * TICKS_PER_SECOND;
  const { x, z, heading } = pose;
  const answer = await page.waitForFunction(
    ({ x, z, heading, speed, behind, ahead, side, until }) => {
      const { npc, ticks = 0 } = window.__game ?? {};
      if (!npc) throw new Error("no traffic in the test hook");
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const isFull = [...npc.states.cars, ...npc.states.wrecks].some((car) => {
        const [dx, dz] = [car.x - x, car.z - z];
        const along = dx * sin + dz * cos;
        return along > -behind && along < ahead && Math.abs(dx * cos - dz * sin) < side;
      });
      if (isFull) return ticks > until ? "full" : undefined;
      const { __teleport } = window as unknown as {
        __teleport: (who: "car", ...pose: readonly number[]) => void;
      };
      // In the same moment, so that no car comes in between.
      __teleport("car", x, z, heading, speed);
      return "put";
    },
    { x, z, heading, speed, behind, ahead, side: LANE_SIDE, until },
    { timeout: 120_000 },
  );
  if ((await answer.jsonValue()) !== "put")
    throw new Error(`the lane at ${x}, ${z} was not free for ${GAP_SECONDS} s`);
}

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

/** The player walks up to a bicycle that stands at the station, and gets on by itself. */
export async function getOnBicycle(page: Page) {
  const bike = (await now(page)).bikes.places.find(({ kind }) => kind === "station");
  if (!bike) throw new Error("no bicycle at the station");
  await put(page, "walker", beside(bike, 4.5, 0, Math.PI));
  await ticksPassed(page, await ticks(page), 30);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await now(page)).bikes.riding, { timeout: 120_000 }).toBeDefined();
  await page.keyboard.up("KeyW");
  const on = await now(page);
  expect(on).toMatchObject({ mode: "car", car: { vehicle: "bicycle" } });
  return on.bikes.riding as number;
}

/** The parked cars of the map. Call it before the page loads, and wait for it after that. */
export async function parkedCars(page: Page): Promise<readonly Pose[]> {
  const answer = await page.waitForResponse(/\/streetlife\.json(\?|$)/);
  const { parkedCars } = (await answer.json()) as { parkedCars: [number, number, number][] };
  return parkedCars.map(([x, z, heading]) => ({ x, z, heading }));
}
