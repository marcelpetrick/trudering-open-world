// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066, REQ-067: a drift on the street and a jump over a wooden ramp in the built game.
import { expect, test, type Page } from "./helpers/test";
import { load, teleport, type Pose } from "./helpers/police";
import { MAX_CALLS } from "./helpers/budget";
import { JUMP, PARKED_AT } from "./helpers/roofJump";
import { ticks, ticksPassed } from "./helpers/simTime";
import { replaceWorldFiles } from "./helpers/worldRoute";

/** A straight street with 12 m of free ground to both sides. */
const STREET: Pose = { x: 101.8, z: -761.5, heading: 1.3118 };

const state = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    const { mode, car, jumps, audio, render } = view;
    return { mode, car: { ...car }, jumps, audio, calls: render.calls };
  });

/** The middle of the low end of each ramp and its heading in degrees, as in docs/tech.md (B9). */
const RAMPS = [
  [372, -700, 90],
  [-300, 676, 120],
  [596, -636, 240],
  [404, -828, 60],
  [-812, 452, 300],
  [724, -604, 240],
  [564, -796, 30],
  [-940, 484, 240],
  [-1068, 324, 0],
  [-1036, 580, 180],
];

/**
 * Starts on the move, presses and lets go of keys from the given simulation steps on, and returns
 * what the game shows after `steps` steps. A slow frame can run up to 30 steps at once, so the
 * tests check only what holds for any later press.
 */
async function manoeuvre(
  page: Page,
  from: Pose,
  kmh: number,
  keys: readonly { readonly at: number; readonly key: string; readonly down: boolean }[],
  steps: number,
) {
  await page.keyboard.down("KeyW");
  await teleport(page, from, kmh);
  const start = await ticks(page);
  for (const { at, key, down } of keys) {
    await ticksPassed(page, start, at);
    await (down ? page.keyboard.down(key) : page.keyboard.up(key));
  }
  await ticksPassed(page, start, steps);
  const result = await state(page);
  for (const key of ["KeyW", "KeyA", "KeyD", "Space"]) await page.keyboard.up(key);
  return result;
}

test("REQ-066 steering and the handbrake at speed leave tyre marks and squeal, and the marks stay", async ({
  page,
}) => {
  const errors = await load(page, "&mute=0&volume=0");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("car");
  expect((await state(page)).jumps.tyreMarks).toBe(0);
  const slide = [
    { at: 6, key: "KeyA", down: true },
    { at: 18, key: "Space", down: true },
  ];
  const sliding = await manoeuvre(page, STREET, 90, slide, 45);
  expect(sliding.jumps.tyreMarks).toBeGreaterThan(10);
  expect(sliding.jumps.squeal).toBeGreaterThan(0.3);
  expect(sliding.calls).toBeLessThanOrEqual(MAX_CALLS);
  // The squeal ends with the slide, and the marks are still there.
  // After a spin the car slides on backwards: its speed is then below zero, but it does not rest.
  await expect
    .poll(async () => Math.abs((await state(page)).car.speed), { timeout: 60_000 })
    .toBeLessThan(1);
  const rested = await state(page);
  expect(rested.jumps.squeal).toBe(0);
  expect(rested.jumps.tyreMarks).toBeGreaterThan(10);
  expect(errors).toEqual([]);
});

test("REQ-080 an error in the effects in the middle of a slide ends its squeal", async ({
  page,
  allowed,
}) => {
  allowed.push("effects");
  const errors = await load(page, "&mute=0&volume=0");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("car");
  for (const key of ["KeyW", "KeyA", "Space"]) await page.keyboard.down(key);
  await teleport(page, STREET, 90);
  // The page itself breaks the part, in a picture with the squeal in it.
  await page.waitForFunction(
    () => {
      if (!((window.__game?.jumps.squeal ?? 0) > 0.1)) return false;
      window.__guard?.breakNext?.("effects");
      return true;
    },
    null,
    { timeout: 60_000 },
  );
  for (const key of ["KeyW", "KeyA", "Space"]) await page.keyboard.up(key);
  await expect.poll(async () => (await state(page)).jumps.squeal, { timeout: 30_000 }).toBe(0);
  // The guard has logged the error once, and nothing else went wrong.
  expect(errors).toHaveLength(1);
});

test("REQ-066 muted, the same slide makes no squeal", async ({ page }) => {
  await load(page, "&mute=1");
  await page.keyboard.press("KeyF");
  const slide = [
    { at: 6, key: "KeyA", down: true },
    { at: 18, key: "Space", down: true },
  ];
  const sliding = await manoeuvre(page, STREET, 90, slide, 45);
  expect(sliding.jumps.tyreMarks).toBeGreaterThan(10);
  expect(sliding.jumps.squeal).toBe(0);
});

test("REQ-067 the car flies over a ramp, lands unhurt, the HUD names the longest jump, and a crowd cheers", async ({
  page,
}) => {
  const errors = await load(page);
  // The rule of the crowd loads after the first picture.
  await page.waitForFunction(
    () => performance.getEntriesByType("resource").some(({ name }) => name.includes("rampCheers")),
    null,
    { timeout: 60_000 },
  );
  await page.evaluate(() => {
    const lands = { count: 0 };
    window.addEventListener("car-event", ({ detail }) => {
      if (detail.type === "land" && detail.length > 8) lands.count += 1;
    });
    Object.assign(window, { lands });
  });
  await page.keyboard.press("KeyF");
  const { ramps } = (await state(page)).jumps;
  // The same places as in the unit tests of the shipped map, which check the room around them.
  expect(ramps.map(({ x, z, heading }) => [x, z, Math.round((heading * 180) / Math.PI)])).toEqual(
    RAMPS,
  );
  const [ramp] = ramps;
  if (!ramp) throw new Error("no ramp in the test hook");
  const { x, z, heading } = ramp;
  const notice = page.locator("#jump-notice");
  await expect(notice).toBeHidden();
  const before = {
    x: x - 20 * Math.sin(heading),
    z: z - 20 * Math.cos(heading),
    heading,
  };
  await page.keyboard.down("KeyW");
  await teleport(page, before, 50);
  // The notice shows only for 4 s, so the page itself looks for it in every frame.
  await page.waitForFunction(
    () =>
      window.__game?.jumps.longest !== undefined &&
      document.getElementById("jump-notice")?.textContent !== "",
    null,
    { timeout: 60_000 },
  );
  await page.keyboard.up("KeyW");
  await expect(notice).toHaveText(/^Longest jump: \d\d\.\d m in [01]\.\d s$/);
  const { car, jumps } = await state(page);
  expect(jumps.longest?.length).toBeGreaterThan(15);
  expect(jumps.longest?.length).toBeLessThan(35);
  expect(car.health).toBe(100);
  expect((await state(page)).audio.cheers).toBe(1);
  await expect(notice).toBeHidden({ timeout: 60_000 });
  // The same ramp again, with a shorter jump: a crowd again.
  await teleport(page, before, 50);
  await page.waitForFunction(
    () => (window as unknown as { lands: { count: number } }).lands.count === 2,
    null,
    { timeout: 60_000 },
  );
  expect((await state(page)).audio.cheers).toBe(2);
  expect(errors).toEqual([]);
});

test("REQ-067 the car jumps onto a parked car: both are hit from above once, and it slides off", async ({
  page,
}) => {
  const [x, z, degrees] = RAMPS[0] as [number, number, number];
  const heading = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  /** A place so far (m) along the way of the ramp and beside it. */
  const at = (along: number, across: number) =>
    [x + along * sin + across * cos, z + along * cos - across * sin] as const;
  // Beside the free way of the ramp, so the ramp stays where it is. The car drives over the ramp at
  // an angle and comes down there, whatever type of car this row has (REQ-077).
  const [parkedX, parkedZ] = at(PARKED_AT.along, PARKED_AT.across);
  let row = -1;
  await replaceWorldFiles(page, {
    "streetlife.json": async (route) => {
      const response = await route.fetch();
      const json = (await response.json()) as { parkedCars: [number, number, number][] };
      // The street data counts the heading from +x.
      row = json.parkedCars.push([parkedX, parkedZ, Math.PI / 2 - heading]) - 1;
      await route.fulfill({ response, json });
    },
  });
  const errors = await load(page);
  await page.keyboard.press("KeyF");
  const [ramp] = (await state(page)).jumps.ramps;
  expect([ramp?.x, ramp?.z]).toEqual([x, z]);
  await page.evaluate(() => {
    const events: unknown[] = [];
    window.addEventListener("car-event", ({ detail }) => events.push(detail));
    Object.assign(window, { carEvents: events });
  });
  const [startX, startZ] = at(JUMP.along, JUMP.across);
  await teleport(page, { x: startX, z: startZ, heading: heading + JUMP.turn }, JUMP.kmh);
  const seen = async () =>
    page.evaluate(
      () => (window as unknown as { carEvents: WindowEventMap["car-event"]["detail"][] }).carEvents,
    );
  await expect
    .poll(async () => (await seen()).map(({ type }) => type), { timeout: 60_000 })
    .toContain("land");
  const events = await seen();
  const roofs = events.flatMap((event) => (event.type === "roof" ? [event] : []));
  expect(roofs).toMatchObject([{ roof: { kind: "parked", id: row } }]);
  expect(roofs[0]?.speed).toBeGreaterThan(1.4);
  expect(roofs[0]?.speed).toBeLessThan(7);
  // The roof gives way a little and the car keeps its height: only the tank presses it (REQ-082).
  const parked = await page.evaluate(() => window.__game?.broken.parked ?? []);
  const under = parked.find(({ id }) => id === row);
  if (!under) throw new Error("the parked car took no hit");
  expect(under.height).toBeGreaterThan(1.3);
  // About a second later it runs into a house, which is a hit of its own.
  const hits = events.flatMap((event) => (event.type === "crash" ? [event.crash] : []));
  expect(hits.filter(({ kind }) => kind === "car")).toHaveLength(1);
  expect(hits[0]?.kind).toBe("car");
  expect(hits[0]?.cost).toBeGreaterThan(0);
  expect(hits[0]?.cost).toBeLessThan(5);
  expect(errors).toEqual([]);
});
