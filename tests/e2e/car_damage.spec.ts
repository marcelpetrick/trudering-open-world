// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-020: a crash at full speed, the explosion, the ejected driver and the new car.
import { expect, test, type Page } from "@playwright/test";

const TREE = { x: -84.5, z: -97.28, heading: 0 };
type Crash = Extract<WindowEventMap["car-event"]["detail"], { type: "crash" }>["crash"];

async function openCar(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const events: WindowEventMap["car-event"]["detail"][] = [];
    Object.defineProperty(window, "damageEvents", { value: events });
    window.addEventListener("car-event", ({ detail }) => events.push(detail));
  });
  await page.goto("./?teleport");
  await page.waitForFunction(() => window.__ready === true);
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Car · 0 km/h");
  return errors;
}

test("a 180 km/h tree crash costs 100 points, explodes once, and respawns clean", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await openCar(page);
  const spawn = await page.evaluate(() => {
    const car = window.__game?.car;
    if (!car) throw new Error("Missing car hook");
    return { x: car.x, z: car.z, heading: car.heading };
  });
  await page.evaluate(({ x, z, heading }) => {
    const game = window as unknown as {
      __teleport(who: "car", x: number, z: number, heading: number, speed: number): void;
    };
    game.__teleport("car", x, z, heading, 181 / 3.6);
  }, TREE);
  await expect.poll(() => page.evaluate(() => window.__game?.car.wreck)).toBe(true);
  await expect(page.locator("#mode")).toHaveText("Walk");
  await expect(page.locator("#car-health")).toBeHidden();
  const hit = await page.evaluate(() => {
    const game = window as unknown as { damageEvents: WindowEventMap["car-event"]["detail"][] };
    return game.damageEvents.find((event) => event.type === "crash") as {
      type: "crash";
      crash: Crash;
    };
  });
  expect(hit.crash).toMatchObject({ kind: "tree", health: 0, cost: 100 });
  expect(hit.crash.impactSpeed * 3.6).toBeGreaterThanOrEqual(180);
  await expect.poll(() => page.evaluate(() => window.__game?.effects.glow ?? 0)).toBeGreaterThan(0);
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Walk");
  await expect
    .poll(() => page.evaluate(() => window.__game?.car.respawns), { timeout: 60_000 })
    .toBe(1);
  const fresh = await page.evaluate(() => window.__game?.car);
  expect(fresh).toMatchObject({
    ...spawn,
    speed: 0,
    health: 100,
    wreck: false,
    explosions: 1,
    driveFactor: 1,
    scratchCount: 0,
  });
  expect(Object.values(fresh?.panels ?? {})).toEqual(Array(12).fill("intact"));
  expect(Object.values(fresh?.glass ?? {})).toEqual(Array(6).fill("intact"));
  expect(errors).toEqual([]);
});

test("a traffic impact uses the same curve and its wreck timer runs during fly mode", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openCar(page);
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Walk");
  const player = await page.evaluate(() => window.__game?.player);
  const { hits, lastHitTick } = await page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("Missing game hook");
    const car = game.car;
    const heading = car.heading;
    const point = [car.x + 2.05 * Math.sin(heading), car.z + 2.05 * Math.cos(heading)];
    const normal = [-Math.sin(heading), -Math.cos(heading)];
    const hit = (speed: number) => {
      window.dispatchEvent(
        new CustomEvent("traffic-crash", {
          detail: { kind: "car", point, normal, impactSpeed: speed / 3.6 },
        }),
      );
      return game.car.health;
    };
    return { hits: [hit(50), hit(180)], lastHitTick: game.ticks };
  });
  expect(hits).toEqual([85, 85]);
  await expect
    .poll(() => page.evaluate(() => window.__game?.ticks ?? 0), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(lastHitTick + 60);
  const after = await page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("Missing game hook");
    const car = game.car;
    window.dispatchEvent(
      new CustomEvent("traffic-crash", {
        detail: {
          kind: "car",
          point: [car.x, car.z + 2.05],
          normal: [0, -1],
          impactSpeed: 180 / 3.6,
        },
      }),
    );
    return game.car.health;
  });
  expect(after).toBe(0);
  expect(await page.evaluate(() => window.__game?.player)).toEqual(player);
  await page.keyboard.press("KeyV");
  await expect(page.locator("#mode")).toHaveText("Fly");
  await expect
    .poll(() => page.evaluate(() => window.__game?.car.respawns), { timeout: 60_000 })
    .toBe(1);
  await expect(page.locator("#mode")).toHaveText("Fly");
});
