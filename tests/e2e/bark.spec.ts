// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-076 in the built game: a player drives at a tree with the W key held. The bark tears once,
// however long the car pushes, and the first wound needs no new shader, so no picture stops.
import { expect, test, type Page } from "./helpers/test";
import { OPTION_STORAGE_KEYS } from "../../src/game/options";
import { drive, load, teleport } from "./helpers/police";
import { drawnSince, ticks, ticksPassed, allLoaded } from "./helpers/simTime";

/** 4.5 m before a tree of 14 m beside Turnerstraße, with free ground on the way. */
const BEFORE_TREE = { x: -84.5, z: -97.28 - 4.5, heading: 0 };

const state = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("window.__game is not set");
    const { trees, things } = game.broken;
    return {
      trees: trees.map(({ damage, wounds }) => ({ damage, wounds: wounds.length })),
      felled: things.length,
      programs: game.shaderPrograms,
    };
  });

test("REQ-076 a car that pushes on against a tree tears no more bark, without a new shader", async ({
  page,
}) => {
  test.setTimeout(240_000);
  // Without car damage the hit leaves no scratches on the car, which have a program of their own.
  await page.addInitScript((key) => localStorage.setItem(key, "0"), OPTION_STORAGE_KEYS.carDamage);
  const wounds = page.waitForResponse(/\/wounds-[^/]+\.js$/, { timeout: 120_000 });
  const errors = await load(page);
  // The code that draws the wounds loads in idle time, before anybody hits a tree.
  await (await wounds).finished();
  await drive(page);
  await teleport(page, BEFORE_TREE, 0);
  await drawnSince(page, (await ticks(page)) + 5);
  await allLoaded(page);
  const before = await state(page);
  expect(before).toMatchObject({ trees: [], felled: 0 });

  await page.keyboard.down("KeyW");
  await teleport(page, BEFORE_TREE, 25);
  await expect.poll(async () => (await state(page)).trees.length, { timeout: 60_000 }).toBe(1);
  const torn = await state(page);
  expect(torn.trees[0]?.damage).toBeGreaterThan(0.2);
  expect(torn.trees[0]?.damage).toBeLessThan(0.6);
  // Three seconds more with the throttle down, and then a picture with the wound in it.
  await ticksPassed(page, await ticks(page), 180);
  await page.keyboard.up("KeyW");
  await drawnSince(page, await ticks(page));
  expect(await state(page)).toEqual({ trees: torn.trees, felled: 0, programs: before.programs });
  expect(errors).toEqual([]);
});
