// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-041: posts can be knocked over. Two hits bend and then break a street-name post, and
// each costs health; one hit of 70 km/h or more fells a traffic light at once. The scenes run
// on the manual scene clock (60 Hz ticks), so every run gives the same result.
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openScene } from "../helpers/scene";
import { signalAt } from "../helpers/sceneWorld";

/** The Reiherweg / Turnerstraße name post, 5.8 m from the car spawn. */
const NAME_POST = { x: -83.506, z: -94.705 };
/**
 * Northbound toward it, 3 m short of the bumper. The car runs 0.4 m east of the post, so its
 * left side clears the 16 m tree at (-84.5, -94.9).
 */
const APPROACH = { x: NAME_POST.x + 0.4, z: NAME_POST.z + 0.03 + 2.05 + 3, heading: Math.PI };
/** A car signal on the Wasserburger Landstraße and its approach. */
const LIGHT = { x: 118.84, z: -269.24, heading: 2.2857 };
/** Its index in streetlife.json, found by position: the order changes when the world grows. */
const LIGHT_REF = signalAt(LIGHT.x, LIGHT.z);
const BENT_TILT = (20 * Math.PI) / 180;

/** Draws one frame from a world camera and saves it as test output. */
async function photo(
  page: Page,
  info: TestInfo,
  file: string,
  eye: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
) {
  const stats = await page.evaluate(
    async ({ eye, target }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook");
      await game.capture.frame({ camera: { eye, target } });
      return { render: game.render, errors: game.graphics?.errors };
    },
    { eye, target },
  );
  expect(stats.errors).toEqual([]);
  await page.screenshot({ path: info.outputPath(file) });
  return stats.render;
}

test("two hits knock over the street-name post near the start and cost health each time", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openScene(page, "&quality=high");
  const first = await page.evaluate(async (approach) => {
    const game = window.__game;
    if (!game?.runScene) throw new Error("Missing scene hook");
    const trace = await game.runScene({
      mode: "car",
      car: { ...approach, speedMps: 30 / 3.6 },
      hz: 60,
      seed: 1,
      ticks: 90,
      inputs: [],
    });
    return {
      speeds: trace.map(({ car }) => car.speed),
      car: game.car,
      posts: game.posts,
    };
  }, APPROACH);
  // The first hit bends the post away from the car; the car keeps part of its speed.
  const drop = first.speeds.findIndex((speed, i) => (first.speeds[i + 1] ?? speed) < speed * 0.9);
  const firstImpact = (first.speeds[drop] ?? NaN) * 3.6;
  expect(firstImpact).toBeGreaterThan(28);
  expect(firstImpact).toBeLessThanOrEqual(30);
  expect((first.speeds[drop + 1] ?? NaN) / (first.speeds[drop] ?? NaN)).toBeGreaterThan(0.5);
  expect(first.car.health).toBe(94);
  expect(Math.min(...first.speeds)).toBeGreaterThanOrEqual(0);
  expect(first.posts).toMatchObject({ total: 4396, bent: 1, broken: 0 });
  expect(first.posts.knocked).toHaveLength(1);
  const bent = first.posts.knocked[0];
  expect(bent).toMatchObject({ kind: "streetName", stage: "bent", obstacle: true, landed: false });
  expect(bent?.x).toBe(NAME_POST.x);
  expect(bent?.tilt).toBeCloseTo(BENT_TILT, 2);
  const ground = await page.evaluate(() => window.__game?.capture?.tick([]).car.groundY ?? NaN);
  const bentView = await photo(
    page,
    info,
    "posts-bent-sign.png",
    { x: NAME_POST.x + 4.2, y: ground + 1.9, z: NAME_POST.z - 2.6 },
    { x: NAME_POST.x, y: ground + 1.4, z: NAME_POST.z + 0.4 },
  );

  // Back up, brake and drive at it again: the second hit breaks it.
  const second = await page.evaluate(() => {
    const game = window.__game;
    const capture = game?.capture;
    if (!game || !capture) throw new Error("Missing capture hook");
    capture.tick([{ code: "KeyS", type: "down" }]);
    for (let i = 0; i < 240 && game.car.z < -88.4; i++) capture.tick([]);
    const reversed = game.car.health;
    capture.tick([
      { code: "KeyS", type: "up" },
      { code: "KeyW", type: "down" },
    ]);
    // Health and speed in the tick before the post breaks.
    let last = { health: game.car.health, speed: game.car.speed };
    for (let i = 0; i < 400 && game.posts.broken === 0; i++) {
      last = { health: game.car.health, speed: game.car.speed };
      capture.tick([]);
    }
    const struck = { health: game.car.health, speed: game.car.speed };
    capture.tick([{ code: "KeyW", type: "up" }]);
    for (let i = 0; i < 150; i++) capture.tick([]);
    return { reversed, last, struck, car: game.car, posts: game.posts };
  });
  const impact = second.last.speed * 3.6;
  // Backing up touched nothing; the second hit alone costs the A-32 points of its speed.
  expect(second.reversed).toBe(94);
  expect(second.last.health).toBe(94);
  expect(impact).toBeGreaterThan(19);
  expect(impact).toBeLessThan(21);
  expect(second.struck.health).toBe(90);
  expect(second.struck.speed).toBeGreaterThan(0);
  expect(second.posts).toMatchObject({ bent: 0, broken: 1 });
  expect(second.posts.knocked[0]).toMatchObject({
    kind: "streetName",
    stage: "broken",
    landed: true,
    obstacle: false,
    tilt: Math.PI / 2,
  });
  // A broken post no longer stops the car: it rolls on past the post.
  expect(second.car.z).toBeLessThan(NAME_POST.z - 3);
  expect(second.car.health).toBe(90);
  await info.attach("name post budget", {
    body: JSON.stringify({ bentView, firstImpact, impact, health: [94, 90] }),
    contentType: "application/json",
  });
  console.log(
    "Name post",
    JSON.stringify({ bentView, firstKmh: firstImpact, secondKmh: impact, health: [94, 90] }),
  );
  expect(errors).toEqual([]);
});

test("one hit at 75 km/h fells a traffic light at once; it falls, lies dark and the car drives on", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openScene(page, "&quality=high");
  const start = {
    x: LIGHT.x + 7 * Math.cos(LIGHT.heading),
    z: LIGHT.z + 7 * Math.sin(LIGHT.heading),
  };
  const heading = Math.atan2(LIGHT.x - start.x, LIGHT.z - start.z);
  const outcome = await page.evaluate(
    async ({ start, heading, ref }) => {
      const game = window.__game;
      const capture = game?.capture;
      if (!game?.runScene || !capture) throw new Error("Missing scene hook");
      await game.runScene({
        mode: "car",
        car: { ...start, heading, speedMps: 75 / 3.6 },
        hz: 60,
        seed: 1,
        ticks: 20,
        inputs: [],
      });
      const struck = { car: game.car, posts: game.posts };
      // Brake to a stop beside it while it falls and bounces.
      capture.tick([{ code: "KeyS", type: "down" }]);
      for (let i = 0; i < 240 && game.car.speed > 0; i++) capture.tick([]);
      capture.tick([{ code: "KeyS", type: "up" }]);
      for (let i = 0; i < 120; i++) capture.tick([]);
      const light = game.posts.knocked.find((post) => post.kind === "signal" && post.ref === ref);
      return { struck, light, car: game.car, posts: game.posts };
    },
    { start, heading, ref: LIGHT_REF },
  );
  // The hit is at about 73 km/h: round(100 × (73 / 180)^1.5) = 26 points (A-32).
  expect(outcome.struck.car.health).toBe(74);
  expect(outcome.struck.car.speed * 3.6).toBeGreaterThan(40);
  expect(outcome.struck.posts).toMatchObject({ bent: 0, broken: 1 });
  expect(outcome.light).toMatchObject({ stage: "broken", landed: true, obstacle: false });
  expect(outcome.light?.tilt).toBe(Math.PI / 2);
  expect(outcome.car.speed).toBe(0);
  const ground = await page.evaluate(() => window.__game?.capture?.tick([]).car.groundY ?? NaN);
  // From the right of the run, a little behind: the fallen pole, its dark head and the car.
  const right = [Math.cos(heading), -Math.sin(heading)] as const;
  const mid = { x: (LIGHT.x + outcome.car.x) / 2, z: (LIGHT.z + outcome.car.z) / 2 };
  const fallenView = await photo(
    page,
    info,
    "posts-fallen-light.png",
    {
      x: mid.x + right[0] * 8 - Math.sin(heading) * 2.5,
      y: ground + 4.2,
      z: mid.z + right[1] * 8 - Math.cos(heading) * 2.5,
    },
    { x: mid.x, y: ground + 0.3, z: mid.z },
  );
  await info.attach("fallen light budget", {
    body: JSON.stringify({ fallenView }),
    contentType: "application/json",
  });
  console.log("Fallen light", JSON.stringify({ fallenView }));
  expect(errors).toEqual([]);
});
