// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: F takes a car of the traffic that stands. Its driver gets out, the player drives this very
// car, and the vehicle that they had stays in the street.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { drawnNow, ticks, ticksPassed } from "./helpers/simTime";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

type Npc = NonNullable<NonNullable<Window["__game"]>["npc"]>;
type Traffic = Npc["states"]["cars"][number];

const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, car, take, npc } = window.__game ?? {};
    if (!mode || !car || !take || !npc) throw new Error("window.__game is not set");
    return {
      ...{ mode, take, cars: npc.states.cars, drivers: npc.states.drivers },
      car: { x: car.x, z: car.z, heading: car.heading, vehicle: car.vehicle, colour: car.colour },
    };
  });

const put = (page: Page, who: "walker" | "car", at: readonly [number, number, number]) =>
  page.evaluate(
    ([who, [x, z, heading]]) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "walker" | "car", x: number, z: number, heading: number) => void;
      };
      __teleport(who, x, z, heading);
    },
    [who, at] as const,
  );

/** The place so far (m) ahead of a car and to the left of it. */
const from = ({ x, z, heading }: Traffic, ahead: number, left: number) => {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return [x + ahead * sin + left * cos, z + ahead * cos - left * sin] as const;
};

/** Puts the car of the player across the lane of a car, until one stands in front of it. */
async function stopOne(page: Page): Promise<Traffic> {
  const tried = new Set<number>();
  for (let attempt = 0; attempt < 6; attempt++) {
    const { cars, car } = await now(page);
    const away = ({ x, z }: Traffic) => Math.hypot(x - car.x, z - car.z);
    const [next] = cars
      .filter(({ id, speed, room }) => !tried.has(id) && speed > 3 && room > 60)
      .sort((a, b) => away(a) - away(b));
    if (!next) {
      await ticksPassed(page, await ticks(page), 120);
      continue;
    }
    tried.add(next.id);
    await put(page, "walker", [...from(next, 25, 6), next.heading + Math.PI]);
    await put(page, "car", [...from(next, 25, 0), next.heading + Math.PI / 2]);
    for (let look = 0; look < 20; look++) {
      await ticksPassed(page, await ticks(page), 30);
      const same = (await now(page)).cars.find(({ id }) => id === next.id);
      if (!same) break;
      if (same.speed < 0.2) return same;
    }
  }
  throw new Error("no car of the traffic stopped");
}

test("REQ-098 the player takes a car that stands, and the old one stays", async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./?npc=1&teleport&mute=0&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await expect.poll(async () => (await now(page)).cars.length).toBeGreaterThan(3);

  const target = await stopOne(page);
  const own = (await now(page)).car;
  await put(page, "walker", [...from(target, 0, 2.2), target.heading - Math.PI / 2]);
  await expect.poll(async () => (await now(page)).take.offers).toBe("traffic");
  await drawnNow(page);
  await expect(page.locator("#door-hint")).toHaveText("Press F to take this car");

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("car");
  const after = await now(page);
  // This very car, once.
  expect(Math.hypot(after.car.x - target.x, after.car.z - target.z)).toBeLessThan(1);
  expect(Math.cos(after.car.heading - target.heading)).toBeGreaterThan(0.99);
  expect(after.cars.map(({ id }) => id)).not.toContain(target.id);
  // Its driver stands in the street, and the own car is where it was.
  expect(after.drivers.map(({ id }) => id)).toContain(target.id);
  expect(after.take.left).toEqual([
    { x: own.x, z: own.z, heading: own.heading, vehicle: own.vehicle, health: 100 },
  ]);

  await page.keyboard.down("KeyS");
  await expect
    .poll(async () => {
      const { car } = await now(page);
      return Math.hypot(car.x - after.car.x, car.z - after.car.z);
    })
    .toBeGreaterThan(2);
  await page.keyboard.up("KeyS");
  expect(errors).toEqual([]);
});
