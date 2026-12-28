// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: the fawns in the woods of the shipped map, in the built game. A browser that a test drives
// has the seed 1, so the herds are the same in each run; the test still asks the game where they are.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { draws, drawsOnDemand, goesOn, open, playFast, SLOW } from "./helpers/guard";
import { place } from "./helpers/house";
import { allLoaded } from "./helpers/simTime";

const expect = baseExpect.configure(SLOW);
test.describe.configure({ timeout: 600_000 });
test.use({ viewport: { width: 640, height: 360 } });

/** An open place in the wood south of Waldtrudering; two fawns live 38 m south of it. */
const GLADE = { x: -970, z: 1260 };

const now = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game?.wildlife) throw new Error("no wild animals in the test hook");
    const { x, z } = game.player;
    const animals = game.wildlife.animals
      .map((animal) => ({ ...animal, away: Math.hypot(animal.x - x, animal.z - z) }))
      .sort((a, b) => a.away - b.away);
    const { calls } = game.render;
    return {
      ...{ x, z, animals, calls, drawn: game.wildlife.drawn },
      ...{ programs: game.shaderPrograms, rustles: game.audio.rustles },
    };
  });

/** Waits until the nearest animal does this, and says how far away it is then. */
async function nearest(page: Page, state: "look" | "flee") {
  const found = await page.waitForFunction(
    (state) => {
      const { wildlife, player } = window.__game ?? {};
      if (!wildlife || !player) return undefined;
      const away = wildlife.animals
        .filter((animal) => animal.state === state)
        .map(({ x, z }) => Math.hypot(x - player.x, z - player.z));
      return away.length > 0 ? { away: Math.min(...away) } : undefined;
    },
    state,
    SLOW,
  );
  return (await found.jsonValue())?.away ?? NaN;
}

test("REQ-092 a player finds fawns in the wood, walks near them and sees them flee", async ({
  page,
  allowed,
}, info) => {
  allowed.push("wildlife");
  const picture = async (name: string) => {
    await draws(page, true);
    await goesOn(page, 2);
    await info.attach(name, { body: await page.screenshot(SLOW), contentType: "image/png" });
    await draws(page, false);
  };
  await drawsOnDemand(page);
  await playFast(page, 2);
  await open(page);
  await allLoaded(page);

  await test.step("there are none in the streets", async () => {
    await goesOn(page, 5);
    expect(await now(page)).toMatchObject({ animals: [], drawn: 0, rustles: 0 });
  });

  await test.step("they graze in the wood, and the first ones need no new shader", async () => {
    await place(page, GLADE.x, GLADE.z, 0);
    const { programs } = await now(page);
    await expect.poll(async () => (await now(page)).drawn).toBeGreaterThan(1);
    await goesOn(page, 3);
    const { animals, drawn, ...after } = await now(page);
    expect(drawn).toBe(animals.length);
    expect(animals.length).toBeLessThanOrEqual(26);
    expect(animals[0]).toMatchObject({ kind: "fawn", state: "graze" });
    expect(animals[0]?.away).toBeGreaterThan(24);
    expect(after.programs).toBe(programs);
    await picture("fawns graze");
  });

  await test.step("they look up, and run before the player is near", async () => {
    const { x, z, animals, rustles } = await now(page);
    const [fawn] = animals;
    if (!fawn) throw new Error("no fawn");
    await place(page, x, z, Math.atan2(fawn.x - x, fawn.z - z));
    await page.keyboard.down("KeyW");
    const looks = await nearest(page, "look");
    expect(looks).toBeLessThan(24.5);
    expect(looks).toBeGreaterThan(14);
    const flees = await nearest(page, "flee");
    await page.keyboard.up("KeyW");
    expect(flees).toBeLessThan(18);
    expect(flees).toBeGreaterThan(10);
    await picture("fawns flee");
    expect((await now(page)).rustles).toBeGreaterThan(rustles);
    await expect.poll(async () => (await now(page)).animals[0]?.away).toBeGreaterThan(24);
  });

  await test.step("after three errors the wood is empty, and the game goes on", async () => {
    await goesOn(page, 3);
    const { calls } = await now(page);
    for (const time of [1, 2, 3]) {
      await page.evaluate(() => window.__guard?.breakNext?.("wildlife"));
      await expect
        .poll(() =>
          page.evaluate(
            () => window.__guard?.caught.find(({ part }) => part === "wildlife")?.count ?? 0,
          ),
        )
        .toBe(time);
    }
    await goesOn(page, 2);
    const after = await now(page);
    expect(after).toMatchObject({ animals: [], drawn: 0 });
    // All animals together were one draw call.
    expect(after.calls).toBe(calls - 1);
  });
});

test("REQ-092 CR-21.3 no animals come while the computer has no time, and then the fawns first", async ({
  page,
}) => {
  /** From now on the computer needs this long for a picture (ms), as in governor.spec.ts. */
  const work = async (busy: number) => {
    await page.evaluate((busy) => {
      window.__game?.crowd?.pretend?.({ busy, card: 5, late: 0 });
    }, busy);
    await expect.poll(() => page.evaluate(() => window.__game?.crowd?.reading?.busy)).toBe(busy);
  };
  await drawsOnDemand(page);
  await playFast(page, 3);
  await open(page, "?npc=1&crowd=auto&teleport&quality=low&volume=0");
  await allLoaded(page);
  await work(20);
  await place(page, GLADE.x, GLADE.z, 0);
  await goesOn(page, 20);
  expect(await now(page)).toMatchObject({ animals: [], drawn: 0 });
  await work(4);
  await expect.poll(async () => (await now(page)).drawn).toBeGreaterThan(1);
  const { animals } = await now(page);
  expect(new Set(animals.map(({ kind }) => kind))).toEqual(new Set(["fawn"]));
});
