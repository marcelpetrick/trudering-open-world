// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from "@playwright/test";
import { redHatchback } from "../../../src/car/spec";
import { openScene } from "../helpers/scene";

const TURNER = { x: -83.16047013745579, z: -88.89093815658724, heading: -0.9087856784207163 };

async function start(page: Page) {
  await openScene(page, "&volume=0");
  await page.evaluate(async (pose) => {
    const game = window.__game;
    if (!game?.runScene) throw new Error("Missing scene hook");
    await game.runScene({
      mode: "car",
      car: { ...pose, speedMps: 60 / 3.6 },
      hz: 60,
      seed: 1,
      ticks: 1,
      inputs: [],
    });
  }, TURNER);
}

test("a 60 km/h handbrake turn slides and opposite steering catches it", async ({ page }) => {
  await start(page);
  const result = await page.evaluate(() => {
    const game = window.__game;
    if (!game?.capture) throw new Error("Missing capture hook");
    const tick = game.capture.tick;
    const run = (count: number) => {
      for (let i = 0; i < count; i++) tick([]);
      return game.car;
    };
    tick([
      { type: "down", code: "KeyA" },
      { type: "down", code: "Space" },
    ]);
    const sliding = run(28);
    tick([
      { type: "up", code: "Space" },
      { type: "up", code: "KeyA" },
      { type: "down", code: "KeyD" },
    ]);
    const catching = run(18);
    const caught = run(1);
    tick([{ type: "up", code: "KeyD" }]);
    const settling = run(60);
    const settled = run(1);
    return {
      slide: Number(Reflect.get(sliding, "slipAngle")),
      turn: sliding.heading,
      rate: (caught.heading - catching.heading) * 60,
      rest: (settled.heading - settling.heading) * 60,
      health: caught.health,
    };
  });
  expect(result.slide).toBeGreaterThan(0.15);
  expect(result.turn - TURNER.heading).toBeGreaterThan(0.25);
  // The turn to the left has stopped. D is still held, so the car may turn to the right already,
  // but slower than a bend at full lock. Without steering it runs straight on.
  expect(result.rate).toBeLessThan(0.1);
  expect(result.rate).toBeGreaterThan(-0.6);
  expect(Math.abs(result.rest)).toBeLessThan(0.05);
  expect(result.health).toBe(100);
});

test("the service brake pitches the nose down", async ({ page }) => {
  await start(page);
  const result = await page.evaluate(() => {
    const game = window.__game;
    if (!game?.capture) throw new Error("Missing capture hook");
    const speed = game.car.speed;
    const before = Number(Reflect.get(game.car, "bodyPitch"));
    game.capture.tick([{ type: "down", code: "KeyS" }]);
    for (let i = 0; i < 17; i++) game.capture.tick([]);
    return {
      dip: Number(Reflect.get(game.car, "bodyPitch")) - before,
      slowdown: speed - game.car.speed,
    };
  });
  expect(result.dip).toBeLessThan(-0.04);
  expect(result.slowdown).toBeCloseTo((redHatchback.brakeDecel * 18) / 60, 10);
});
