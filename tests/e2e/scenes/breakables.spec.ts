// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: only houses are indestructible. The car drives through a fence, a hedge and a tree of
// the real map and shoves a parked car, a slow car is stopped, and a house holds at 200 km/h. The
// scene runs on the manual clock (60 Hz ticks), so every run gives the same result.
import { expect, test, type Page } from "../helpers/test";
import { CAR_LENGTH, CAR_WIDTH } from "../../../src/car/spec";
import { openScene } from "../helpers/scene";
import { contactAt, wallAt } from "../helpers/sceneWorld";

interface Spot {
  readonly x: number;
  readonly z: number;
  /** The way the car drives through it; the road up to it is free. */
  readonly heading: number;
}
/** The middle of a 238 m fence and of a 20 m hedge, and a broadleaf tree of 15.9 m. */
const FENCE: Spot = { x: -338.11, z: 244.02, heading: 2.1364 };
const HEDGE: Spot = { x: -345.29, z: -89.49, heading: 1.6834 };
const TREE: Spot = { x: -84.9, z: 49.7, heading: 0 };
/** A parked hatchback, driven at from behind; the 14 m before and behind it are free. */
const PARKED: Spot = { x: -40.45, z: 403.84, heading: 4.103 };
const RUN_UP = 7;

/** Lets the car roll at a spot from RUN_UP metres before it and reports what happened. */
function drive(page: Page, spot: Spot, kmh: number, ticks: number, runUp = RUN_UP) {
  const { x, z, heading } = spot;
  const start = { x: x - Math.sin(heading) * runUp, z: z - Math.cos(heading) * runUp };
  return page.evaluate(
    ({ start, heading, kmh, ticks }) => {
      const game = window.__game;
      const capture = game?.capture;
      const { __teleport: teleport } = window as unknown as {
        __teleport?: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      if (!game || !capture || !teleport) throw new Error("Missing scene hooks");
      const known = game.broken.things.length;
      // It puts a new car there, with full health.
      teleport("car", start.x, start.z, heading, kmh / 3.6);
      const health = game.car.health;
      // Speed in the tick before the first break and right after it.
      let before = kmh;
      let after: number | undefined;
      for (let i = 0; i < ticks; i++) {
        if (after === undefined) before = game.car.speed * 3.6;
        capture.tick([]);
        if (after === undefined && game.broken.things.length > known) after = game.car.speed * 3.6;
      }
      const { x, z } = game.car;
      return {
        car: { x, z, heading: game.car.heading },
        before,
        after,
        /** How far the car came, in m along its way. */
        way: (x - start.x) * Math.sin(heading) + (z - start.z) * Math.cos(heading),
        cost: health - game.car.health,
        speed: game.car.speed * 3.6,
        things: game.broken.things.slice(known),
        pieces: game.broken.pieces,
      };
    },
    { start, heading, kmh, ticks },
  );
}

/** Draws a frame beside a spot and saves it as test output when it gets a file name. */
async function photo(page: Page, { x, z, heading }: Spot, path?: string) {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const ground = contactAt({ x, z });
  const eye = { x: x + cos * 9 - sin * 7, y: ground + 4, z: z - sin * 9 - cos * 7 };
  const target = { x: x + sin * 3, y: ground + 0.8, z: z + cos * 3 };
  const { render, errors } = await page.evaluate(
    async (camera) => {
      const game = window.__game;
      await game?.capture?.frame({ camera });
      return { render: game?.render, errors: game?.graphics?.errors };
    },
    { eye, target },
  );
  expect(errors).toEqual([]);
  if (path) await page.screenshot({ path });
  if (!render) throw new Error("Missing frame counts");
  return { calls: render.calls, triangles: render.triangles };
}

test("the car breaks a fence, a hedge and a tree on the real map; a house holds", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openScene(page, "&teleport=1");
  await page.evaluate(async () => {
    await window.__game?.runScene?.({ mode: "car", hz: 60, seed: 1, ticks: 1, inputs: [] });
  });
  const log: { tree?: unknown; house?: unknown } & Record<string, unknown> = {};

  // Every car passes a hedge at 10 km/h; a fence still pushes back like a wall then.
  for (const { name, spot, below, opens, ticks, runUp, cost } of [
    { name: "fence", spot: FENCE, below: 10, opens: 40, ticks: 60, runUp: RUN_UP, cost: 2 },
    { name: "hedge", spot: HEDGE, below: 5, opens: 10, ticks: 240, runUp: 3.5, cost: 0 },
  ] as const) {
    const slow = await drive(page, spot, below, 180, 3.5);
    expect(slow.things, name).toEqual([]);
    expect(slow.way, name).toBeLessThan(3.5 - 1.5);
    const standing = await photo(page, spot);
    const fast = await drive(page, spot, opens, ticks, runUp);
    log[name] = { slow, fast };
    expect(
      fast.things.map(({ kind }) => kind),
      name,
    ).toEqual([name]);
    const [torn] = fast.things;
    const from = torn?.from ?? [NaN, NaN];
    const to = torn?.to ?? [NaN, NaN];
    const width = Math.hypot(to[0] - from[0], to[1] - from[1]);
    expect(width, name).toBeGreaterThanOrEqual(2);
    expect(width, name).toBeLessThanOrEqual(4);
    // It costs little speed and little health.
    expect((fast.after ?? 0) / fast.before, name).toBeGreaterThan(0.9);
    expect(fast.cost, name).toBe(cost);
    expect(fast.way, name).toBeGreaterThan(runUp + 2);
    const open = await photo(
      page,
      spot,
      name === "fence" ? info.outputPath("fence-open.png") : undefined,
    );
    // The opening stays: the slow car rolls through now.
    const again = await drive(page, spot, 10, 180, 3.5);
    expect(again.things, name).toEqual([]);
    expect(again.way, name).toBeGreaterThan(3.5);
    Object.assign(log, { [`${name} frames`]: { standing, open } });
  }

  // Every tree holds below 50 km/h and falls from there on (47 and 53 km/h at the trunk).
  const stopped = await drive(page, TREE, 48, 60);
  expect(stopped.things).toEqual([]);
  expect(stopped.way).toBeLessThan(RUN_UP - 1.5);
  const standing = await photo(page, TREE);
  const felled = await drive(page, TREE, 54, 240);
  const lying = await photo(page, TREE, info.outputPath("tree-lies.png"));
  log.tree = { stopped, felled, standing, lying };
  expect(felled.things).toMatchObject([{ kind: "bigTree", tilt: Math.PI / 2, landed: true }]);
  expect((felled.after ?? 1) / felled.before).toBeLessThan(0.45);
  expect(felled.cost).toBeGreaterThan(12);
  expect(felled.way).toBeGreaterThan(RUN_UP);
  // The slow car stands beside the trunk, not in it: 50 to 70 degrees off its way.
  const { foot = [NaN, NaN], toward = [NaN, NaN] } = felled.things[0] ?? {};
  const [sin, cos] = [Math.sin(felled.car.heading), Math.cos(felled.car.heading)];
  const angle = Math.acos(toward[0] * sin + toward[1] * cos) * (180 / Math.PI);
  expect(angle).toBeGreaterThan(45);
  expect(angle).toBeLessThan(75);
  for (let along = 0; along < 10; along += 0.1) {
    const dx = foot[0] + toward[0] * along - felled.car.x;
    const dz = foot[1] + toward[1] * along - felled.car.z;
    const inside =
      Math.abs(dx * sin + dz * cos) < CAR_LENGTH / 2 &&
      Math.abs(dx * cos - dz * sin) < CAR_WIDTH / 2;
    expect(inside, `${along.toFixed(1)} m up the trunk`).toBe(false);
  }

  const held = await drive(page, PARKED, 22, 120);
  expect(held.things).toEqual([]);
  expect(held.way).toBeLessThan(RUN_UP - 3);
  const shoved = await drive(page, PARKED, 60, 240);
  log.parked = { held, shoved, frame: await photo(page, PARKED, info.outputPath("shoved.png")) };
  expect(shoved.things).toMatchObject([{ kind: "parkedCar" }]);
  expect((shoved.after ?? 1) / shoved.before).toBeLessThan(0.45);
  const { car: moved } = shoved.things[0] ?? {};
  const way = Math.hypot((moved?.x ?? NaN) - PARKED.x, (moved?.z ?? NaN) - PARKED.z);
  expect(way).toBeGreaterThan(3);
  expect(way).toBeLessThan(25);
  // It is solid where it stands now.
  const there = { x: moved?.x ?? NaN, z: moved?.z ?? NaN, heading: PARKED.heading };
  const again = await drive(page, there, 15, 120);
  expect(again.things).toEqual([]);
  expect(again.way).toBeLessThan(RUN_UP - 3);

  const house = wallAt(32.334, 9.69);
  const at200 = await drive(page, { ...house.midpoint, heading: house.start(1).heading }, 200, 30);
  log.house = at200;
  expect(at200.things).toEqual([]);
  expect(at200.way).toBeLessThan(RUN_UP);
  console.log("Breakables", JSON.stringify(log));
  expect(errors).toEqual([]);
});
