// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-043: the player figure walks, runs, stops and stands in the real game. The scene build
// runs on the manual test clock: every step is one 60 Hz tick, so each run gives the same result.
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { captureSceneFailure, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/**
 * Open pavement 2 m behind the walk test in movement.spec.ts, so the measured second stays on
 * flat paving before the 3 cm lip of the ALKIS crossing (REQ-032).
 */
const START = { x: -79.82, z: -93.36, heading: -0.1015105130793572 };
/** Ticks per phase; the last STEADY ticks of each phase count as steady motion (1 s). */
const TICKS = 120;
const STEADY = 60;

type Tick = Readonly<{
  planted: readonly boolean[];
  contacts: number;
  player: ScenePose;
}>;

/** Presses the keys, then runs the given number of ticks; returns the feet after each tick. */
async function play(page: Page, keys: readonly SceneKey[], ticks: number): Promise<Tick[]> {
  return page.evaluate(
    ([keys, ticks]) => {
      const game = window.__game;
      const capture = game?.capture;
      if (!game || !capture) throw new Error("Missing scene capture.");
      return Array.from({ length: ticks }, (_, k) => {
        const state = capture.tick(k === 0 ? keys : []);
        return {
          planted: [...game.figure.planted],
          contacts: state.contacts.length,
          player: state.player,
        };
      });
    },
    [keys, ticks] as const,
  );
}

/**
 * Draws a frame from the walk camera, or from the given camera, attaches it and returns the
 * posed figure. With WALKER_SCREENSHOTS set to a folder, it also saves walker-game-<name>.png.
 */
async function look(page: Page, info: TestInfo, name: string, camera?: SceneCamera) {
  await page.evaluate((camera) => window.__game?.capture?.frame(camera ? { camera } : {}), camera);
  const body = await page.screenshot();
  await info.attach(`walker ${name}`, { body, contentType: "image/png" });
  const folder = process.env["WALKER_SCREENSHOTS"];
  if (folder) await page.screenshot({ path: `${folder}/walker-game-${name}.png` });
  const figure = await page.evaluate(() => window.__game?.figure);
  if (!figure) throw new Error("Missing figure.");
  return figure;
}

/** A camera 1 m in front of the standing figure, level with its face. */
function closeUp({ x, y, z, heading }: ScenePose): SceneCamera {
  const ahead = { x: Math.sin(heading), z: Math.cos(heading) };
  return {
    eye: { x: x + ahead.x - ahead.z * 0.3, y: y + 1.62, z: z + ahead.z + ahead.x * 0.3 },
    target: { x, y: y + 1.55, z },
  };
}

const share = (ticks: readonly Tick[], test: (planted: readonly boolean[]) => boolean) =>
  ticks.filter(({ planted }) => test(planted)).length / ticks.length;
const both = (planted: readonly boolean[]) => planted.every(Boolean);
const none = (planted: readonly boolean[]) => !planted.some(Boolean);

test("REQ-043 the figure stands, walks with double support, runs with flight and stops", async ({
  page,
}, info) => {
  await runScene(
    page,
    info,
    { mode: "walk", player: START, ticks: 1, inputs: [] },
    undefined,
    "&quality=high&volume=0",
  );

  const idle = await play(page, [], STEADY);
  expect(idle.every(({ planted }) => both(planted))).toBe(true);

  const walk = (await play(page, [{ code: "KeyW", type: "down" }], TICKS)).slice(-STEADY);
  // Walking: both feet are down for 16 to 28 % of the time, and never both up.
  expect(share(walk, both)).toBeGreaterThanOrEqual(0.16);
  expect(share(walk, both)).toBeLessThanOrEqual(0.28);
  expect(share(walk, none)).toBe(0);
  const walking = await look(page, info, "walk");
  expect(walking.pelvis).toBeGreaterThan(0.84);
  expect(walking.pelvis).toBeLessThan(0.95);
  expect(walking.elbow).toBeLessThan(0.6);

  const run = (await play(page, [{ code: "ShiftLeft", type: "down" }], TICKS)).slice(-STEADY);
  // Running: both feet are up for at least 20 % of the time, and never both down.
  expect(share(run, none)).toBeGreaterThanOrEqual(0.2);
  expect(share(run, both)).toBe(0);
  const running = await look(page, info, "run");
  expect(running.pelvis).toBeGreaterThan(0.8);
  expect(running.elbow).toBeGreaterThan(walking.elbow + 0.5);

  const stop = await play(
    page,
    [
      { code: "ShiftLeft", type: "up" },
      { code: "KeyW", type: "up" },
    ],
    TICKS,
  );
  const last = stop.at(-1) as Tick;
  expect(last.planted).toEqual([true, true]);
  const standing = await look(page, info, "idle");
  expect(standing.elbow).toBeCloseTo(0.15, 2);
  expect(standing.pelvis).toBeGreaterThan(0.9);
  await look(page, info, "closeup", closeUp(last.player));
  expect([...idle, ...walk, ...run, ...stop].every(({ contacts }) => contacts === 0)).toBe(true);
});
