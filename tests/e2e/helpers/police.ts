// SPDX-License-Identifier: GPL-3.0-or-later
// What the browser tests of the police share: loading, driving, hits and the phases of a chase.
import { expect, type Page } from "@playwright/test";
import { TICKS_PER_SECOND, ticks } from "./simTime";

export interface Pose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/** Loads the game; with `arrestScene` off, a catch only holds the player for 5 s (REQ-061). */
export async function load(page: Page, search = "", { arrestScene = true } = {}) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  if (!arrestScene) {
    await page.addInitScript(() => {
      localStorage.setItem("trudering-open-world.arrest-scene", "0");
    });
  }
  await page.goto(`./?teleport${search}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

export const police = (page: Page) =>
  page.evaluate(() => {
    const state = window.__game?.police;
    if (!state) throw new Error("no police in the test hook");
    return state;
  });

export async function drive(page: Page) {
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
}

export const teleport = (page: Page, { x, z, heading }: Pose, kmh = 0) =>
  page.evaluate(
    ([x, z, heading, speed]) => {
      const { __teleport: put } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      put("car", x, z, heading, speed);
    },
    [x, z, heading, kmh / 3.6] as const,
  );

/** Reports a crash with a traffic car, as the traffic does it. Without `id` it does not count. */
export const hitTraffic = (page: Page, id?: number) =>
  page.evaluate((id) => {
    const car = window.__game?.car;
    if (!car) throw new Error("window.__game is not set");
    const ahead = [Math.sin(car.heading), Math.cos(car.heading)] as const;
    window.dispatchEvent(
      new CustomEvent("traffic-crash", {
        detail: {
          kind: "car",
          point: [car.x + 2.05 * ahead[0], car.z + 2.05 * ahead[1]],
          normal: [-ahead[0], -ahead[1]],
          impactSpeed: 6 / 3.6,
          ...(id !== undefined && { id }),
        },
      }),
    );
  }, id);

export async function startChase(page: Page) {
  for (const id of [101, 102, 103, 104]) await hitTraffic(page, id);
  expect((await police(page)).phase).toBe("chasing");
}

/** Waits for a state of the chase, at most `seconds` of game time. */
export async function phase(page: Page, wanted: string, seconds: number) {
  const until = (await ticks(page)) + seconds * TICKS_PER_SECOND;
  await page.waitForFunction(
    ([wanted, until]) =>
      window.__game?.police?.phase === wanted || (window.__game?.ticks ?? 0) > until,
    [wanted, until] as const,
    { timeout: 120_000 },
  );
  expect((await police(page)).phase).toBe(wanted);
}

/** Waits until the police car is on the road. */
export async function carShows(page: Page) {
  // It shows with a drawn frame, see the blue dot below.
  await page.waitForFunction(() => window.__game?.police?.car !== undefined, null, {
    timeout: 120_000,
  });
}
