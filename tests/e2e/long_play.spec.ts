// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: a long game. Equal rounds through a house, a crash, another vehicle and the air leave as
// much memory in use as the round before; random keys from a fixed seed bring no error, no broken
// number and nobody out of the world. The robot in tests/unit/robot/ plays longer, without a page.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { readWorldArea } from "../../src/game/worldArea";
import { createRng } from "../../src/rng";
import type { Manifest } from "../../src/world";
import { goesOn, open, player, playFast, SLOW } from "./helpers/guard";
import { HOME_DOOR, phase, place, toDoor } from "./helpers/house";
import { withoutPicture } from "./helpers/layout";
import { drawnNow, ticks, ticksPassed } from "./helpers/simTime";

const expect = baseExpect.configure(SLOW);
test.describe.configure({ timeout: 900_000 });

/** So many steps per picture as on a computer that is so many times slower; the game time counts. */
const FAST = 6;

const mode = (page: Page) => page.evaluate(() => window.__game?.mode);
const wait = async (page: Page, seconds: number) =>
  ticksPassed(page, await ticks(page), seconds * 60);

async function visitHouse(page: Page) {
  await toDoor(page);
  await expect(page.locator("#door-hint")).toHaveText(/^Press E to go in/);
  await page.keyboard.press("KeyE");
  await phase(page, "inside");
  await wait(page, 3);
  await place(page, 0, 0.9, Math.PI);
  await expect(page.locator("#door-hint")).toHaveText(/^Press E to go out/);
  await page.keyboard.press("KeyE");
  await phase(page, "outside");
}

/** Puts the car at a place, rolling at `speed` m/s. */
const placeCar = (page: Page, x: number, z: number, heading: number, speed = 0) =>
  page.evaluate(
    (pose) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "car", ...pose: readonly number[]) => void;
      };
      __teleport("car", ...pose);
    },
    [x, z, heading, speed] as const,
  );

/** Drives into the front of the house; a harder hit then makes the car explode, and a new one comes. */
async function crash(page: Page) {
  const car = () => page.evaluate(() => window.__game?.car);
  const { x, z, heading } = HOME_DOOR;
  await placeCar(page, x - 5 * Math.sin(heading), z - 5 * Math.cos(heading), heading, 25);
  await expect.poll(async () => (await car())?.health).toBeLessThan(100);
  // The damage model counts one hit a second.
  await wait(page, 1.5);
  const respawns = (await car())?.respawns ?? NaN;
  await page.evaluate(() => {
    const { x = NaN, z = NaN } = window.__game?.car ?? {};
    const detail = { kind: "car", point: [x, z + 2], normal: [0, -1], impactSpeed: 50 } as const;
    window.dispatchEvent(new CustomEvent("traffic-crash", { detail }));
  });
  expect((await car())?.wreck).toBe(true);
  await expect.poll(async () => (await car())?.respawns).toBe(respawns + 1);
}

async function choose(page: Page, name: string) {
  await page.keyboard.press("KeyG");
  const menu = page.getByRole("dialog", { name: "Vehicles" });
  await menu.getByRole("radio", { name }).check();
  await page.keyboard.press("KeyG");
  await expect(menu).toBeHidden();
}

/** The keys of the flight in each round: fast, ahead and up. */
const FLIGHT = ["ShiftLeft", "KeyW", "Space"] as const;

async function fly(page: Page) {
  await page.keyboard.press("KeyV");
  await expect.poll(() => mode(page)).toBe("fly");
  for (const key of FLIGHT) await page.keyboard.down(key);
  await wait(page, 10);
  for (const key of FLIGHT) await page.keyboard.up(key);
  await page.keyboard.press("KeyV");
  await expect.poll(() => page.evaluate(() => window.__game?.chute)).toBeUndefined();
}

/**
 * three.js counts a geometry from its first picture on. A look all round from above, at the start and
 * at places on all sides of it, draws every square of the town that a round can see, so what the
 * flight of a round happens to see adds nothing.
 */
const LOOKS = [
  [undefined, undefined],
  [500, -100],
  [-100, 500],
  [-700, -100],
  [-100, -700],
  [-700, -700],
] as const;

async function lookAround(page: Page) {
  for (const [x, z] of LOOKS) {
    if (x !== undefined) await place(page, x, z, 0);
    await page.keyboard.press("KeyV");
    await expect.poll(() => mode(page)).toBe("fly");
    await page.keyboard.down("Space");
    await wait(page, 5);
    await page.keyboard.up("Space");
    for (let turn = 0; turn < 8; turn++) {
      await page.mouse.move(900, 360);
      await page.mouse.down();
      await page.mouse.move(650, 360, { steps: 5 });
      await page.mouse.up();
      await drawnNow(page);
      await wait(page, 0.5);
    }
    await page.keyboard.press("KeyV");
    await expect.poll(() => page.evaluate(() => window.__game?.chute)).toBeUndefined();
  }
}

async function round(page: Page) {
  await visitHouse(page);
  const { x, z } = await player(page);
  await placeCar(page, x + 3, z, 0);
  await page.keyboard.press("KeyF");
  await expect.poll(() => mode(page)).toBe("car");
  await crash(page);
  await choose(page, "Tank");
  await wait(page, 2);
  await choose(page, "Red car");
  await page.keyboard.press("KeyF");
  await expect.poll(() => mode(page)).toBe("walk");
  await fly(page);
  await toDoor(page);
  await wait(page, 20);
  await drawnNow(page);
}

/** A round is about a minute and a half of game time. PLAY_ROUNDS=20 plays for 30 minutes. */
const ROUNDS = Number(process.env.PLAY_ROUNDS ?? 3);
/**
 * The most that may come after the second round, however many rounds follow: a leak grows with each
 * round, and the caches fill up. In 20 rounds on 2026-12-25 there were 3 geometries more, all in the
 * first 6 rounds, and 2.4 MB on top of 240. A house that keeps its geometries adds 12 in a round.
 */
const MOST = { geometries: 5, textures: 1, programs: 2, megabytes: 3 };

test("REQ-080 a round of the game leaves no more memory in use than the one before", async ({
  page,
  allowed,
}) => {
  allowed.push("errands");
  test.setTimeout(300_000 + ROUNDS * 240_000);
  await withoutPicture(page);
  await playFast(page, FAST);
  await open(page, "?teleport&volume=0");
  const devtools = await page.context().newCDPSession(page);
  const inUse = async () => {
    await devtools.send("HeapProfiler.collectGarbage");
    const { usedSize } = await devtools.send("Runtime.getHeapUsage");
    const memory = await page.evaluate(() => window.__game?.memory);
    if (!memory) throw new Error("window.__game is not set");
    const { geometries, textures, programs } = memory;
    return { geometries, textures, programs, megabytes: usedSize / 1e6 };
  };
  await lookAround(page);
  const rounds: Awaited<ReturnType<typeof inUse>>[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    // The errands break and start again, twice: the old signs stay in no memory. The people do so in
    // crash_free.spec.ts, because their cars would get in the way here.
    if (i === 2)
      for (let start = 0; start < 2; start++) {
        await page.evaluate(() => window.__guard?.breakNext?.("errands"));
        await goesOn(page, 5);
      }
    await round(page);
    rounds.push(await inUse());
  }
  const played = `${Math.round((await ticks(page)) / 3600)} minutes: ${JSON.stringify(rounds)}`;
  test.info().annotations.push({ type: "memory", description: played });
  // The first round loads what the game keeps, such as the rooms and the shaders.
  const [second, last] = [rounds[1], rounds.at(-1)];
  if (!second || !last || rounds.length < 3) throw new Error("play at least three rounds");
  for (const [kind, most] of Object.entries(MOST) as [keyof typeof MOST, number][]) {
    expect(last[kind] - second[kind], `${kind} after ${played}`).toBeLessThanOrEqual(most);
  }
});

const KEYS = [
  ...["KeyW", "KeyW", "KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "Space", "KeyF", "KeyJ", "KeyV"],
  ...["KeyP", "KeyE", "KeyR", "KeyC", "KeyG", "KeyM", "KeyN", "KeyU", "KeyH", "KeyO", "KeyL"],
];

test("REQ-080 random keys from a fixed seed bring no error and nobody out of the world", async ({
  page,
}) => {
  const rng = createRng(80);
  await withoutPicture(page);
  await playFast(page, FAST);
  await open(page);
  const area = readWorldArea(
    await page.evaluate(async () => {
      const answer = await fetch("world/turnerschule/manifest.json");
      return (await answer.json()) as Manifest;
    }),
  );
  /** Whoever is farther out than this many metres has left the world; a rounded number has not. */
  const outside = ({ x, z }: { x: number; z: number }, margin = 0.01) => {
    const inside = area.clampFlyTarget(x, z, margin);
    // A place that is not a number is outside too.
    return !(Math.hypot(inside.x - x, inside.z - z) < 0.01);
  };
  const seen = new Set<string>();
  const tried: string[] = [];
  for (let step = 0; step < 150; step++) {
    const keys = Array.from({ length: 1 + rng.int(3) }, () => KEYS[rng.int(KEYS.length)] as string);
    tried.push(keys.join("+"));
    for (const key of keys) await page.keyboard.down(key);
    await wait(page, 0.2 + rng.int(20) / 10);
    for (const key of keys) await page.keyboard.up(key);
    // A dialog takes the keys: out of it again.
    await page.keyboard.press("Escape");
    const now = await page.evaluate(() => {
      const game = window.__game;
      if (!game) throw new Error("window.__game is not set");
      const at = ({ x, z }: { x: number; z: number }) => ({ x, z });
      const { mode, player, car, plane, chute } = game;
      const flying = plane ?? chute;
      return { mode, speed: car.speed, on: [at(player), at(car)], flying: flying && at(flying) };
    });
    seen.add(now.mode);
    const last = `${JSON.stringify(now)} after ${tried.slice(-5).join(" ")}`;
    expect(Number.isFinite(now.speed), last).toBe(true);
    expect(
      now.on.filter((one) => outside(one)),
      last,
    ).toEqual([]);
    // The airplane turns back 150 m beyond the edge (FLY_MARGIN in src/plane/scene.ts).
    if (now.flying) expect(outside(now.flying, 150), last).toBe(false);
  }
  expect([...seen].sort()).toEqual(["car", "fly", "walk"]);
});
