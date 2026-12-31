// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: a red car, a buggy, the larger vans and a school bus drive in the traffic. The player takes
// each of them with F and drives it, and people ride in the taken bus.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { bus } from "../../src/car/busSpec";
import { BOX_VAN, BUGGY, BUS, HIGH_VAN, RED_CAR } from "../../src/cars/carShapes";
import { withoutPicture } from "./helpers/layout";
import { allLoaded, drawnNow, holdFor, ticks, ticksPassed } from "./helpers/simTime";
import { beside, putInGap } from "./helpers/street";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

type Npc = NonNullable<NonNullable<Window["__game"]>["npc"]>;
type Traffic = Npc["states"]["cars"][number];

type Place = readonly [x: number, z: number, heading: number];
/** A main street, on which the bus drives too. */
const MAIN_STREET: Place = [144, -293, 0];
/**
 * The type in the traffic, the ID in the menu, the words of the page (km/h) and a place on a main street. A
 * van is a car. The vehicle that the player leaves stays where it is, and the drivers there know it: they go
 * round it without a stop (REQ-028). So each type comes to a place of its own.
 */
const VEHICLES = [
  [RED_CAR, "hatchback", /^Car · \d+ km\/h$/, [275, -225, 0]],
  [BUGGY, "buggy", /^Buggy · \d+ km\/h$/, [25, -347, 0]],
  [HIGH_VAN, "hatchback", /^Car · \d+ km\/h$/, [-53, -414, 0]],
  [BOX_VAN, "hatchback", /^Car · \d+ km\/h$/, [-161, -464, 0]],
  [BUS, "bus", /^Bus · \d+ km\/h$/, MAIN_STREET],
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

/**
 * Sends one of this type, and puts the vehicle of the player across its lane until it stands. REQ-028: only
 * a driver who does not know the thing yet stands 3 s before it. So the vehicle is `away` first, and the
 * drivers forget it. One who comes the other way may still find it before this one.
 */
async function stopOne(page: Page, type: number, near: Place, away: Place): Promise<Traffic> {
  for (let attempt = 0; attempt < 8; attempt++) {
    await put(page, "car", away);
    await put(page, "walker", near);
    await ticksPassed(page, await ticks(page), 60);
    const id = await page.evaluate(([type, x, z]) => window.__game?.sendCar?.(type, x, z), [
      type,
      near[0],
      near[1],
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

/**
 * Presses F when it takes this very car, and tells how all was at this moment. F takes the nearest one, and
 * on a slow machine this one may have driven on since the last look, and another one stands in its place.
 */
const pressF = (page: Page, stood: Traffic, at: readonly [x: number, z: number]) =>
  page.evaluate(
    ([{ id, x, z }, [atX, atZ]]) => {
      const { car, take, npc } = window.__game ?? {};
      if (!car || !npc) throw new Error("window.__game is not set");
      const { cars } = npc.states;
      const same = cars.find((one) => one.id === id);
      if (take?.offers !== "traffic" || !same || Math.hypot(same.x - x, same.z - z) > 1)
        return undefined;
      /** How far the place is from the middle line of a car: its middle, and 2 m before and behind it. */
      const away = (one: { x: number; z: number; heading: number }) => {
        const [sin, cos] = [Math.sin(one.heading), Math.cos(one.heading)];
        const [dx, dz] = [atX - one.x, atZ - one.z];
        const along = Math.max(-2, Math.min(2, dx * sin + dz * cos));
        return Math.hypot(dx - along * sin, dz - along * cos);
      };
      if (cars.some((one) => one.id !== id && away(one) < away(same) + 1)) return undefined;
      const before = structuredClone({ car: { ...car }, cars });
      for (const type of ["keydown", "keyup"])
        window.dispatchEvent(new KeyboardEvent(type, { code: "KeyF", key: "f", bubbles: true }));
      return before;
    },
    [stood, at] as const,
  );

/**
 * F beside one that stands. A car waits only about 3 s behind a vehicle that was left on its lane, and
 * then drives round it. So the picture is taken once, and when the car has gone, the next one comes.
 */
async function takeOne(
  page: Page,
  type: number,
  places: readonly [near: Place, away: Place],
  picture: () => Promise<unknown>,
) {
  const side = bus.width / 2 + 0.9;
  for (let attempt = 0; attempt < 8; attempt++) {
    const stood = await stopOne(page, type, ...places);
    const at = from(stood, 0, side);
    await put(page, "walker", [...at, stood.heading - Math.PI / 2]);
    await ticksPassed(page, await ticks(page), 10);
    if (attempt === 0) await picture();
    const before = await pressF(page, stood, at);
    const target = before?.cars.find((car) => car.id === stood.id);
    if (!before || !target) continue;
    for (let look = 0; look < 15; look++) {
      await ticksPassed(page, await ticks(page), 30);
      const after = await now(page);
      if (after.mode === "car") return { target, own: before.car, after };
    }
  }
  throw new Error(`F took no vehicle of type ${type}`);
}

test("REQ-103 the player takes a red car, a buggy, two large vans and a school bus from the traffic", async ({
  page,
}, info) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./?npc=1&teleport&mute=0&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await allLoaded(page);
  const { shaderPrograms, car: home } = await now(page);
  const start: Place = [home.x, home.z, home.heading];

  for (const [type, id, words, near] of VEHICLES) {
    const { target, own, after } = await takeOne(page, type, [near, start], async () => {
      await drawnNow(page);
      await page.screenshot({ path: info.outputPath(`${type}-before.png`), timeout: 60_000 });
    });

    // This very vehicle, once, and its driver stands in the street.
    expect(after.car).toMatchObject({ vehicle: id, taken: type });
    // Up to 30 steps have passed since then, and a vehicle that was left on the lane may push it a little.
    expect(Math.hypot(after.car.x - target.x, after.car.z - target.z)).toBeLessThan(3);
    expect(after.cars.map((car) => car.id)).not.toContain(target.id);
    expect(after.drivers.map((driver) => driver.id)).toContain(target.id);
    // The own vehicle stays where it was, also when it is of the same kind.
    expect(after.take.left).toContainEqual({
      ...{ x: own.x, z: own.z, heading: own.heading, vehicle: own.vehicle, health: 100 },
    });
    await drawnNow(page);
    await expect(page.locator("#mode")).toHaveText(words);
    await page.screenshot({ path: info.outputPath(`${type}-taken.png`), timeout: 60_000 });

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
  expect((await now(page)).car).toMatchObject({ vehicle: "bus", taken: BUS });
  await drawnNow(page);
  await page.screenshot({ path: info.outputPath("guests.png"), timeout: 60_000 });
  await holdFor(page, "KeyW", 1);
  expect(errors).toEqual([]);
});

test("REQ-103 an error in a taken bus gives the player a red car, and the drive goes on", async ({
  page,
  allowed,
}) => {
  test.setTimeout(300_000);
  allowed.push("taken school bus");
  await withoutPicture(page);
  await page.goto("./?npc=1&teleport&mute=0&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await allLoaded(page);
  // The bus is the last to load, with the traffic: from then on one can be sent.
  const sent = () =>
    page.evaluate(([type, x, z]) => window.__game?.sendCar?.(type, x, z), [
      BUS,
      MAIN_STREET[0],
      MAIN_STREET[1],
    ] as const);
  await expect.poll(sent, { timeout: 120_000 }).toBeDefined();
  await page.evaluate((type) => window.__game?.takeCar?.(type, { health: 60 }), BUS);
  await expect.poll(async () => (await now(page)).car.vehicle).toBe("bus");
  await drawnNow(page);
  const before = await now(page);
  expect(before).toMatchObject({ mode: "car", car: { taken: BUS, health: 60 } });

  await page.evaluate(() => window.__guard?.breakNext?.("taken school bus"));
  await expect.poll(async () => (await now(page)).car.vehicle).toBe("hatchback");
  await drawnNow(page);
  const after = await now(page);
  expect(after).toMatchObject({ mode: "car", car: { taken: RED_CAR, health: 60 } });
  expect(Math.hypot(after.car.x - before.car.x, after.car.z - before.car.z)).toBeLessThan(0.1);
  expect(after.take.left).toEqual(before.take.left);
  // REQ-073: no new shader for it.
  expect(after.shaderPrograms).toBe(before.shaderPrograms);
  await expect(page.locator("#mode")).toHaveText(/^Car · \d+ km\/h$/);
  await page.keyboard.down("KeyS");
  await expect
    .poll(async () => {
      const { car } = await now(page);
      return Math.hypot(car.x - after.car.x, car.z - after.car.z);
    })
    .toBeGreaterThan(1);
  await page.keyboard.up("KeyS");
});
