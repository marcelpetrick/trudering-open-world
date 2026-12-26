// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-082: cars that crumple, fold and get pressed. The parked cars stand in the open field east of
// the school, so nothing else is in the way. To keep the pictures, set SQUASH_PICTURES to a folder.
import { expect, test, type Page, type TestInfo } from "../helpers/test";
import { CAR_MIX, CAR_SHAPES } from "../../../src/cars/carShapes";
import { MOST_PARTS } from "../../../src/cars/looseParts";
import { FLAT_HEIGHT } from "../../../src/cars/press";
import { MAX_CALLS, MAX_TRIANGLES } from "../helpers/budget";
import { captureSceneFailure } from "../helpers/scene";
import { contactAt } from "../helpers/sceneWorld";
import { replaceWorldFiles } from "../helpers/worldRoute";

const X0 = 265;
const Z0 = -335;
/** One turn of the mix has every type; the first car of each type stands in the field. */
const TYPES = [...new Set(CAR_MIX)].sort((a, b) => a - b);
const rowOf = (type: number) => CAR_MIX.indexOf(type);
type Place = readonly [x: number, z: number];
const inField = Object.fromEntries(
  TYPES.map((type, i): [number, Place] => [type, [X0, Z0 + 5 * (i - 3.5)]]),
);

/** Opens the scene with parked cars that face east (+x); each type is at its place, if it has one. */
async function open(
  page: Page,
  places: Readonly<Record<number, Place>>,
  vehicle: "tank" | "hatchback",
) {
  const parkedCars = CAR_MIX.map((type, index) => {
    const place = rowOf(type) === index ? places[type] : undefined;
    return place ? [...place, 0] : [X0 - 700, Z0 + 6 * index, 0];
  });
  await replaceWorldFiles(page, {
    // No traffic and no people, but the parts of the cars fall on the road (src/cars/looseParts.ts).
    "roadgraph.json": (route) =>
      route.fulfill({
        json: { format: 1, unit: 1, nodes: { id: [], xz: [] }, lanes: [], walk: { xz: [], e: [] } },
      }),
    "streetlife.json": (route) => route.fulfill({ json: { parkedCars } }),
  });
  await page.goto("./?scene=1&npc=1&teleport&quality=high");
  await page.waitForFunction(() => typeof window.__game?.runScene === "function");
  await page.evaluate(
    async ({ x, z, vehicle }) => {
      const car = { x: x - 60, z, heading: Math.PI / 2, speedMps: 0 };
      await window.__game?.runScene?.({
        ...{ hz: 60, seed: 1, ticks: 1, inputs: [], mode: "car", car, vehicle },
        player: { x: x - 60, z: z + 8, heading: 0 },
      });
    },
    { x: X0, z: Z0, vehicle },
  );
}

interface Drive {
  readonly from: readonly [x: number, z: number, heading: number, speed: number];
  readonly ticks: number;
  /** Stops before this x. */
  readonly until?: number;
  readonly key?: "KeyW" | "Space";
}

/** Drives from a pose; the hull, the car and the height of the first parked car in each step. */
const drive = (page: Page, { from, ticks, until = Infinity, key = "KeyW" }: Drive, row = 0) =>
  page.evaluate(
    ({ from, ticks, until, key, row }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      const { __teleport: teleport } = window as unknown as {
        __teleport: (who: "car", ...pose: readonly number[]) => void;
      };
      teleport("car", ...from);
      const trace = [];
      game.capture.tick([{ code: key, type: "down" }]);
      for (let tick = 0; tick < ticks && game.car.x < until; tick++) {
        game.capture.tick([]);
        const { x, z, speed, health } = game.car;
        const height = game.broken.parked.find(({ id }) => id === row)?.height;
        const loose = game.npc?.looseParts ?? 0;
        trace.push({ x, z, speed, health, height, loose, hull: game.hull });
      }
      game.capture.tick([{ code: key, type: "up" }]);
      return trace;
    },
    { from, ticks, until, key, row },
  );

async function photo(page: Page, info: TestInfo, name: string, eye: Place, up: number, at: Place) {
  const ground = contactAt({ x: at[0], z: at[1] });
  const render = await page.evaluate(
    async (camera) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      await game.capture.frame({ camera });
      return { ...game.render, errors: game.graphics?.errors };
    },
    {
      eye: { x: eye[0], y: ground + up, z: eye[1] },
      target: { x: at[0], y: ground + 0.5, z: at[1] },
    },
  );
  expect(render.errors).toEqual([]);
  expect(render.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  const folder = process.env.SQUASH_PICTURES;
  const path = folder ? `${folder}/${name}.png` : info.outputPath(`${name}.png`);
  await info.attach(name, { body: await page.screenshot({ path }), contentType: "image/png" });
}

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

test("REQ-082 the tank climbs over a parked car and presses it flat, first the end it meets", async ({
  page,
}, info) => {
  const saloon = CAR_SHAPES[1];
  if (!saloon) throw new Error("no saloon");
  await open(page, { 1: [X0, Z0] }, "tank");
  const row = rowOf(1);
  await photo(page, info, "whole", [X0 - 5, Z0 + 4], 2, [X0, Z0]);
  const start = [X0 - 12, Z0 + 0.9, Math.PI / 2, 3] as const;
  const up = await drive(page, { from: start, ticks: 600, until: X0 - 3 }, row);
  await photo(page, info, "tank-on-boot", [X0 + 2, Z0 - 7], 2, [X0 - 1, Z0]);
  const last = up.at(-1);
  if (!last) throw new Error("no drive");
  // The boot is flat, the cabin is not yet.
  expect(last.height).toBeGreaterThan(0.9);
  const over = await drive(
    page,
    { from: [last.x, last.z, Math.PI / 2, last.speed], ticks: 900, until: X0 + 12 },
    row,
  );
  await photo(page, info, "flat", [X0 - 5, Z0 + 4], 2, [X0, Z0]);
  const end = over.at(-1);
  if (!end) throw new Error("no drive");
  expect(end.height).toBeLessThan(FLAT_HEIGHT);
  expect(end.x).toBeGreaterThanOrEqual(X0 + 12);
  expect(end.speed).toBeGreaterThan(3);
  expect(end.health).toBe(100);
  // On the car it is higher than the road under it, and it puts its nose up, then down.
  const climbed = [...up, ...over].map(({ x, z, hull }) => hull.y - contactAt({ x, z }));
  const road = climbed.at(-1) ?? 0;
  expect(Math.max(...climbed) - road).toBeGreaterThan(0.12);
  expect(Math.max(...climbed) - road).toBeLessThan(0.9);
  const pitches = [...up, ...over].map(({ hull }) => hull.pitch);
  expect(Math.max(...pitches)).toBeGreaterThan(0.03);
  expect(Math.min(...pitches)).toBeLessThan(-0.03);
});

test("REQ-082 the red car runs into the bonnet of each type and crumples it", async ({
  page,
}, info) => {
  test.setTimeout(400_000);
  await open(page, inField, "hatchback");
  for (const type of TYPES) {
    const [x, z] = inField[type] as Place;
    const { name, length } = CAR_SHAPES[type] as (typeof CAR_SHAPES)[number];
    const from = [x + length / 2 + 6, z - 0.2, -Math.PI / 2, 18] as const;
    const trace = await drive(page, { from, ticks: 90, key: "Space" }, rowOf(type));
    // It loses its bumper and its lamps, but it is as high as before.
    const [first, last] = [trace[0], trace.at(-1)];
    const before = first?.loose ?? 0;
    expect(last?.loose, name).toBeGreaterThanOrEqual(Math.min(MOST_PARTS, before + 13));
    expect(last?.height, name).toBeCloseTo(CAR_SHAPES[type]?.height ?? 0, 6);
    const [there] = await page.evaluate(
      (row) => window.__game?.broken.parked.filter(({ id }) => id === row) ?? [],
      rowOf(type),
    );
    if (!there) throw new Error("the car has not moved");
    const at = [there.x, there.z] as const;
    await photo(
      page,
      info,
      `${name.replaceAll(" ", "-")}-front`,
      [at[0] + 4.6, at[1] + 3.2],
      1.9,
      at,
    );
  }
});

test("REQ-082 a hit into the side tears off the door, one beside an axle the wheel, one from behind springs the boot", async ({
  page,
}, info) => {
  const saloon: Place = [X0, Z0 - 16];
  const estate: Place = [X0, Z0];
  const van: Place = [X0, Z0 + 16];
  await open(page, { 1: saloon, 2: estate, 3: van }, "hatchback");
  // The parked cars face +x, so +z is their right side. The second one turns round. Each drive ends in its car.
  const drives = [
    { name: "door", row: 1, from: [saloon[0] + 0.5, saloon[1] + 9, Math.PI, 18], camera: [2.5, 5] },
    {
      name: "wheel",
      row: 2,
      from: [estate[0] + 1.3, estate[1] + 7, Math.PI, 25],
      camera: [-5, 3.5],
    },
    { name: "boot", row: 3, from: [van[0] - 9, van[1], Math.PI / 2, 18], camera: [-4.6, 3.2] },
  ] as const;
  for (const { name, row, from, camera } of drives) {
    const trace = await drive(page, { from, ticks: 90, key: "Space" }, rowOf(row));
    expect(trace.at(-1)?.loose, name).toBeGreaterThan(trace[0]?.loose ?? 0);
    const there = await page.evaluate(
      (row) => window.__game?.broken.parked.find(({ id }) => id === row),
      rowOf(row),
    );
    if (!there) throw new Error("the car has not moved");
    const at = [there.x, there.z] as const;
    const eye: Place = [at[0] + camera[0], at[1] + camera[1]];
    await photo(page, info, `hit-${name}`, eye, 1.9, at);
  }
});

test("REQ-082 every type of car, whole and pressed flat", async ({ page }, info) => {
  test.setTimeout(400_000);
  await open(page, inField, "tank");
  for (const [state, up] of [
    ["whole", 1.9],
    ["flat", 1.9],
  ] as const) {
    for (const type of TYPES) {
      const [x, z] = inField[type] as Place;
      const name = CAR_SHAPES[type]?.name.replaceAll(" ", "-") ?? "";
      if (state === "flat") {
        const from = [x - 11, z + 0.9, Math.PI / 2, 5] as const;
        const trace = await drive(page, { from, ticks: 600, until: x + 14 }, rowOf(type));
        expect(trace.at(-1)?.height, name).toBeLessThan(FLAT_HEIGHT);
      }
      await photo(page, info, `${name}-${state}`, [x + 4.6, z + 3.2], up, [x, z]);
    }
  }
});
