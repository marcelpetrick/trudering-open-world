// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the race for two, as a test plays it: the way to the grid, the places of the racers, and a
// racer who drives through one gate after the other.
import { CITY_COURSE } from "../../../src/modes/cityRace/course";
import { expect as baseExpect, type Page } from "./test";
import { ticks, ticksPassed } from "./simTime";

/** A loaded machine needs some seconds for a frame. */
export const expect = baseExpect.configure({ timeout: 90_000 });
export const RED = 0;
export const BLUE = 1;
export const { gates: GATES } = CITY_COURSE;

export type Spot = Readonly<{ x: number; z: number }>;
export const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** The race at one moment. */
export const race = (page: Page) =>
  page.evaluate(() => {
    const { twoPlayers } = window.__game ?? {};
    if (!twoPlayers?.racers) throw new Error("no race");
    const { phase, racers, seconds = 0, cars } = twoPlayers;
    return { phase, racers, seconds, cars };
  });
export const phase = async (page: Page, wanted: string) => {
  await expect
    .poll(() => page.evaluate(() => window.__game?.twoPlayers?.phase), { timeout: 240_000 })
    .toBe(wanted);
};

/** The page with the start screen, and both cars on the grid. */
export async function toGrid(page: Page, search = "") {
  await page.goto(`./?race2&teleport&volume=0${search}`);
  await phase(page, "grid");
}
/** START has come. */
export async function toStart(page: Page, search = "") {
  await toGrid(page, search);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await phase(page, "running");
}

/** Puts the vehicle of a racer so far (m) before a gate, on the way through it. */
export async function beforeGate(
  page: Page,
  racer: number,
  number: number,
  { metres = 6, speed = 0, health = 100, turned = false, left = 0 } = {},
) {
  const { x, z, heading } = GATES[number] as (typeof GATES)[number];
  const way = heading + (turned ? Math.PI : 0);
  const [sin, cos] = [Math.sin(way), Math.cos(way)];
  await page.evaluate(
    ([racer, pose, speed, health]) => window.__game?.twoPlayers?.put(racer, pose, speed, health),
    [
      racer,
      { x: x - metres * sin + left * cos, z: z - metres * cos - left * sin, heading: way },
      speed,
      health,
    ] as const,
  );
}

/** A racer rolls through all gates that they still need. */
export async function throughAll(page: Page, racer: number) {
  for (let most = 0; most < 30; most++) {
    const { next, status } = (await race(page)).racers[racer] as { next: number; status: string };
    if (status !== "racing") return;
    await beforeGate(page, racer, next, { metres: 4, speed: 15 });
    const from = await ticks(page);
    await ticksPassed(page, from, 30);
  }
  throw new Error("this racer does not get through the gates");
}
