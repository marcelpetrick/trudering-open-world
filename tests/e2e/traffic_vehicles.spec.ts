// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: a red car, a buggy and a school bus drive in the traffic. The player takes each of them
// with F and drives it, and people ride in the taken bus.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { bus } from "../../src/car/busSpec";
import { allLoaded, drawnNow, holdFor, ticks, ticksPassed } from "./helpers/simTime";
import { beside, putInGap } from "./helpers/street";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

type Npc = NonNullable<NonNullable<Window["__game"]>["npc"]>;
type Traffic = Npc["states"]["cars"][number];

/** A main street, on which the bus drives too. */
const MAIN_STREET = [144, -293, 0] as const;
/** The type in the traffic, the ID in the menu and the words of the page (km/h). */
const VEHICLES = [
  [9, "hatchback", /^Car · \d+ km\/h$/],
  [10, "buggy", /^Buggy · \d+ km\/h$/],
  [11, "bus", /^Bus · \d+ km\/h$/],
] as const;

const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, car, take, npc, shaderPrograms, riders } = window.__game ?? {};
    if (!mode || !car || !take || !npc) throw new Error("window.__game is not set");
    return {
      ...{ mode, take, cars: npc.states.cars, drivers: npc.states.drivers, shaderPrograms },
      car: { ...car },
      riders: riders?.guests && structuredClone({ ...riders }),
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

/** Sends one of this type, and puts the vehicle of the player across its lane until it stands. */
async function stopOne(page: Page, type: number): Promise<Traffic> {
  for (let attempt = 0; attempt < 8; attempt++) {
    await put(page, "walker", MAIN_STREET);
    await ticksPassed(page, await ticks(page), 60);
    const id = await page.evaluate(([type, x, z]) => window.__game?.sendCar?.(type, x, z), [
      type,
      MAIN_STREET[0],
      MAIN_STREET[1],
    ] as const);
    const find = async () => (await now(page)).cars.find((car) => car.id === id);
    const sent = await find();
    if (!sent) continue;
    expect(sent.type).toBe(type);
    await put(page, "walker", [...from(sent, 25, 7), sent.heading + Math.PI]);
    await put(page, "car", [...from(sent, 25, 0), sent.heading + Math.PI / 2]);
    for (let look = 0; look < 20; look++) {
      await ticksPassed(page, await ticks(page), 30);
      const same = await find();
      if (!same) break;
      if (same.speed < 0.2) return same;
    }
  }
  throw new Error(`no vehicle of type ${type} stopped`);
}

test("REQ-103 the player takes a red car, a buggy and a school bus from the traffic", async ({
  page,
}, info) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./?npc=1&teleport&mute=0&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await allLoaded(page);
  const { shaderPrograms, car: home } = await now(page);

  for (const [type, id, words] of VEHICLES) {
    const target = await stopOne(page, type);
    const own = (await now(page)).car;
    const side = bus.width / 2 + 0.9;
    await put(page, "walker", [...from(target, 0, side), target.heading - Math.PI / 2]);
    await expect.poll(async () => (await now(page)).take.offers).toBe("traffic");
    await drawnNow(page);
    await page.screenshot({ path: info.outputPath(`${id}-before.png`), timeout: 60_000 });
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("car");

    // This very vehicle, once, and its driver stands in the street.
    const after = await now(page);
    expect(after.car).toMatchObject({ vehicle: id, taken: type });
    expect(Math.hypot(after.car.x - target.x, after.car.z - target.z)).toBeLessThan(1);
    expect(after.cars.map((car) => car.id)).not.toContain(target.id);
    expect(after.drivers.map((driver) => driver.id)).toContain(target.id);
    // The own vehicle stays where it was, also when it is of the same kind.
    expect(after.take.left).toContainEqual({
      ...{ x: own.x, z: own.z, heading: own.heading, vehicle: own.vehicle, health: 100 },
    });
    await drawnNow(page);
    await expect(page.locator("#mode")).toHaveText(words);
    await page.screenshot({ path: info.outputPath(`${id}-taken.png`), timeout: 60_000 });

    await page.keyboard.down("KeyS");
    await expect
      .poll(async () => {
        const { car } = await now(page);
        return Math.hypot(car.x - after.car.x, car.z - after.car.z);
      })
      .toBeGreaterThan(2);
    await page.keyboard.up("KeyS");
    if (id !== "bus") {
      await page.keyboard.press("KeyF");
      await expect.poll(async () => (await now(page)).mode).toBe("walk");
    }
  }
  // REQ-073: they need the shaders of the vehicles of the menu, which are there.
  expect((await now(page)).shaderPrograms).toBe(shaderPrograms);

  // REQ-090: people get into the taken bus. The groups near the start are the same in each game.
  await put(page, "car", [home.x, home.z, home.heading]);
  const berths = async () => ((await now(page)).riders?.waiting ?? []).filter((one) => one.berth);
  await expect.poll(async () => (await berths()).length, { timeout: 180_000 }).toBeGreaterThan(0);
  const stop = (await berths())[0];
  if (!stop?.berth) throw new Error("nobody waits for the bus");
  await page.keyboard.down("Space");
  const half = bus.length / 2;
  const room = { behind: half + 30, ahead: half + 14 };
  await putInGap(page, beside(stop.berth, -1 - bus.exit.along, 0), 3, room);
  await expect
    .poll(async () => (await now(page)).riders?.aboard?.length ?? 0, { timeout: 120_000 })
    .toBe(stop.ids.length);
  await page.keyboard.up("Space");
  expect((await now(page)).car).toMatchObject({ vehicle: "bus", taken: 11 });
  await drawnNow(page);
  await page.screenshot({ path: info.outputPath("guests.png"), timeout: 60_000 });
  await holdFor(page, "KeyW", 1);
  expect(errors).toEqual([]);
});
