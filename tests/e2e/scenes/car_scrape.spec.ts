// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-038: a loose bumper scrapes sparks and a line over the asphalt, a dangling wheel pulls
// the car off its line, and a torn-off door flies clear of the car. R repairs all of it.
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openScene } from "../helpers/scene";

/** The car's spawn on the Turnerstraße carriageway (as in car_surface.spec.ts). */
const TURNER = { x: -83.16047013745579, z: -88.89093815658724, heading: -0.9087856784207163 };

async function start(page: Page, speedKmh: number) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openScene(page, "&quality=high");
  return page.evaluate(
    async ({ pose, speed }) => {
      const game = window.__game;
      if (!game?.runScene) throw new Error("Missing scene hook");
      await game.runScene({
        mode: "car",
        car: { ...pose, speedMps: speed / 3.6 },
        hz: 60,
        seed: 1,
        ticks: 1,
        inputs: [],
      });
      return game.car;
    },
    { pose: TURNER, speed: speedKmh },
  );
}

/** Saves a high-quality frame from a camera given in car space (x left, z forwards). */
async function photo(
  page: Page,
  info: TestInfo,
  file: string,
  eye: readonly [number, number, number],
  target: readonly [number, number, number],
) {
  const render = await page.evaluate(
    async ({ eye, target }) => {
      const game = window.__game;
      const capture = game?.capture;
      if (!game || !capture) throw new Error("Missing capture hook");
      const car = game.car;
      const c = Math.cos(car.heading);
      const s = Math.sin(car.heading);
      const { groundY } = capture.tick([]).car;
      const world = ([x, y, z]: readonly number[]) => ({
        x: car.x + (x ?? 0) * c + (z ?? 0) * s,
        y: groundY + (y ?? 0),
        z: car.z - (x ?? 0) * s + (z ?? 0) * c,
      });
      await capture.frame({ camera: { eye: world(eye), target: world(target) } });
      return { ...game.render, errors: game.graphics?.errors };
    },
    { eye, target },
  );
  expect(render.errors).toEqual([]);
  await page.screenshot({ path: info.outputPath("damage4-" + file + ".png") });
  return { calls: render.calls, triangles: render.triangles };
}

/** Sends a traffic crash at a point in car space (x left, z forwards) at a speed in km/h. */
async function crash(page: Page, side: number, along: number, speed: number, sideOn: boolean) {
  await page.evaluate(
    ({ side, along, speed, sideOn }) => {
      const game = window.__game;
      if (!game) throw new Error("Missing game hook");
      const { x, z, heading } = game.car;
      const c = Math.cos(heading);
      const s = Math.sin(heading);
      const normal = sideOn
        ? [-Math.sign(side) * c, Math.sign(side) * s]
        : [-Math.sign(along) * s, -Math.sign(along) * c];
      window.dispatchEvent(
        new CustomEvent("traffic-crash", {
          detail: {
            kind: "car",
            point: [x + side * c + along * s, z - side * s + along * c],
            normal,
            impactSpeed: speed / 3.6,
          },
        }),
      );
    },
    { side, along, speed, sideOn },
  );
}

/** Steps the scene; keys go down on the first tick and up after the last. */
async function drive(page: Page, ticks: number, keys: SceneKey["code"][] = []) {
  return page.evaluate(
    ({ ticks, keys }) => {
      const game = window.__game;
      const capture = game?.capture;
      if (!game || !capture) throw new Error("Missing capture hook");
      const down = keys.map((code) => ({ code, type: "down" as const }));
      const up = keys.map((code) => ({ code, type: "up" as const }));
      let peak = { sparks: 0, gain: 0 };
      for (let tick = 0; tick < ticks; tick++) {
        capture.tick(tick === 0 ? down : []);
        peak = {
          sparks: Math.max(peak.sparks, game.car.sparks),
          gain: Math.max(peak.gain, game.audio.lastScrapeGain),
        };
      }
      capture.tick(up);
      return { car: game.car, peak, gain: game.audio.lastScrapeGain };
    },
    { ticks, keys },
  );
}

test("a loose bumper throws sparks and scratches the asphalt, and stops at rest and after R", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page, 45);
  await crash(page, 0, 2.05, 44, false);
  const scraping = await drive(page, 40);
  expect(scraping.car).toMatchObject({ surface: "carriageway", panels: { frontBumper: "loose" } });
  expect(scraping.car.speed * 3.6).toBeGreaterThan(30);
  expect(scraping.car.sparks).toBeGreaterThan(40);
  expect(scraping.car.scrapeMarks).toBeGreaterThan(5);
  expect(scraping.gain).toBeGreaterThan(0.2);
  const sparks = await photo(page, info, "sparks", [3.1, 0.9, 3.9], [0.5, 0.15, -1.2]);

  // Braked to a standstill, the sparks die out and the scrape falls silent.
  const stopped = await drive(page, 90, ["Space"]);
  expect(stopped.car.speed).toBe(0);
  const still = await drive(page, 45);
  expect(still.car).toMatchObject({ speed: 0, sparks: 0, panels: { frontBumper: "loose" } });
  expect(still.gain).toBe(0);
  const marks = still.car.scrapeMarks;

  // Held R restores the bumper; driving on throws no sparks and adds no marks.
  const repaired = await drive(page, 90, ["KeyR"]);
  expect(repaired.car).toMatchObject({ health: 100, panels: { frontBumper: "intact" } });
  const after = await drive(page, 120, ["KeyW"]);
  expect(after.car.speed * 3.6).toBeGreaterThan(20);
  expect(after.peak).toEqual({ sparks: 0, gain: 0 });
  expect(after.car.scrapeMarks).toBe(marks);
  console.log("REQ-038 sparks", JSON.stringify({ scraping: scraping.car.sparks, marks, sparks }));
  await info.attach("sparks render budget", {
    body: JSON.stringify(sparks),
    contentType: "application/json",
  });
  expect(errors).toEqual([]);
});

/** Coasts at 35 km/h without steering, after a hit at the front left wheel or without one. */
async function coast(page: Page, hit: boolean, look?: () => Promise<void>) {
  const begin = await start(page, 35);
  if (hit) await crash(page, 0.9, 1.3, 60, true);
  await drive(page, 14);
  await look?.();
  const end = await drive(page, look ? 59 : 60);
  return { end: end.car, turn: end.car.heading - begin.heading };
}

test("a dangling wheel sways the car off a straight line; R makes it run true again", async ({
  page,
}, info) => {
  let wheel = { calls: 0, triangles: 0 };
  const straight = await coast(page, false);
  expect(straight.end.wheelStages).toEqual({
    rearRight: "straight",
    rearLeft: "straight",
    frontRight: "straight",
    frontLeft: "straight",
  });
  expect(Math.abs(straight.turn)).toBeLessThan(0.002);
  const dangling = await coast(page, true, async () => {
    wheel = await photo(page, info, "dangling-wheel", [2.4, 0.55, 3.6], [0.7, 0.3, 1.2]);
  });
  expect(dangling.end.wheelStages.frontLeft).toBe("dangling");
  expect(dangling.end.wheelBends.frontLeft).toBe(2);
  expect(dangling.end.speed).toBeGreaterThan(0);
  expect(dangling.turn).toBeGreaterThan(0.1);
  const repaired = await drive(page, 150, ["KeyR"]);
  expect(repaired.car.health).toBe(100);
  expect(repaired.car.wheelStages.frontLeft).toBe("straight");
  console.log("REQ-038 dangling", JSON.stringify({ turn: dangling.turn, wheel }));
});

test("a door torn off by a second hit flies, spins and lands at least 2 m from the car", async ({
  page,
}, info) => {
  await start(page, 0);
  await crash(page, 0.9, 0.24, 44, true);
  await drive(page, 60);
  await crash(page, 0.9, 0.24, 40, true);
  const flying = await drive(page, 17);
  const [door] = flying.car.debris;
  expect(door?.name).toBe("frontLeft");
  expect(flying.car.panels.frontLeft).toBe("torn-off");
  expect(door?.y ?? 0).toBeGreaterThan(1);
  const air = await photo(page, info, "door-air", [0.2, 1.5, 7.2], [1.6, 0.95, 0]);
  const landed = await drive(page, 180);
  const rest = landed.car.debris[0];
  expect(rest).toMatchObject({ name: "frontLeft", resting: true });
  const away = Math.hypot((rest?.x ?? 0) - landed.car.x, (rest?.z ?? 0) - landed.car.z);
  expect(away).toBeGreaterThanOrEqual(2);
  console.log("REQ-038 door", JSON.stringify({ away, air }));
});
