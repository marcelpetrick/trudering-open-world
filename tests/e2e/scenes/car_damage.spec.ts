// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openScene } from "../helpers/scene";

const TREE = { x: -84.5, z: -97.28, heading: 0 };
const TURNER = { x: -83.16047013745579, z: -88.89093815658724, heading: -0.9087856784207163 };

async function start(page: Page, pose: typeof TREE, speed = 0) {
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
        ticks: speed === 0 ? 1 : 12,
        inputs: [],
      });
      return game.car;
    },
    { pose, speed },
  );
}

async function photo(page: Page, info: TestInfo, file: string, x: number, y: number, z: number) {
  const stats = await page.evaluate(
    async (eye) => {
      const game = window.__game;
      const capture = game?.capture;
      if (!game || !capture) throw new Error("Missing capture hook");
      const car = game.car;
      const c = Math.cos(car.heading);
      const s = Math.sin(car.heading);
      // The test scene knows the exact road height used to place the wheels.
      const {
        car: { groundY },
      } = capture.tick([]);
      const world = (x: number, y: number, z: number) => ({
        x: car.x + x * c + z * s,
        y: groundY + y,
        z: car.z - x * s + z * c,
      });
      await capture.frame({
        camera: { eye: world(eye.x, eye.y, eye.z), target: world(0, 0.79, 0.08) },
      });
      return { render: game.render, gl: game.graphics?.errors };
    },
    { x, y, z },
  );
  expect(stats.gl).toEqual([]);
  await page.screenshot({ path: info.outputPath("damage-" + file + ".png") });
  return stats.render;
}

test("a 5 km/h tree bump leaves a scratch and 100 percent health", async ({ page }) => {
  const bumped = await start(page, TREE, 5.2);
  expect(bumped.health).toBe(100);
  expect(bumped.panels.frontBumper).toBe("intact");
  expect(bumped.scratchCount).toBe(1);
});

test("a 50 km/h tree impact damages the front and costs 15 points", async ({ page }) => {
  // From 50 km/h the tree falls and the car drives on (REQ-059), so it hits just below that.
  const struck = await start(page, TREE, 49.8);
  expect(struck.health).toBe(85);
  expect(struck.panels.bonnet).toBe("loose");
  expect(struck.panels.frontBumper).toBe("loose");
  expect(struck.glass.windshield).toBe("shattered");
  expect(struck.driveFactor).toBeCloseTo(0.592, 10);
});

test("R clears a scratch at full health and shows Repairing while held", async ({ page }) => {
  const bumped = await start(page, TREE, 5.2);
  expect(bumped).toMatchObject({ health: 100, scratchCount: 1 });
  const trace = await page.evaluate(() => {
    const game = window.__game;
    const capture = game?.capture;
    if (!game || !capture) throw new Error("Missing capture hook");
    const mode = document.querySelector("#mode");
    capture.tick([{ code: "KeyR", type: "down" }]);
    const held = { hud: mode?.textContent, car: game.car };
    capture.tick([{ code: "KeyR", type: "up" }]);
    return { held, released: mode?.textContent };
  });
  expect(trace.held.hud).toContain("Repairing");
  expect(trace.held.car).toMatchObject({ health: 100, scratchCount: 0 });
  expect(trace.released).not.toContain("Repairing");
});

test("crashes loosen panels, tear off a door and shatter glass, then R restores the car", async ({
  page,
}, info) => {
  // It takes many large pictures: 2 minutes were too short on a slow runner.
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const pristine = await start(page, TURNER);
  const undamaged = await photo(page, info, "undamaged", 4.0, 2.45, 4.15);
  const outcome = await page.evaluate(() => {
    const game = window.__game;
    const capture = game?.capture;
    if (!game || !capture) throw new Error("Missing capture hook");
    const tick = (count: number) => {
      for (let i = 0; i < count; i++) capture.tick([]);
    };
    const contact = (side: number, along: number, speed: number, sideOn: boolean) => {
      const { x, z, heading } = game.car;
      const c = Math.cos(heading);
      const s = Math.sin(heading);
      const normal = sideOn ? [-Math.sign(side) * c, Math.sign(side) * s] : [-s, -c];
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
    };
    contact(0, 2.05, 44, false);
    tick(60);
    contact(0.9, 0.24, 80, true);
    const separated = game.car;
    tick(60);
    contact(-0.9, 1.3, 30, true);
    tick(60);
    contact(0.87, -0.69, 5, true);
    tick(50);
    return { separated, damaged: game.car, effects: game.effects };
  });
  expect(outcome.separated).toMatchObject({ panelDebris: 1, glassShards: 36 });
  expect(outcome.damaged).toMatchObject({
    health: 51,
    panelDebris: 1,
    scratchCount: 1,
    panels: { bonnet: "loose", frontBumper: "loose", frontLeft: "torn-off" },
    glass: { windshield: "shattered", frontLeft: "shattered", frontRight: "cracked" },
    wheelBends: { frontRight: 1 },
  });
  expect(outcome.damaged.driveFactor).toBeCloseTo(0.592, 10);
  const front = await photo(page, info, "bonnet-smoke", 2.85, 2.05, 5.1);
  const door = await photo(page, info, "missing-door", 5.25, 1.7, 1.55);
  const glass = await photo(page, info, "glass-scratches", 4.75, 2.18, -1.6);
  const repaired = await page.evaluate(() => {
    const game = window.__game;
    const capture = game?.capture;
    if (!game || !capture) throw new Error("Missing capture hook");
    capture.tick([{ code: "KeyR", type: "down" }]);
    for (let i = 1; i < 300; i++) capture.tick([]);
    capture.tick([{ code: "KeyR", type: "up" }]);
    return game.car;
  });
  expect(repaired).toMatchObject({
    health: 100,
    panels: pristine.panels,
    glass: pristine.glass,
    wheelBends: pristine.wheelBends,
    scratchCount: 0,
    driveFactor: 1,
    panelDebris: 1,
  });
  await photo(page, info, "repaired", 4.0, 2.45, 4.15);
  await info.attach("damage render budgets", {
    body: JSON.stringify({ undamaged, front, door, glass }),
    contentType: "application/json",
  });
  console.log("Damage budgets", JSON.stringify({ undamaged, front, door, glass }));
  expect(errors).toEqual([]);
});

test("the damaged front takes longer to accelerate from 0 to 50 km/h", async ({ page }) => {
  const accelerate = async (speed: number) => {
    await start(page, TURNER);
    return page.evaluate((speed) => {
      const game = window.__game;
      const capture = game?.capture;
      if (!game || !capture) throw new Error("Missing capture hook");
      const car = game.car;
      if (speed > 0)
        window.dispatchEvent(
          new CustomEvent("traffic-crash", {
            detail: {
              kind: "car",
              normal: [-Math.sin(car.heading), -Math.cos(car.heading)],
              point: [car.x + 2.05 * Math.sin(car.heading), car.z + 2.05 * Math.cos(car.heading)],
              impactSpeed: speed / 3.6,
            },
          }),
        );
      capture.tick([{ code: "KeyW", type: "down" }]);
      const start = game.ticks - 1;
      while (game.car.speed < 50 / 3.6 && game.ticks - start < 420) capture.tick([]);
      return { ticks: game.ticks - start, speed: game.car.speed, factor: game.car.driveFactor };
    }, speed);
  };
  const clean = await accelerate(0);
  const bent = await accelerate(40);
  expect(clean).toMatchObject({ ticks: 210, factor: 1 });
  expect(bent.factor).toBeCloseTo(0.592, 10);
  expect(bent.ticks).toBeGreaterThan(clean.ticks);
  expect(bent.ticks).toBeLessThan(420);
  expect(bent.speed).toBeGreaterThanOrEqual(50 / 3.6);
  console.log("0–50 km/h simulation ticks", clean.ticks, bent.ticks);
});
