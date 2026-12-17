// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from "@playwright/test";
import { CAR_LENGTH } from "../../../src/car/spec";
import { openScene, tap } from "../helpers/scene";
import { contactAt } from "../helpers/sceneWorld";

type TrafficCar = NonNullable<NonNullable<Window["__game"]>["npc"]>["states"]["cars"][number];

async function ready(page: Page, query = "") {
  await openScene(page, `&quality=high&volume=0${query}`);
  await page.evaluate(async () => {
    await window.__game?.runScene?.({ mode: "walk", seed: 1, hz: 60, ticks: 1, inputs: [] });
  });
}

function photo(
  from: { x: number; z: number },
  heading: number,
  side: number,
  front: number,
  toward: number,
  elevation: number,
): SceneCamera {
  const y = contactAt(from);
  const x = Math.sin(heading);
  const z = Math.cos(heading);
  return {
    eye: { x: from.x + side * z + front * x, y: y + elevation, z: from.z - side * x + front * z },
    target: { x: from.x + toward * x, y: y + 0.32, z: from.z + toward * z },
  };
}

async function shot(page: Page, camera: SceneCamera, name: string) {
  const budget = await page.evaluate(async (view) => {
    const game = window.__game;
    await game?.capture?.frame({ camera: view });
    return { render: game?.render, errors: game?.graphics?.errors };
  }, camera);
  expect(budget.errors).toEqual([]);
  expect(budget.render?.calls).toBeGreaterThan(0);
  expect(budget.render?.triangles).toBeGreaterThan(0);
  console.log(`Picnic ${name} (high): ${JSON.stringify(budget.render)}`);
  const folder = process.env["PICNIC_SCREENSHOTS"];
  if (folder) await page.screenshot({ path: `${folder}/picnic-${name}.png` });
}

async function step(page: Page, ticks: number, inputs: readonly SceneKey[] = []) {
  await page.evaluate(
    ({ ticks, inputs }) => {
      const capture = window.__game?.capture;
      if (!capture) throw new Error("Missing scene capture hook.");
      capture.tick(inputs);
      for (let tick = 1; tick < ticks; tick++) capture.tick([]);
    },
    { ticks, inputs },
  );
}

test("REQ-035 a street picnic seats the walker and cats, stops traffic and packs away", async ({
  page,
}) => {
  await ready(page, "&npc=1&teleport");
  const target = await page.evaluate(() => {
    const game = window.__game;
    if (!game?.capture) throw new Error("Missing scene capture hook.");
    let chosen: TrafficCar | undefined;
    for (let tick = 0; tick < 1_200 && !chosen; tick++) {
      game.capture.tick([]);
      chosen = game.npc?.states.cars.find((car) => car.speed >= 3 && car.room > 90);
    }
    return chosen;
  });
  expect(target).toBeDefined();
  if (!target) throw new Error("No traffic car with enough road ahead.");
  const sin = Math.sin(target.heading);
  const cos = Math.cos(target.heading);
  const from = { x: target.x + 30 * sin, z: target.z + 30 * cos };
  await page.evaluate(
    ({ from, heading }) => {
      const scope = window as unknown as {
        __teleport: (who: "walker", x: number, z: number, heading: number) => void;
      };
      scope.__teleport("walker", from.x, from.z, heading);
    },
    { from, heading: target.heading + Math.PI },
  );
  expect(await page.locator("#controls").textContent()).toContain("P picnic");
  await step(page, 175, tap("KeyP"));
  let picnic = await page.evaluate(() => window.__game?.picnic);
  expect(picnic?.state).toBe("sitting");
  expect(picnic?.walkerSeated).toBe(true);
  expect(picnic?.basket).toEqual(expect.objectContaining({ y: expect.any(Number) }));
  expect(picnic?.teapot).toEqual(expect.objectContaining({ y: expect.any(Number) }));
  expect(picnic?.cups).toHaveLength(3);
  const blanket = picnic?.blanket;
  expect(blanket).toBeDefined();
  if (!blanket || !picnic) throw new Error("No picnic blanket.");
  for (const cat of picnic.cats) {
    expect(cat?.sitting).toBe(true);
    const dx = (cat?.x ?? Infinity) - blanket.x;
    const dz = (cat?.z ?? Infinity) - blanket.z;
    expect(Math.abs(dx * cos - dz * sin)).toBeLessThan(0.8);
    expect(Math.abs(dx * sin + dz * cos)).toBeLessThan(0.8);
  }
  expect(await page.evaluate(() => window.__game?.audio)).toMatchObject({
    picnicClinks: 1,
    picnicPours: 1,
    muted: true,
    started: false,
  });
  const stopped = await page.evaluate(
    ({ id, blanket, sin, cos, length }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing scene capture hook.");
      for (let tick = 0; tick < 1_200; tick++) {
        game.capture.tick([]);
        const now = game.npc?.states.cars.find((car) => car.id === id);
        const honked = game.npc?.events.some((event) => event.id === id && event.kind === "honk");
        if (now && honked && now.speed < 0.1 && (now.state === "wait" || now.state === "honk")) {
          const gap = (blanket.x - now.x) * sin + (blanket.z - now.z) * cos - length / 2 - 0.8;
          return { gap, speed: now.speed };
        }
      }
      return undefined;
    },
    { id: target.id, blanket, sin, cos, length: CAR_LENGTH },
  );
  expect(stopped?.speed).toBeLessThan(0.1);
  expect(stopped?.gap).toBeGreaterThanOrEqual(0);
  await shot(page, photo(blanket, target.heading, -3.8, -1.75, -1.6, 2.1), "street");
  expect(await page.evaluate(() => window.__game?.figure.pelvis)).toBeCloseTo(0.24);
  await step(page, 35, tap("KeyP"));
  picnic = await page.evaluate(() => window.__game?.picnic);
  expect(picnic).toMatchObject({ state: "idle", walkerSeated: false, cups: [] });
  expect(picnic?.blanket).toBeUndefined();
  expect(picnic?.basket).toBeUndefined();
  expect(picnic?.teapot).toBeUndefined();
});

test("REQ-035 a garden picnic pours tea and a move key closes it", async ({ page }) => {
  await ready(page, "&teleport");
  const player = { x: -50, z: -80, heading: 0.35 };
  await page.evaluate(({ x, z, heading }) => {
    const scope = window as unknown as {
      __teleport: (who: "walker", x: number, z: number, heading: number) => void;
    };
    scope.__teleport("walker", x, z, heading);
  }, player);
  await step(page, 1, [{ type: "down", code: "KeyW" }]);
  await step(page, 128, tap("KeyP"));
  await step(page, 1, [{ type: "up", code: "KeyW" }]);
  const picnic = await page.evaluate(() => window.__game?.picnic);
  expect(picnic?.state).toBe("sitting");
  expect(picnic?.cats.map((cat) => cat?.sitting)).toEqual([true, true]);
  expect(picnic?.teapot?.y ?? 0).toBeGreaterThan((picnic?.blanket?.y ?? Infinity) + 0.12);
  await shot(page, photo(picnic?.blanket ?? player, player.heading, -2.0, 2.65, 0, 1.95), "garden");
  await step(page, 60, [{ type: "down", code: "KeyW" }]);
  await step(page, 1, [{ type: "up", code: "KeyW" }]);
  const after = await page.evaluate(() => ({
    state: window.__game?.picnic.state,
    player: window.__game?.player,
  }));
  expect(after.state).toBe("idle");
  expect(
    Math.hypot((after.player?.x ?? player.x) - player.x, (after.player?.z ?? player.z) - player.z),
  ).toBeGreaterThan(0.3);
});

test("REQ-035 getting into the car packs up the picnic and P does nothing in the car", async ({
  page,
}) => {
  await ready(page);
  await step(page, 90, tap("KeyP"));
  expect(await page.evaluate(() => window.__game?.picnic.state)).toBe("sitting");
  await step(page, 1, tap("KeyF"));
  expect(await page.evaluate(() => window.__game?.mode)).toBe("car");
  expect(await page.evaluate(() => window.__game?.picnic.state)).toBe("packing");
  await step(page, 30, tap("KeyP"));
  expect(await page.evaluate(() => window.__game?.picnic.state)).toBe("idle");
});
