// SPDX-License-Identifier: GPL-3.0-or-later
// What the browser tests of the races share (REQ-099): the state, the start line and the gates.
import { expect, type Page } from "@playwright/test";
import { TRACKS, type Gate } from "../../../src/race/tracks";
import { teleport } from "./police";

const [SHORT] = TRACKS;
if (!SHORT) throw new Error("no tracks");
/** The gates of the shortest track. */
export const GATES = SHORT.gates;

/** Loads the game with the test hooks; a loaded machine needs a while for the first picture. */
export async function loadRace(page: Page) {
  await page.goto("./?teleport");
  await ready(page);
}
export const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });

export const race = (page: Page) =>
  page.evaluate(() => {
    const { race, shaderPrograms: programs } = window.__game ?? {};
    if (!race) throw new Error("no race in the test hook");
    return { ...race, programs };
  });

/** Puts the car so many metres before a gate, with its nose towards the way through. */
export function toGate(page: Page, number: number, metres: number, kmh = 0) {
  const { x, z, heading } = GATES[number % GATES.length] as Gate;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return teleport(page, { x: x - metres * sin, z: z - metres * cos, heading }, kmh);
}

/** Waits until the races are there and the car stands at the start line. */
export async function atTheStart(page: Page) {
  await page.waitForFunction(() => window.__game?.race?.ready === true, null, { timeout: 120_000 });
  expect((await race(page)).offer).toBeUndefined();
  await toGate(page, 0, 8);
  await expect.poll(async () => (await race(page)).offer).toBe("start");
}

/** Waits for the end of the countdown. */
export const go = (page: Page) =>
  expect
    .poll(async () => (await race(page)).holds, { message: "the countdown", timeout: 60_000 })
    .toBe(false);

/** Drives through the gates from `first` on, the start line at the end too. */
export async function throughTheGates(page: Page, first = 1) {
  for (let number = first; number <= GATES.length; number++) {
    expect((await race(page)).next).toBe(number);
    await toGate(page, number, 6, 40);
    await page.waitForFunction((number) => window.__game?.race?.next !== number, number, {
      timeout: 60_000,
    });
  }
}
