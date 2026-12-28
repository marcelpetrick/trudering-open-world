// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: V starts a toy airplane. It climbs, flies, never goes through the ground, a tree or a
// house and shows on the map. REQ-071: V leaves it on foot, high up with a parachute.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { sirenGain } from "../../src/audio/siren";
import type { VehicleId } from "../../src/car/spec";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { POLICE } from "../../src/police/rules";
import { ticks, ticksPassed } from "./helpers/simTime";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });
/** A lane where traffic cars stand behind a player on foot after about 20 s. */
const BUSY_LANE = { x: -1059.66, z: 787.38, heading: -2.7095 };

const plane = (page: Page) =>
  page.evaluate(() => {
    const now = window.__game?.plane;
    if (!now) throw new Error("no airplane in the air");
    return { ...now };
  });

const player = (page: Page) =>
  page.evaluate(() => {
    const { x, z } = window.__game?.player ?? { x: NaN, z: NaN };
    return { x, z };
  });

/** Waits until the figure under the parachute stands. */
const down = (page: Page) =>
  page.waitForFunction(() => window.__game?.chute === undefined, null, { timeout: 120_000 });

test("REQ-057 the airplane takes off, stays above the ground and lands the player", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const start = await player(page);

  await page.keyboard.press("KeyV");
  await expect(page.locator("#controls")).toHaveText(
    "WASD fly · Shift faster · drag to look · Space up · B horn · T drop · X load · C down · V land · H help",
  );
  await ticksPassed(page, await ticks(page), 180);
  const up = await plane(page);
  expect(up.visible).toBe(true);
  expect(up.y - up.groundY).toBeGreaterThan(8);

  // Two seconds ahead: the airplane moves, the player waits.
  await page.keyboard.down("KeyW");
  await ticksPassed(page, await ticks(page), 120);
  const ahead = await plane(page);
  expect(Math.hypot(ahead.x - up.x, ahead.z - up.z)).toBeGreaterThan(5);
  expect(await player(page)).toEqual(start);

  // Down into the ground at full speed: the middle of the ball stays its radius above it.
  await page.keyboard.down("KeyC");
  await page.keyboard.down("ShiftLeft");
  for (let i = 0; i < 6; i++) {
    await ticksPassed(page, await ticks(page), 45);
    const low = await plane(page);
    expect(low.y - low.groundY).toBeGreaterThan(1);
  }
  for (const key of ["ShiftLeft", "KeyC", "KeyW"]) await page.keyboard.up(key);

  const over = await plane(page);
  await page.keyboard.press("KeyV");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("walk");
  expect(await page.evaluate(() => window.__game?.plane === undefined)).toBe(true);
  await down(page);
  const landed = await player(page);
  // It may roll on for a few frames between the reading and the key.
  expect(Math.hypot(landed.x - over.x, landed.z - over.z)).toBeLessThan(65);
  expect(Math.hypot(landed.x - start.x, landed.z - start.z)).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

const pressFly = async (page: Page, mode: string) => {
  await page.keyboard.press("KeyV");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe(mode);
};

/** Flies ahead at full speed for some fixed steps. */
async function flyAhead(page: Page, steps: number) {
  for (const key of ["ShiftLeft", "KeyW"]) await page.keyboard.down(key);
  await ticksPassed(page, await ticks(page), steps);
  for (const key of ["KeyW", "ShiftLeft"]) await page.keyboard.up(key);
}

/** A crash of the vehicle with each of these traffic cars, as the traffic reports it. */
const hits = (page: Page, ids: readonly (number | undefined)[], kmh: number) =>
  page.evaluate(
    ([ids, kmh]) => {
      for (const id of ids) {
        const car = window.__game?.car;
        if (!car) throw new Error("window.__game is not set");
        const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
        window.dispatchEvent(
          new CustomEvent("traffic-crash", {
            detail: {
              kind: "car",
              point: [car.x + 2.05 * sin, car.z + 2.05 * cos],
              normal: [-sin, -cos],
              impactSpeed: kmh / 3.6,
              ...(typeof id === "number" && { id }),
            },
          }),
        );
      }
    },
    [ids, kmh] as const,
  );

/** The game at one moment. */
const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, player, car, plane, police, missions } = window.__game ?? {};
    if (!mode || !player || !car || !police) throw new Error("window.__game is not set");
    return { mode, player, car, plane: plane && { ...plane }, police, missions };
  });
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

test("REQ-057 the police follow the airplane but never catch it, and its crew stays out of an explosion of the empty vehicle", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./?mute=0&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("car");

  // Hits of the empty vehicle do not count; those of the driver do.
  await pressFly(page, "fly");
  await hits(page, [101, 102, 103, 104], 6);
  expect((await now(page)).police).toMatchObject({ phase: "idle", hits: 0 });
  await pressFly(page, "walk");
  await down(page);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("car");
  await hits(page, [201, 202, 203, 204], 6);
  expect((await now(page)).police.phase).toBe("chasing");

  // The airplane hovers over the vehicle until the police car is there, and 3 s longer.
  await pressFly(page, "fly");
  await page.waitForFunction(
    (range) => {
      const { plane, police } = window.__game ?? {};
      if (police?.phase !== "chasing") return true;
      const { car } = police;
      return !!plane && !!car && Math.hypot(plane.x - car.x, plane.z - car.z) < range;
    },
    POLICE.catchRange,
    { timeout: 120_000 },
  );
  await ticksPassed(page, await ticks(page), 180);
  expect((await now(page)).police.phase).toBe("chasing");

  // The siren is as loud as it is at the airplane, not at the vehicle.
  await flyAhead(page, 200);
  const away = await now(page);
  const { plane: ear, police } = away;
  if (!ear || !police.car) throw new Error("no airplane or no police car");
  expect(apart(ear, away.car)).toBeGreaterThan(60);
  const metres = Math.hypot(apart(ear, police.car), ear.y - ear.groundY);
  expect(police.siren).toBeCloseTo(sirenGain(metres), 6);

  // The empty vehicle explodes: the player flies on, and V puts them out where they are.
  await hits(page, [undefined], 180);
  const burning = await now(page);
  expect(burning.car).toMatchObject({ wreck: true, explosions: 1 });
  expect(burning.mode).toBe("fly");
  expect(burning.plane?.visible).toBe(true);
  const above = (await now(page)).plane;
  if (!above) throw new Error("no airplane");
  await pressFly(page, "walk");
  await down(page);
  const back = await now(page);
  expect(back.plane).toBeUndefined();
  expect(apart(back.player, above)).toBeLessThan(65);
  expect(apart(back.player, away.car)).toBeGreaterThan(40);
  expect(errors).toEqual([]);
});

/** One drawn frame: the waiting vehicle and its sound. */
interface VehicleFrame {
  readonly ticks: number;
  readonly mode: string;
  readonly speed: number;
  readonly driver: boolean | undefined;
  readonly tracks: number;
}

for (const [id, driver, tracks] of [
  ["hatchback", true, false],
  ["buggy", true, false],
  // Its driver sits inside and is never drawn.
  ["tank", undefined, true],
] as const satisfies readonly (readonly [VehicleId, boolean | undefined, boolean])[]) {
  test(`REQ-057 in flight nobody sits in the ${id} and its engine is off, and V leaves it where it is`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(([key, id]) => localStorage.setItem(key, id), [
      VEHICLE_STORAGE_KEY,
      id,
    ] as const);
    await page.goto("./?teleport&mute=0&volume=0");
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
    const vehicle = () =>
      page.evaluate(() => {
        const { car, audio } = window.__game ?? {};
        return { id: car?.vehicle, driver: car?.driver, engine: audio?.probe?.engineLevel ?? NaN };
      });
    const engine = async () => (await vehicle()).engine;
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("car");
    await expect.poll(engine).toBeGreaterThan(0.95);
    expect(await vehicle()).toMatchObject({ id, driver });

    // It rolls while the airplane takes off, so the tracks of the tank would still rattle.
    await page.evaluate(() => {
      const frames: object[] = [];
      Object.assign(window, { vehicleFrames: frames });
      const look = () => {
        const game = window.__game;
        if (!game) return;
        const { ticks, mode, car, audio } = game;
        frames.push({
          ticks,
          mode,
          speed: car.speed,
          driver: car.driver,
          tracks: audio.trackLevel,
        });
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
      const { car } = game();
      const { __teleport: put } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      put("car", car.x, car.z, car.heading, 12);
      function game() {
        if (!window.__game) throw new Error("window.__game is not set");
        return window.__game;
      }
    });
    await ticksPassed(page, await ticks(page), 5);
    await pressFly(page, "fly");
    await expect.poll(engine).toBeLessThan(0.01);
    await ticksPassed(page, await ticks(page), 60);
    await page.screenshot({ path: testInfo.outputPath(`empty-${id}.png`), timeout: 60_000 });
    const frames = await page.evaluate(
      () => (window as unknown as { vehicleFrames: VehicleFrame[] }).vehicleFrames,
    );
    const driving = frames.filter(({ mode, speed }) => mode === "car" && speed > 1);
    expect(driving.some((frame) => frame.tracks > 0)).toBe(tracks);
    // The first frame in the air can be from before the step that follows the key.
    const [first, ...rest] = frames.filter(({ mode }) => mode === "fly");
    const flying = rest.filter((frame) => frame.ticks > (first?.ticks ?? Infinity));
    expect(flying.some(({ speed }) => speed > 1)).toBe(true);
    expect(new Set(flying.map((frame) => frame.tracks))).toEqual(new Set([0]));
    expect(new Set(flying.map((frame) => frame.driver))).toEqual(new Set([driver && false]));

    const left = (await now(page)).car;
    await pressFly(page, "walk");
    await down(page);
    // On foot: nobody sits in the vehicle, its engine stays off and it stayed where it was.
    await expect.poll(engine).toBeLessThan(0.01);
    expect(await vehicle()).toMatchObject({ id, driver: driver && false });
    const after = await now(page);
    expect(apart(after.car, left)).toBeLessThan(0.5);
    expect(errors).toEqual([]);
  });
}

test("REQ-057 the way of an errand begins below the airplane", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await expect.poll(async () => (await now(page)).missions?.phase).toBe("offered");
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await now(page)).missions?.metres).toBeGreaterThan(0);
  const start = await now(page);
  await pressFly(page, "fly");
  await flyAhead(page, 240);
  // It stops, and the way is looked up twice a second.
  await ticksPassed(page, await ticks(page), 180);
  const { plane: above, missions, player: walker } = await now(page);
  const [first] = missions?.route ?? [];
  if (!above || !first) throw new Error("no airplane or no way");
  expect(walker).toEqual(start.player);
  expect(apart(above, walker)).toBeGreaterThan(60);
  expect(apart(first, above)).toBeLessThan(apart(first, walker));
  expect(missions?.metres).not.toBe(start.missions?.metres);
  // A checkpoint does not count in the air.
  expect(missions?.reached).toBe(0);
});

test("REQ-057 the traffic drives on over the place where the player took off", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("./?teleport&npc=1");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.evaluate(({ x, z, heading }) => {
    const { __teleport: put } = window as unknown as {
      __teleport: (who: "walker", x: number, z: number, heading: number) => void;
    };
    put("walker", x, z, heading);
  }, BUSY_LANE);
  await pressFly(page, "fly");
  // Every frame of 60 s: is a traffic car near the empty place, and does one stand there?
  const seen = await page.evaluate(async (place) => {
    const counts = { near: 0, standing: 0 };
    const until = (window.__game?.ticks ?? 0) + 3600;
    while ((window.__game?.ticks ?? 0) < until) {
      await new Promise(requestAnimationFrame);
      const cars = window.__game?.npc?.states.cars ?? [];
      const near = cars.filter(({ x, z }) => Math.hypot(x - place.x, z - place.z) < 30);
      if (near.length > 0) counts.near += 1;
      if (near.some(({ speed }) => speed < 0.1)) counts.standing += 1;
    }
    return counts;
  }, BUSY_LANE);
  console.log("Traffic at the place of the take-off:", JSON.stringify(seen));
  expect(seen.near).toBeGreaterThan(0);
  // A car may stand for a moment for another reason. Behind a player on foot they stand and queue.
  expect(seen.standing).toBeLessThan(seen.near / 4);
});
