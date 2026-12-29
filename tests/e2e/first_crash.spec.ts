// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073 in the built game: the first hits of a drive and the first car that comes near need no new
// shader, so no picture waits for the graphics card. The vehicles that are built ahead need none too.
import { expect, test, type Page } from "./helpers/test";
import { drawsOnDemand } from "./helpers/guard";
import { drive, load, teleport, type Pose } from "./helpers/police";
import { drawnSince, ticks, ticksPassed, allLoaded } from "./helpers/simTime";

/** 6 m before a tree of 14 m beside Turnerstraße, with free ground on the way. */
const BEFORE_TREE = { x: -84.5, z: -97.28 - 6, heading: 0 };
/** A model is built ahead in some steps, one every 15th picture. */
const PICTURES_AHEAD = 450;

const state = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game?.npc) throw new Error("the game or its traffic is not there");
    return {
      programs: game.shaderPrograms,
      pictures: game.drawn.frames,
      things: game.broken.things.map(({ kind }) => kind as string),
      trees: game.broken.trees.length,
      wrecks: game.npc.wrecks,
      loose: game.npc.looseParts,
    };
  });

/** So far (m) before a place, on the way to it. */
const before = ({ x, z, heading }: Pose, metres: number): Pose => ({
  x: x - metres * Math.sin(heading),
  z: z - metres * Math.cos(heading),
  heading,
});

/** Lets the game run for some steps, and until a picture shows the last one. */
async function play(page: Page, steps: number) {
  await ticksPassed(page, await ticks(page), steps);
  await drawnSince(page, await ticks(page));
}

/** Drives at the front of the nearest traffic car until one is hit. */
async function hitTrafficCar(page: Page) {
  await expect(async () => {
    const other = await page.evaluate(() => {
      const { car, npc } = window.__game ?? {};
      if (!car || !npc) throw new Error("the game or its traffic is not there");
      const far = ({ x, z }: Pose) => Math.hypot(x - car.x, z - car.z);
      return [...npc.states.cars].sort((a, b) => far(a) - far(b))[0];
    });
    if (!other) throw new Error("no traffic car");
    const towards = { x: other.x, z: other.z, heading: other.heading + Math.PI };
    await teleport(page, before(towards, 9), 50);
    await play(page, 90);
    expect((await state(page)).wrecks).toBeGreaterThan(0);
  }).toPass({ timeout: 180_000 });
}

test("REQ-073 the first crash and the first near car need no new shader", async ({ page }) => {
  test.setTimeout(300_000);
  // Only what a picture needs counts here, not the picture itself.
  await drawsOnDemand(page);
  const streets = page.waitForResponse(/\/streetlife\.json(\?|$)/);
  const errors = await load(page, "&npc=1&quality=high&volume=0");
  const { parkedCars } = (await (await streets).json()) as { parkedCars: number[][] };
  const [x = 0, z = 0, heading = 0] = parkedCars[0] ?? [];
  const parked = { x, z, heading };
  await allLoaded(page);
  const start = await state(page);
  expect(start).toMatchObject({ things: [], trees: 0, wrecks: 0, loose: 0 });
  const programs: Record<string, number> = {};
  const count = async (after: string) => {
    programs[after] = (await state(page)).programs - start.programs;
  };

  await drive(page);
  // Far enough for its simplest form, and then right beside it.
  await teleport(page, before(parked, 150));
  await play(page, 10);
  await teleport(page, before(parked, 9));
  await play(page, 10);
  await count("a far car comes near");

  // Somebody of the street can stand in the way on a slow machine, so this drives again.
  await expect(async () => {
    await teleport(page, before(parked, 7), 45);
    await play(page, 30);
    expect((await state(page)).things).toEqual(["parkedCar"]);
  }).toPass({ timeout: 90_000 });
  await play(page, 90);
  await count("a parked car");

  await teleport(page, BEFORE_TREE, 35);
  await expect.poll(async () => (await state(page)).trees, { timeout: 60_000 }).toBe(1);
  await play(page, 90);
  await count("a tree");

  await hitTrafficCar(page);
  expect((await state(page)).loose).toBeGreaterThan(0);
  await count("a traffic car");

  await expect
    .poll(async () => (await state(page)).pictures, { timeout: 180_000 })
    .toBeGreaterThan(start.pictures + PICTURES_AHEAD);
  await count("the vehicles that are built ahead");
  expect(programs).toEqual({
    "a far car comes near": 0,
    "a parked car": 0,
    "a tree": 0,
    "a traffic car": 0,
    "the vehicles that are built ahead": 0,
  });
  expect(errors).toEqual([]);
});
