// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-047: the pogo stick. J gets on, Space charges a big jump, the cats bound after it,
// F gets into the car, J gets off, and P still starts the picnic.
import { expect, test, type Page } from "@playwright/test";
import { captureSceneFailure, openScene } from "../helpers/scene";
import { contactAt, distance, insideFootprint, wallAt } from "../helpers/sceneWorld";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** An open lawn and path: 40 m ahead clear of walls and trunks by 4 m, 0.23 m of rise. */
const OPEN = { x: -72, z: -98, heading: Math.PI / 4 };

interface Sample {
  tick: number;
  mode: string;
  player: { x: number; z: number };
  pogo: NonNullable<Window["__game"]>["pogo"];
  cats: NonNullable<Window["__game"]>["picnic"]["cats"];
  boings: number;
  picnic: string;
}

async function ready(page: Page, player: SceneGroundStart, query = "") {
  await openScene(page, `&quality=high&volume=0${query}`);
  await page.evaluate(async (start) => {
    await window.__game?.runScene?.({
      mode: "walk",
      player: start,
      seed: 1,
      hz: 60,
      ticks: 1,
      inputs: [],
    });
  }, player);
}

/** Presses the keys of each tick (by tick index) and samples the game after every tick. */
async function play(page: Page, ticks: number, keys: Record<number, readonly SceneKey[]>) {
  return page.evaluate(
    ({ ticks, keys }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing scene capture hook.");
      const samples: Sample[] = [];
      for (let tick = 0; tick < ticks; tick++) {
        game.capture.tick(keys[tick] ?? []);
        samples.push({
          tick,
          mode: game.mode,
          player: game.player,
          pogo: game.pogo,
          cats: game.picnic.cats,
          boings: game.audio.boings,
          picnic: game.picnic.state,
        });
      }
      return samples;
    },
    { ticks, keys },
  );
}

const tap = (code: SceneKey["code"]): SceneKey[] => [
  { type: "down", code },
  { type: "up", code },
];

test("REQ-047 J mounts, a charged jump covers at least 5 m and the cats bound after it", async ({
  page,
}) => {
  await ready(page, OPEN);
  const run: SceneKey[] = [
    ...tap("KeyJ"),
    { type: "down", code: "KeyW" },
    { type: "down", code: "ShiftLeft" },
    { type: "down", code: "Space" },
  ];
  const samples = await play(page, 220, { 0: run });
  expect(samples.every(({ mode, pogo }) => mode === "walk" && pogo !== undefined)).toBe(true);
  await expect(page.locator("#mode")).toHaveText("Pogo");
  await expect(page.locator("#controls")).toContainText("J get off");
  // Each takeoff is a boing (counted also while the sound is muted).
  const last = samples.at(-1);
  expect(last?.boings).toBe(last?.pogo?.bounces);
  expect(last?.pogo?.bounces).toBeGreaterThanOrEqual(3);

  // The first full charge: from its takeoff to its landing.
  const takeoff = samples.findIndex(
    ({ pogo }, index) =>
      index > 0 && pogo?.lastJump === 2.5 && (samples[index - 1]?.pogo?.lastJump ?? 0) < 2.5,
  );
  expect(takeoff).toBeGreaterThan(0);
  const landing = samples.findIndex(
    ({ pogo }, index) => index > takeoff && pogo?.airborne === false,
  );
  expect(landing).toBeGreaterThan(takeoff);
  const from = samples[takeoff - 1];
  const to = samples[landing];
  if (!from || !to) throw new Error("Missing jump samples.");
  const length = distance(from.player, to.player);
  const flight = samples.slice(takeoff, landing);
  const peak = Math.max(...flight.map(({ pogo }) => pogo?.height ?? 0));
  console.log(`Pogo jump: ${length.toFixed(2)} m long, ${peak.toFixed(2)} m high`);
  expect(length).toBeGreaterThanOrEqual(5);
  expect(peak).toBeGreaterThan(2.3);
  expect(peak).toBeLessThan(2.8);
  // Landings stand on the ground, and the stick never enters a building.
  expect(to.pogo?.height).toBeCloseTo(0, 6);
  expect(samples.filter(({ player }) => insideFootprint(player))).toEqual([]);

  // Both cats stay within 6 m (REQ-008) and leave the ground in their leaps.
  for (const { player, cats } of samples) {
    expect(cats).toHaveLength(2);
    for (const cat of cats) {
      expect(cat).toBeDefined();
      expect(distance(player, cat ?? { x: Infinity, z: Infinity })).toBeLessThanOrEqual(6);
    }
  }
  const leaps = samples.flatMap(({ cats }) =>
    cats.map((cat) => (cat ? cat.y - contactAt(cat) : 0)),
  );
  expect(Math.max(...leaps)).toBeGreaterThan(0.15);

  // A frame at the top of the next big jump, the cats bounding behind.
  const apex = await page.evaluate(() => {
    const game = window.__game;
    if (!game?.capture) throw new Error("Missing scene capture hook.");
    for (let tick = 0; tick < 200; tick++) {
      game.capture.tick([]);
      const pogo = game.pogo;
      if (pogo?.lastJump === 2.5 && pogo.airborne && pogo.height > 1.6) break;
    }
    return { player: game.player, pogo: game.pogo, cats: game.picnic.cats };
  });
  expect(apex.pogo?.height).toBeGreaterThan(1.6);
  const ground = contactAt(apex.player);
  const sin = Math.sin(OPEN.heading);
  const cos = Math.cos(OPEN.heading);
  // From the left of the path: the stick on the right, the cats bounding in from the left.
  const camera: SceneCamera = {
    eye: {
      x: apex.player.x - 7.2 * cos - 1.6 * sin,
      y: ground + 1.3,
      z: apex.player.z + 7.2 * sin - 1.6 * cos,
    },
    target: { x: apex.player.x - 1.6 * sin, y: ground + 2.1, z: apex.player.z - 1.6 * cos },
  };
  const budget = await page.evaluate(async (view) => {
    const game = window.__game;
    await game?.capture?.frame({ camera: view });
    return { render: game?.render, errors: game?.graphics?.errors };
  }, camera);
  expect(budget.errors).toEqual([]);
  expect(budget.render?.calls).toBeGreaterThan(0);
  expect(budget.render?.calls).toBeLessThanOrEqual(225);
  console.log(`Pogo jump (high): ${JSON.stringify(budget.render)}`);
  const folder = process.env.POGO_SCREENSHOTS;
  if (!folder) return;
  await page.screenshot({ path: `${folder}/pogo-jump.png` });
  // A close look at the rider on the pegs, for checking the pose by eye.
  const rider = apex.pogo?.height ?? 0;
  await page.evaluate(async (view) => window.__game?.capture?.frame({ camera: view }), {
    eye: {
      x: apex.player.x + 2.6 * cos + 1.2 * sin,
      y: ground + rider + 0.9,
      z: apex.player.z - 2.6 * sin + 1.2 * cos,
    },
    target: { x: apex.player.x, y: ground + rider + 1.45, z: apex.player.z },
  });
  await page.screenshot({ path: `${folder}/pogo-rider.png` });
});

test("REQ-047 a wall stops the stick, also in a big jump", async ({ page }) => {
  // Facing a wall 6 m ahead: the first wall of movement.spec.ts, found by its midpoint.
  const target = wallAt(-740.574, 328.04);
  await ready(page, target.start(6));
  const samples = await play(page, 240, {
    0: [...tap("KeyJ"), { type: "down", code: "KeyW" }, { type: "down", code: "Space" }],
  });
  const gaps = samples.map(({ player }) => target.normalDistance(player));
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.299);
  expect(samples.at(-1)?.pogo?.bounces).toBeGreaterThanOrEqual(2);
  expect(gaps.at(-1)).toBeLessThan(0.35);
});

test("REQ-047 F gets off into the car, J gets off, and P still starts the picnic", async ({
  page,
}) => {
  // The manifest spawn stands within 3 m of the parked car.
  await openScene(page, "&volume=0");
  await page.evaluate(async () => {
    await window.__game?.runScene?.({ mode: "walk", seed: 1, hz: 60, ticks: 1, inputs: [] });
  });
  await expect(page.locator("#controls")).toContainText("J pogo · P picnic");
  let samples = await play(page, 40, { 0: tap("KeyJ"), 30: tap("KeyF") });
  expect(samples[0]?.pogo).toBeDefined();
  expect(samples[29]?.pogo?.bounces).toBeGreaterThanOrEqual(1);
  expect(samples[30]).toMatchObject({ mode: "car", pogo: undefined });
  // Out of the car on foot, J gets on and J again gets off.
  samples = await play(page, 60, { 0: tap("KeyF"), 1: tap("KeyJ"), 40: tap("KeyJ") });
  expect(samples[0]).toMatchObject({ mode: "walk", pogo: undefined });
  expect(samples[1]?.pogo).toBeDefined();
  expect(samples.slice(1, 40).every(({ pogo }) => pogo !== undefined)).toBe(true);
  expect(samples[40]?.pogo).toBeUndefined();
  await expect(page.locator("#mode")).toHaveText("Walk");
  // P on foot starts the picnic; J does nothing while it is out.
  samples = await play(page, 10, { 0: tap("KeyP"), 5: tap("KeyJ") });
  expect(samples.every(({ picnic }) => picnic === "settingUp")).toBe(true);
  expect(samples.every(({ pogo }) => pogo === undefined)).toBe(true);
  // P on the stick gets off and lays out the picnic.
  samples = await play(page, 40, { 0: tap("KeyP"), 30: tap("KeyJ"), 35: tap("KeyP") });
  expect(samples[29]?.picnic).toBe("idle");
  expect(samples[30]?.pogo).toBeDefined();
  expect(samples[35]).toMatchObject({ pogo: undefined, picnic: "settingUp" });
});
