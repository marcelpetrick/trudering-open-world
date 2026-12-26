// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-076: three hits at one tree of the real map. Each one tears more bark, the second one makes the
// trunk splinter and lean, and the third one fells it, although all of them are below the limit of
// REQ-059. The wound stays on the lying trunk. A reload makes the tree whole again. The scene runs on
// the manual clock (60 Hz ticks), so every run gives the same result.
import { expect, test, type Page } from "../helpers/test";
import { MAX_CALLS, MAX_TRIANGLES } from "../helpers/budget";
import { captureSceneFailure, openScene } from "../helpers/scene";
import { pixelRatios } from "../helpers/scenePixels";
import { contactAt } from "../helpers/sceneWorld";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** A broadleaf tree of 15.9 m with a free way up to it from the south (-z). */
const TREE = { x: -84.9, z: 49.7 };
const RUN_UP = 7;

/** Opens the game with the car as the mode, and hides the text over the picture. */
async function start(page: Page) {
  await openScene(page, "&teleport=1&quality=high");
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  await page.evaluate(async () => {
    await window.__game?.runScene?.({ mode: "car", hz: 60, seed: 1, ticks: 1, inputs: [] });
  });
}

/** Lets the car roll at the tree, waits, and takes it away so that nothing hides the trunk. */
function ram(page: Page, kmh: number, ticks: number) {
  const { x, z } = TREE;
  return page.evaluate(
    ({ x, z, kmh, ticks, runUp }) => {
      const game = window.__game;
      const capture = game?.capture;
      const { __teleport: teleport } = window as unknown as {
        __teleport?: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      if (!game || !capture || !teleport) throw new Error("Missing scene hooks");
      teleport("car", x, z - runUp, 0, kmh / 3.6);
      let pieces = 0;
      let furthest = -Infinity;
      for (let i = 0; i < ticks; i++) {
        capture.tick([]);
        pieces = Math.max(pieces, game.broken.pieces);
        furthest = Math.max(furthest, game.car.z);
      }
      teleport("car", x, z - 30, 0, 0);
      // The next step draws it there.
      capture.tick([]);
      const { trees, things } = game.broken;
      return { trees: structuredClone(trees), things: structuredClone(things), pieces, furthest };
    },
    { x, z, kmh, ticks, runUp: RUN_UP },
  );
}

/** Draws the trunk from the side of the hits, and returns what the picture cost. */
async function draw(page: Page, eye: Eye, target: Eye) {
  const ground = contactAt(TREE);
  const camera = {
    eye: { x: TREE.x + eye.x, y: ground + eye.y, z: TREE.z + eye.z },
    target: { x: TREE.x + target.x, y: ground + target.y, z: TREE.z + target.z },
  };
  const { render, graphics, programs } = await page.evaluate(async (camera) => {
    const game = window.__game;
    await game?.capture?.frame({ camera });
    return { render: game?.render, graphics: game?.graphics, programs: game?.shaderPrograms };
  }, camera);
  if (!render || !graphics) throw new Error("Missing frame counts");
  expect(graphics.errors).toEqual([]);
  return { calls: render.calls, triangles: render.triangles, programs };
}

/** The same with a screenshot, and the share of bright wood in it. */
async function photo(page: Page, path: string, eye: Eye, target: Eye) {
  const cost = await draw(page, eye, target);
  const png = await page.screenshot({ path });
  // The trunk in the middle of the picture, where the camera looks at the wound. The shed of boards
  // behind it and the sunny grass beside it have the colour of wood too, so they stay outside.
  const probe = { left: 425, top: 190, width: 115, height: 200, colour: "wood" } as const;
  const [wood = NaN] = await pixelRatios(page, png, [probe]);
  return { ...cost, wood };
}
type Eye = Readonly<{ x: number; y: number; z: number }>;
const CLOSE = [
  { x: 1.0, y: 1.15, z: -2.1 },
  { x: 0, y: 0.55, z: 0 },
] as const;

test("REQ-076 three hits tear the bark, splinter the trunk and fell the tree", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await start(page);
  const picture = (name: string, [eye, target]: readonly [Eye, Eye] = CLOSE) =>
    photo(page, info.outputPath(`${name}.png`), eye, target);

  // A slow touch leaves nothing.
  const touch = await ram(page, 9, 240);
  expect(touch).toMatchObject({ trees: [], things: [], pieces: 0 });
  const whole = await picture("bark-0-whole");
  // The same again: the shadows of what stands still are kept, as in the last picture after the first
  // hit. Only a tree that leans or falls draws them again.
  const kept = await draw(page, ...CLOSE);

  const first = await ram(page, 26, 120);
  // A scene has no idle time, so the code that draws the wounds loads with the first hit: wait until the bright wood shows.
  let torn = await picture("bark-1-torn");
  await expect
    .poll(async () => (torn = await picture("bark-1-torn")).wood, { timeout: 60_000 })
    .toBeGreaterThan(whole.wood + 0.02);
  expect(first.trees).toMatchObject([{ wounds: [{ side: [expect.any(Number), -1] }] }]);
  const [one = NaN] = first.trees.map(({ damage }) => damage);
  expect(one).toBeGreaterThan(0.2);
  expect(one).toBeLessThan(0.3);
  expect(first.things).toEqual([]);
  expect(first.pieces).toBeGreaterThan(5);

  const second = await ram(page, 36, 120);
  const [two = NaN] = second.trees.map(({ damage }) => damage);
  expect(two).toBeGreaterThan(one + 0.4);
  expect(two).toBeLessThan(0.85);
  expect(second.things).toEqual([]);
  expect(Math.hypot(...(second.trees[0]?.lean ?? [0, 0]))).toBeGreaterThan(0.03);
  const splintered = await picture("bark-2-splintered");
  // The car never got past the trunk.
  for (const { furthest } of [touch, first, second]) expect(furthest).toBeLessThan(TREE.z - 1.5);

  const third = await ram(page, 32, 300);
  expect(third.trees).toMatchObject([{ damage: 1 }]);
  expect(third.things).toMatchObject([{ kind: "bigTree", landed: true }]);
  expect(third.things[0]?.kmh).toBeLessThan(33);
  // It lies on its left side of the way; the wound looks up from the trunk.
  const foot = third.things[0]?.foot ?? [NaN, NaN];
  const at = { x: foot[0] - TREE.x, z: foot[1] - TREE.z };
  const lying = await picture("bark-3-lying", [
    { x: at.x - 1.6, y: 2.2, z: at.z - 2.6 },
    { x: at.x + 0.5, y: 0.4, z: at.z + 0.3 },
  ]);

  console.log(
    "Bark",
    JSON.stringify({ first, second, third, whole, kept, torn, splintered, lying }),
  );
  // The bright wood shows, and more of it after the second hit.
  expect(whole.wood).toBeLessThan(0.002);
  expect(splintered.wood).toBeGreaterThan(torn.wood * 1.3);
  expect(lying.wood).toBeGreaterThan(whole.wood + 0.02);
  // One draw call for the wound and one for the chips.
  for (const [view, before] of [
    [torn, kept],
    [splintered, whole],
  ] as const) {
    expect(view.calls - before.calls).toBeGreaterThan(0);
    expect(view.calls - before.calls).toBeLessThanOrEqual(2);
    expect(view.triangles - before.triangles).toBeGreaterThan(0);
    expect(view.triangles - before.triangles).toBeLessThan(4_000);
  }
  for (const { calls, triangles } of [whole, torn, splintered, lying]) {
    expect(calls).toBeLessThanOrEqual(MAX_CALLS);
    expect(triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  }

  // The page loads again: the tree is whole.
  await start(page);
  expect(await page.evaluate(() => window.__game?.broken.trees)).toEqual([]);
  const again = await picture("bark-4-reloaded");
  expect(again.wood).toBeLessThan(0.002);
});
