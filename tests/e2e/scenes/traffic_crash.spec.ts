// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039: traffic cars fly away when rammed. One red-light lane in the open field east of the
// school, so nothing stops a thrown car within its reach. The traffic car waits at the red
// light; the player's car then rolls into it at a set speed (the test clock runs per tick).
// REQ-041: a knocked-over signal switches its junction off, also when a thrown car hits it.
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { contactAt } from "../helpers/sceneWorld";

const X0 = 265;
const Z0 = -335;

/** The signal of the lane: 2 m beside the node, south of the lane. */
const SIGNAL = { x: X0, z: Z0 - 2 };

/** One red-light lane through the open field east of the school (nothing to hit within reach). */
async function mockLane(page: Page, signal = SIGNAL) {
  await page.route("**/world/turnerschule/roadgraph.json", (route) =>
    route.fulfill({
      json: {
        format: 1,
        unit: 1,
        nodes: { id: [7], xz: [X0, Z0] },
        lanes: [
          { p: [X0 - 45, Z0, X0, Z0], v: 30, next: [1], to: 0 },
          { p: [X0, Z0, X0 + 25, Z0], v: 30, next: [], j: 0 },
        ],
        walk: { xz: [], e: [] },
      },
    }),
  );
  await page.route("**/world/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { files: Record<string, string> };
    manifest.files.streetlife = "streetlife.json";
    await route.fulfill({ response, json: manifest });
  });
  await page.route("**/world/turnerschule/streetlife.json", (route) =>
    route.fulfill({
      json: {
        signalNodes: [7],
        signalApproaches: [[7, 0, 1]],
        signals: [{ ...signal, heading: Math.PI, kind: "car", group: 1 }],
      },
    }),
  );
}

type Teleport = (who: "car", x: number, z: number, heading: number, speed: number) => void;

/**
 * Opens the scene with traffic and plays `ticks` ticks. The camera flies far from the lane and
 * looks away from it, and the player's car stands 90 m away, so traffic spawns on the lane.
 */
async function start(page: Page, ticks: number, signal = SIGNAL) {
  await mockLane(page, signal);
  await page.goto("./?scene=1&npc=1&teleport&quality=high");
  await page.waitForFunction(() => typeof window.__game?.runScene === "function");
  return page.evaluate(
    async ({ X0, Z0, ticks }) => {
      const game = window.__game;
      if (!game?.runScene || !game.capture) throw new Error("Missing scene hook.");
      const camera = { eye: { x: X0, y: 40, z: Z0 - 90 }, target: { x: X0, y: 40, z: Z0 - 200 } };
      await game.runScene({
        hz: 60,
        seed: 1,
        inputs: [],
        mode: "fly",
        returnTo: "car",
        car: { x: X0, z: Z0 - 90, heading: 0, speedMps: 0 },
        camera,
        ticks: 300,
      });
      for (let tick = 300; tick < ticks; tick++) game.capture.tick([]);
      return game.npc?.states.cars ?? [];
    },
    { X0, Z0, ticks },
  );
}

/** Puts the player's car at a pose rolling at `kmh`, back in car mode (V), and plays `ticks`. */
async function ram(page: Page, pose: { x: number; z: number; heading: number }, kmh: number) {
  return page.evaluate(
    ({ pose, kmh }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      const teleport = (window as unknown as { __teleport: Teleport }).__teleport;
      teleport("car", pose.x, pose.z, pose.heading, kmh / 3.6);
      game.capture.tick([{ code: "KeyV", type: "down" }]);
      game.capture.tick([{ code: "KeyV", type: "up" }]);
      return document.querySelector("#mode")?.textContent ?? "";
    },
    { pose, kmh },
  );
}

/** Plays ticks until `until` holds for the thrown cars, at most `limit`; keeps the highest lift. */
async function play(page: Page, limit: number, until: "airborne" | "resting" | "never") {
  return page.evaluate(
    ({ limit, until }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      let highest = 0;
      let ticks = 0;
      const wrecks = () => game.npc?.states.wrecks ?? [];
      const done = () =>
        (until === "airborne" && wrecks().some(({ lift }) => lift > 0.5)) ||
        (until === "resting" && wrecks().length > 0 && wrecks().every(({ resting }) => resting));
      while (ticks < limit && !done()) {
        game.capture.tick([]);
        ticks++;
        for (const { lift } of wrecks()) highest = Math.max(highest, lift);
      }
      return { ticks, highest, wrecks: wrecks(), cars: game.npc?.states.cars ?? [], car: game.car };
    },
    { limit, until },
  );
}

/** Draws the scene from `eye` towards `target`, saves the picture and logs the draw calls. */
async function photo(
  page: Page,
  info: TestInfo,
  name: string,
  eye: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
) {
  const render = await page.evaluate(
    async (camera) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      await game.capture.frame({ camera });
      return { render: game.render, npc: game.npc, errors: game.graphics?.errors };
    },
    { eye, target },
  );
  expect(render.errors).toEqual([]);
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  const filename = `damage5-${name}.png`;
  const folder = process.env.TRAFFIC_CRASH_SCREENSHOTS;
  const png = await page.screenshot({
    path: folder ? `${folder}/${filename}` : info.outputPath(filename),
  });
  await info.attach(filename, { body: png, contentType: "image/png" });
  await info.attach(`${name} draw calls`, {
    body: JSON.stringify({ render: render.render, wrecks: render.npc?.wrecks }),
    contentType: "application/json",
  });
  console.log(
    `REQ-039 ${name}: ${render.render.calls} draw calls, ${render.render.triangles} triangles`,
  );
  return render.render;
}

/** The player's car just beside the waiting car, facing its side (from -z). */
function beside(car: { x: number; z: number }) {
  return { x: car.x, z: car.z - 0.9 - 2.25 - 0.6, heading: 0 };
}

test("REQ-039 a side hit at 100 km/h throws the car, it lands and rests; R repairs the player's car", async ({
  page,
}, info) => {
  const [waiting] = await start(page, 600);
  if (!waiting) throw new Error("No traffic car on the lane.");
  expect(waiting.state).toBe("wait");
  expect(await ram(page, beside(waiting), 100)).toContain("Car");
  const air = await play(page, 60, "airborne");
  const [flying] = air.wrecks;
  if (!flying) throw new Error("The car was not thrown.");
  expect(air.cars.map(({ id }) => id)).not.toContain(waiting.id);
  expect(flying.lift).toBeGreaterThan(0.5);
  const ground = contactAt(flying);
  await photo(
    page,
    info,
    "air",
    // From beyond the stop line, so that the queue on the lane stays out of the picture.
    { x: flying.x + 14, y: ground + 3, z: flying.z - 6 },
    { x: flying.x, y: flying.y, z: flying.z },
  );
  const rest = await play(page, 900, "resting");
  const [still] = rest.wrecks;
  if (!still) throw new Error("The wreck is gone.");
  expect(still.resting).toBe(true);
  expect(still.thrown).toBeGreaterThanOrEqual(10);
  expect(Math.max(air.highest, rest.highest)).toBeGreaterThan(0.5);
  expect(still.lift).toBeLessThan(0.1);
  const floor = contactAt(still);
  await photo(
    page,
    info,
    "rolled",
    { x: still.x - 9, y: floor + 3.2, z: still.z - 6 },
    { x: still.x, y: floor + 0.6, z: still.z },
  );
  // The player's car took damage; holding R repairs it to 100 % (REQ-030).
  expect(rest.car.health).toBeLessThan(100);
  const repaired = await page.evaluate(() => {
    const game = window.__game;
    if (!game?.capture) throw new Error("Missing capture hook.");
    game.capture.tick([{ code: "KeyR", type: "down" }]);
    for (let tick = 0; tick < 900 && game.car.health < 100; tick++) game.capture.tick([]);
    game.capture.tick([{ code: "KeyR", type: "up" }]);
    return game.car;
  });
  expect(repaired.health).toBe(100);
});

test("REQ-039 a side hit at 15 km/h only shoves the car", async ({ page }) => {
  const [waiting] = await start(page, 600);
  if (!waiting) throw new Error("No traffic car on the lane.");
  expect(await ram(page, beside(waiting), 15)).toContain("Car");
  const rest = await play(page, 600, "resting");
  const [shoved] = rest.wrecks;
  if (!shoved) throw new Error("The car was not pushed.");
  expect(rest.highest).toBeLessThan(0.05);
  expect(shoved.thrown).toBeGreaterThan(0.1);
  expect(shoved.thrown).toBeLessThan(1.5);
  expect(shoved.face).toBe("wheels");
});

test("REQ-039 a rear hit at 120 km/h into the queue at the red light piles the cars up", async ({
  page,
}, info) => {
  // Two cars wait at the red light; a third one may still come up the lane.
  const queue = (await start(page, 800)).filter(({ state }) => state === "wait");
  expect(queue).toHaveLength(2);
  const last = queue.reduce((a, b) => (a.x < b.x ? a : b));
  expect(
    await ram(page, { x: last.x - 2.25 - 2.25 - 0.6, z: last.z, heading: Math.PI / 2 }, 120),
  ).toContain("Car");
  const rest = await play(page, 900, "resting");
  expect(rest.wrecks.map(({ id }) => id).sort()).toEqual(queue.map(({ id }) => id).sort());
  expect(rest.wrecks.every(({ resting }) => resting)).toBe(true);
  const middle = {
    x: rest.wrecks.reduce((sum, { x }) => sum + x, 0) / rest.wrecks.length,
    z: rest.wrecks.reduce((sum, { z }) => sum + z, 0) / rest.wrecks.length,
  };
  const floor = contactAt(middle);
  const render = await photo(
    page,
    info,
    "pileup",
    { x: middle.x - 12, y: floor + 6, z: middle.z - 12 },
    { x: middle.x, y: floor + 0.5, z: middle.z },
  );
  expect(render.calls).toBeGreaterThan(0);
});

test("REQ-068 after a hit from behind the driver gets out and complains, and the car drives on", async ({
  page,
}, info) => {
  const [waiting] = await start(page, 600);
  if (!waiting) throw new Error("No traffic car on the lane.");
  // Up to 60 s of game time.
  test.setTimeout(300_000);
  const behind = { x: waiting.x - 2.25 - 2.25 - 0.6, z: waiting.z, heading: Math.PI / 2 };
  expect(await ram(page, behind, 20)).toContain("Car");
  /** Plays ticks until the driver complains, or until the car is in the traffic again. */
  const until = (what: "complains" | "drives", limit: number) =>
    page.evaluate(
      ({ id, what, limit }) => {
        const game = window.__game;
        if (!game?.capture) throw new Error("Missing capture hook.");
        const states = () => game.npc?.states;
        const done = () =>
          what === "complains"
            ? states()?.drivers.some(({ shout }) => shout !== null)
            : states()?.cars.some((car) => car.id === id);
        let ticks = 0;
        while (ticks < limit && !done()) {
          game.capture.tick([]);
          ticks++;
        }
        const { drivers = [], cars = [], wrecks = [] } = states() ?? {};
        return { ticks, drivers, cars, wrecks, shouts: game.audio.shouts };
      },
      { id: waiting.id, what, limit },
    );
  const out = await until("complains", 1200);
  const [driver] = out.drivers;
  if (!driver) throw new Error("The driver is still in the car.");
  expect(driver.id).toBe(waiting.id);
  // The complaint is heard as a shout; no pedestrian is there (REQ-031).
  expect(out.shouts).toBe(1);
  expect(out.wrecks.map(({ id }) => id)).toContain(waiting.id);
  expect(out.cars.map(({ id }) => id)).not.toContain(waiting.id);
  const floor = contactAt(driver);
  await photo(
    page,
    info,
    "driver",
    { x: driver.x - 6, y: floor + 2.2, z: driver.z + 5 },
    { x: driver.x, y: floor + 1.1, z: driver.z },
  );
  const on = await until("drives", 3600);
  expect(on.cars.map(({ id }) => id)).toContain(waiting.id);
  expect(on.wrecks.map(({ id }) => id)).not.toContain(waiting.id);
  expect(on.drivers.map(({ id }) => id)).not.toContain(waiting.id);
});

test("REQ-041 a bent signal switches its junction off: the waiting car drives through on red", async ({
  page,
}) => {
  const [waiting] = await start(page, 600);
  if (!waiting) throw new Error("No traffic car on the lane.");
  expect(waiting.state).toBe("wait");
  // Eastbound 0.6 m south of the queue, 0.8 m short of the signal: the bumper hits it before the brake
  // takes it below 15 km/h.
  const pose = { x: SIGNAL.x - 2.25 - 0.8, z: Z0 - 0.9 - 0.8 - 0.9, heading: Math.PI / 2 };
  expect(await ram(page, pose, 25)).toContain("Car");
  const run = await page.evaluate(
    ({ id, X0 }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      // Brake, then back away from the junction, so nothing but the dark light lets it go.
      game.capture.tick([{ code: "KeyS", type: "down" }]);
      const aspect = () => game.streetLife?.aspect[1];
      const car = () => game.npc?.states.cars.find((other) => other.id === id);
      let ticks = 1;
      while (ticks < 400 && (car()?.x ?? Infinity) < X0 + 1) {
        game.capture.tick([]);
        ticks++;
      }
      const crossing = { ticks, aspect: aspect(), car: car(), posts: game.posts };
      game.capture.tick([{ code: "KeyS", type: "up" }]);
      return crossing;
    },
    { id: waiting.id, X0 },
  );
  expect(run.posts.knocked).toEqual([
    expect.objectContaining({ kind: "signal", ref: 0, stage: "bent", obstacle: true }),
  ]);
  // It crossed the junction while its light still showed red (green comes about 5 s later).
  expect(run.car?.x).toBeGreaterThan(X0 + 1);
  expect(run.aspect).toBe("red");
  expect(run.ticks).toBeLessThan(300);
});

test("REQ-039 a thrown car bends a signal by the rules of the player's car (REQ-041), with one crash sound", async ({
  page,
}) => {
  // The signal stands 1.6 m south of the waiting car's side, level with its middle.
  const signal = { x: 260.5, z: Z0 - 2.5 };
  const [waiting] = await start(page, 600, signal);
  if (!waiting) throw new Error("No traffic car on the lane.");
  expect(waiting.x).toBeCloseTo(signal.x, 0);
  const hit = await page.evaluate(
    ({ pose, kmh }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      const teleport = (window as unknown as { __teleport: Teleport }).__teleport;
      teleport("car", pose.x, pose.z, pose.heading, kmh / 3.6);
      const sound = () => {
        const { crashes, impacts, hits, lastHit } = game.audio;
        return { crashes, impacts, hits, lastHit };
      };
      const keys = [[{ code: "KeyV", type: "down" }], [{ code: "KeyV", type: "up" }]] as const;
      // Step until the car is thrown, and keep the sound counts of that tick.
      for (let tick = 0; tick < 30; tick++) {
        const before = sound();
        game.capture.tick([...(keys[tick] ?? [])]);
        if ((game.npc?.states.wrecks.length ?? 0) > 0) return { tick, before, after: sound() };
      }
      throw new Error("The car was not thrown.");
    },
    // From the north, driving south into the middle of its side at 55 km/h.
    { pose: { x: waiting.x, z: waiting.z + 0.9 + 2.25 + 0.6, heading: Math.PI }, kmh: 55 },
  );
  // REQ-039 with REQ-042: both voices are asked for, one crash plays.
  expect(hit.after.crashes).toBeGreaterThan(hit.before.crashes);
  expect(hit.after.impacts).toBeGreaterThan(hit.before.impacts);
  expect(hit.after.hits).toBe(hit.before.hits + 1);
  // Beside the player the thrown car's crash is louder than the car's impact voice, so it is the
  // one crash of this hit.
  expect(hit.before.lastHit).toBeUndefined();
  expect(hit.after.lastHit).toBe("crash");
  // Brake, and let the thrown car slide south into the signal and rest.
  await page.evaluate(() => window.__game?.capture?.tick([{ code: "KeyS", type: "down" }]));
  const rest = await play(page, 600, "resting");
  const [wreck] = rest.wrecks;
  if (!wreck) throw new Error("The wreck is gone.");
  const posts = await page.evaluate(() => window.__game?.posts);
  // It reached the signal at 15 to 70 km/h: bent (15 km/h or more), not broken (below 70).
  expect(posts?.knocked).toEqual([
    expect.objectContaining({ kind: "signal", ref: 0, stage: "bent", obstacle: true }),
  ]);
  // The bent signal still stands and stopped it: it rests between the lane and the signal.
  expect(wreck.z).toBeLessThan(Z0 - 1);
  expect(wreck.z).toBeGreaterThan(signal.z + 0.9);
});
