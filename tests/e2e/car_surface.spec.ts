// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-027: on the asphalt carriageway the car reaches 50 km/h in half the time it needs on
// grass, a sidewalk or other ground (assumption A-24: half the drive force off the road).
import { expect, test, type Page } from "@playwright/test";
import { stepCar, surfaceTraction } from "../../src/car/physics";

const KMH_50 = 50 / 3.6;
/** The car's spawn on Turnerstraße. The test checks that the run to 50 km/h stays on the carriageway. */
const ROAD = { x: -83.16047013745579, z: -88.89093815658724, heading: -0.9087856784207163 };
/** A 112 m open approach off the road to a wall (the wall-stop start of car.spec.ts). */
const GRASS = { x: -38.062760783666604, z: -77.42172964357057, heading: 0.6796721337932522 };

interface Sample {
  ticks: number;
  speed: number;
  x: number;
  z: number;
  surface: string | undefined;
}
type RecordWindow = Window & { accelRun?: { start: number | undefined; samples: Sample[] } };

/** Ticks and metres of full throttle from rest in the unit-tested simulation until 50 km/h. */
function simulated(traction: number) {
  let state = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  let ticks = 0;
  while (state.speed < KMH_50) {
    state = stepCar(
      state,
      { throttle: 1, steer: 0, brake: false, handbrake: false },
      undefined,
      traction,
    );
    ticks++;
  }
  return { ticks, distance: state.z };
}

/**
 * Metres a car from rest drives in the simulation until it reaches `speed` (m/s), interpolated
 * between the two steps around it.
 */
function simulatedDistanceAt(traction: number, speed: number) {
  let state = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  let previous = state;
  while (state.speed < speed) {
    previous = state;
    state = stepCar(
      state,
      { throttle: 1, steer: 0, brake: false, handbrake: false },
      undefined,
      traction,
    );
  }
  const share = (speed - previous.speed) / (state.speed - previous.speed);
  return previous.z + share * (state.z - previous.z);
}

/**
 * Holds W from rest until 50 km/h and returns the simulated ticks it took and the distance.
 * The game runs in fixed 60 Hz steps, so ticks are the time, also on a slow machine. The start
 * is the step count when the key goes down; the end is interpolated between two drawn frames.
 */
async function timeTo50(page: Page) {
  await page.evaluate(() => {
    const run: NonNullable<RecordWindow["accelRun"]> = { start: undefined, samples: [] };
    (window as RecordWindow).accelRun = run;
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.code === "KeyW" && run.start === undefined) run.start = window.__game?.ticks;
      },
      { capture: true },
    );
    const sample = () => {
      const game = window.__game;
      if (!game) return;
      const { speed, x, z, surface } = game.car;
      run.samples.push({ ticks: game.ticks, speed, x, z, surface });
      if (speed < 50 / 3.6) requestAnimationFrame(sample);
    };
    sample();
  });
  await page.keyboard.down("KeyW");
  try {
    await expect
      .poll(() => page.evaluate(() => (window as RecordWindow).accelRun?.samples.at(-1)?.speed), {
        timeout: 90_000,
        intervals: [50],
      })
      .toBeGreaterThanOrEqual(KMH_50);
  } finally {
    await page.keyboard.up("KeyW");
  }
  const run = await page.evaluate(() => (window as RecordWindow).accelRun);
  if (run?.start === undefined) throw new Error("The W key press was not recorded.");
  const samples = run.samples.filter(({ ticks }) => ticks >= (run.start ?? 0));
  const after = samples.findIndex(({ speed }) => speed >= KMH_50);
  const end = samples[after];
  const before = samples[after - 1];
  // The car stands still until W goes down, so the last frame before that is the start point;
  // the first frame after it may come late and already be moving.
  const first = run.samples.filter(({ ticks }) => ticks < (run.start ?? 0)).at(-1) ?? samples[0];
  if (!end || !before || !first) throw new Error("Too few frames were recorded.");
  const ticks =
    before.ticks +
    ((KMH_50 - before.speed) / (end.speed - before.speed)) * (end.ticks - before.ticks);
  return {
    ticks: ticks - run.start,
    distance: Math.hypot(end.x - first.x, end.z - first.z),
    /** The speed at the frame the distance is read at: a loaded machine draws it late. */
    endSpeed: end.speed,
    surfaces: [...new Set(samples.map(({ surface }) => surface))],
  };
}

test("REQ-027 the car reaches 50 km/h on the street in half the time it needs on grass", async ({
  page,
}) => {
  // Waits for speeds in simulated time; on a loaded machine the frames come slowly.
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./?teleport");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const teleport = (pose: typeof ROAD) =>
    page.evaluate(
      ({ x, z, heading }) =>
        (
          window as unknown as {
            __teleport: (who: "car", x: number, z: number, heading: number) => void;
          }
        ).__teleport("car", x, z, heading),
      pose,
    );
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");

  await teleport(ROAD);
  await expect.poll(() => page.evaluate(() => window.__game?.car.surface)).toBe("carriageway");
  const road = await timeTo50(page);

  await teleport(GRASS);
  await expect.poll(() => page.evaluate(() => window.__game?.car.surface)).toBe("other");
  expect(await page.evaluate(() => window.__game?.car.speed)).toBe(0);
  const grass = await timeTo50(page);

  // The whole run stays on one kind of ground.
  expect(road.surfaces).toEqual(["carriageway"]);
  expect(grass.surfaces).toEqual(["other"]);
  // Each run follows the unit-tested simulation (210 and 436 ticks, 22.6 m and 47.0 m).
  const onRoad = simulated(surfaceTraction("carriageway"));
  const offRoad = simulated(surfaceTraction("other"));
  expect(Math.abs(road.ticks / onRoad.ticks - 1)).toBeLessThan(0.08);
  expect(Math.abs(grass.ticks / offRoad.ticks - 1)).toBeLessThan(0.08);
  // A loaded machine draws few frames, so the distance is read a little past 50 km/h: compare it
  // with the simulated distance at the speed actually read, which is on the same curve.
  const roadTraction = surfaceTraction("carriageway");
  const grassTraction = surfaceTraction("other");
  expect(Math.abs(road.distance - simulatedDistanceAt(roadTraction, road.endSpeed))).toBeLessThan(
    3,
  );
  expect(
    Math.abs(grass.distance - simulatedDistanceAt(grassTraction, grass.endSpeed)),
  ).toBeLessThan(3);
  // About twice the time off the road (2.08 in the simulation, see physics.test.ts).
  const ratio = grass.ticks / road.ticks;
  console.log(
    `0-50 km/h: road ${road.ticks.toFixed(1)} ticks, grass ${grass.ticks.toFixed(1)} ticks, ratio ${ratio.toFixed(3)}`,
  );
  // REQ-027: twice the time ±5 %.
  expect(ratio).toBeGreaterThanOrEqual(1.9);
  expect(ratio).toBeLessThanOrEqual(2.1);
  expect(errors).toEqual([]);
});
