// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084, REQ-087, REQ-088: the life of the streets in the built game: dogs on the walk, what people
// and drivers say after a near miss, a crash and a break, the driver who smokes, and the subtitles.
import { barrierPieces, pointOn } from "../../src/street/barriers";
import type { StreetLifeData } from "../../src/street/furniture";
import { en } from "../../src/text/en";
import { worldJson } from "../unit/worldFile";
import { MAX_CALLS } from "./helpers/budget";
import { draws, drawsOnDemand, goesOn } from "./helpers/guard";
import { place } from "./helpers/house";
import { inTheMiddle, outsideScreen, overlappingPairs, shownParts } from "./helpers/layout";
import { insideFootprint } from "./helpers/sceneWorld";
import { expect, test, type Page } from "./helpers/test";

type Npc = NonNullable<NonNullable<Window["__game"]>["npc"]>;
type Street = NonNullable<Npc["street"]>;

const SLOW = { timeout: 60_000 };
const hedges = barrierPieces({
  hedges: (worldJson("streetlife.json") as StreetLifeData).hedges,
  fences: [],
}).filter(({ halfWidth, length }) => halfWidth !== undefined && length > 4);

async function start(page: Page, more = "") {
  await drawsOnDemand(page);
  await page.goto(`./?npc=1&teleport&volume=0${more}`);
  await page.waitForFunction(() => window.__ready === true, null, SLOW);
  await page.waitForFunction(() => window.__game?.npc?.street, null, SLOW);
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
}

const npc = (page: Page): Promise<Npc & { street: Street }> =>
  page.evaluate(() => {
    const now = window.__game?.npc;
    if (!now?.street) throw new Error("the life of the streets is off");
    return { ...now, street: now.street };
  });

const teleport = (page: Page, x: number, z: number, heading: number, speed: number) =>
  page.evaluate(
    ([x, z, heading, speed]) => {
      const { __teleport: put } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      put("car", x, z, heading, speed);
    },
    [x, z, heading, speed] as const,
  );

/** The words of the subtitle. A sign can stand before them: where a speaker out of the picture is. */
const subtitle = (page: Page) =>
  page.evaluate(() => document.querySelector("#subtitle")?.lastChild?.textContent ?? "");

type Heard = Street["heard"][number];
/** Waits for a line of this manner that was not there before; undefined when none comes. */
async function hears(page: Page, manner: Heard["manner"], after: number, timeout = 15_000) {
  let line: Heard | undefined;
  await expect
    .poll(
      async () => {
        const { heard } = (await npc(page)).street;
        return (line = heard.find((one) => one.manner === manner && one.time > after));
      },
      { timeout, intervals: [100] },
    )
    .toBeDefined()
    .catch(() => undefined);
  return line;
}

const lastTime = (street: Street) => street.heard.at(-1)?.time ?? -1;

/** The car hits a moving car of the traffic from behind until its driver yells. */
async function crash(page: Page) {
  for (let attempt = 0; attempt < 6; attempt++) {
    let target: Npc["states"]["cars"][number] | undefined;
    await expect
      .poll(
        async () => {
          const { cars } = (await npc(page)).states;
          return (target = cars.find((car) => car.speed > 3 && car.room > 60));
        },
        { timeout: 30_000 },
      )
      .toBeDefined();
    if (!target) break;
    const { x, z, heading, speed, id } = target;
    const after = lastTime((await npc(page)).street);
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    await teleport(page, x - 9 * sin, z - 9 * cos, heading, speed + 7);
    const yell = await hears(page, "yell", after);
    if (yell) return { yell, id };
    console.log(`the driver ${id} did not yell; trying another`);
  }
  throw new Error("no driver yelled");
}

test("REQ-087 REQ-088 REQ-084 dogs walk, and people and drivers say what they think of the player", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  await start(page);

  // Every dog is on a leash of a few metres, beside somebody who walks.
  await expect
    .poll(async () => (await npc(page)).street.dogs.length, SLOW)
    .toBeGreaterThanOrEqual(3);
  const { street, states } = await npc(page);
  expect(new Set(street.dogs.map(({ breed }) => breed)).size).toBe(3);
  for (const { id, x, z } of street.dogs) {
    const walker = states.pedestrians.find((person) => person.id === id);
    expect(Math.hypot(x - (walker?.x ?? NaN), z - (walker?.z ?? NaN)), `dog ${id}`).toBeLessThan(6);
  }

  await test.step("somebody who was narrowly missed mutters about it", async () => {
    const tried = new Set<number>();
    let line: Heard | undefined;
    while (!line && tried.size < 8) {
      const { states, street } = await npc(page);
      const person = states.pedestrians.find((one) => one.state === "walk" && !tried.has(one.id));
      if (!person) break;
      tried.add(person.id);
      const { x, z, heading } = person;
      const from = [x + 9 * Math.sin(heading), z + 9 * Math.cos(heading)] as const;
      await teleport(page, ...from, heading + Math.PI, 40 / 3.6);
      line = await hears(page, "thought", lastTime(street), 8000);
    }
    expect(line?.line).toBeTruthy();
    const { incidents } = (await npc(page)).street;
    expect(incidents.some(({ kind, who }) => kind === "nearMiss" && who === line?.speaker)).toBe(
      true,
    );
  });

  await test.step("the driver of a hit car gets out, yells, and speaks of the dent", async () => {
    const { yell, id } = await crash(page);
    expect(yell.speaker).toBe(id);
    // The subtitle says it in English, and stands clear of everything else.
    await expect.poll(() => subtitle(page), { intervals: [50] }).not.toBe("");
    expect(await subtitle(page)).not.toBe(yell.line);
    const { bubbles } = (await npc(page)).street;
    expect(bubbles).toContain(yell.line);
    const all = "header, footer, #subtitle, #speedometer";
    const parts = await shownParts(page, all);
    expect(parts.map(({ name }) => name)).toContain("subtitle");
    expect(overlappingPairs(parts)).toEqual([]);
    const own = parts.filter(({ name }) => name === "subtitle");
    expect(outsideScreen(page, own)).toEqual([]);
    expect(inTheMiddle(page, own)).toEqual([]);

    const dent = await hears(page, "dent", yell.time, 60_000);
    expect(dent?.speaker).toBe(id);
    const driver = (await npc(page)).states.drivers.find((one) => one.id === id);
    expect(driver).toBeDefined();
    await draws(page, true);
    await goesOn(page);
    await page.screenshot({ path: info.outputPath("dent.png") });
    await draws(page, false);
  });

  await test.step("somebody who sees a hedge break turns to the player and scolds them", async () => {
    const tried = new Set<number>();
    let line: Heard | undefined;
    while (!line && tried.size < 6) {
      const { states, street } = await npc(page);
      // The nearest hedge that somebody looks at, with 6 m of free ground before it.
      const [spot] = states.pedestrians
        .filter(({ state }) => state === "walk")
        .flatMap((person) =>
          hedges.flatMap((hedge, ref) => {
            const [x, z] = pointOn(hedge, hedge.length / 2);
            const [dx, dz] = [x - person.x, z - person.z];
            const far = Math.hypot(dx, dz);
            const ahead = (dx * Math.sin(person.heading) + dz * Math.cos(person.heading)) / far;
            if (tried.has(ref) || far < 8 || far > 20 || ahead < 0.5) return [];
            const across = Math.atan2(hedge.b[0] - hedge.a[0], hedge.b[1] - hedge.a[1]);
            return [across + Math.PI / 2, across - Math.PI / 2].flatMap((heading) => {
              const at = (way: number) => ({
                x: x - way * Math.sin(heading),
                z: z - way * Math.cos(heading),
              });
              const free = [-3, -1, 1, 3, 5, 7, 9].every((way) => !insideFootprint(at(way)));
              return free ? [{ ref, far, heading, ...at(6) }] : [];
            });
          }),
        )
        .sort((a, b) => a.far - b.far);
      if (!spot) {
        await page.waitForTimeout(500);
        continue;
      }
      tried.add(spot.ref);
      await teleport(page, spot.x, spot.z, spot.heading, 30 / 3.6);
      line = await hears(page, "witness", lastTime(street), 8000);
    }
    expect(line?.line).toBeTruthy();
    const { incidents } = (await npc(page)).street;
    expect(incidents.some(({ kind, who }) => kind === "property" && who === line?.speaker)).toBe(
      true,
    );
  });

  const render = await page.evaluate(() => window.__game?.render);
  expect(render?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
});

test("REQ-088 CR-08 somebody who sees the pogo stick crush a hedge scolds the player", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  await drawsOnDemand(page);
  await page.goto("./?npc=1&teleport&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, SLOW);
  await page.waitForFunction(() => window.__game?.npc?.street, null, SLOW);
  const tried = new Set<number>();
  let line: Heard | undefined;
  while (!line && tried.size < 6) {
    const { states, street } = await npc(page);
    // The nearest hedge that somebody looks at.
    const [spot] = states.pedestrians
      .filter(({ state }) => state === "walk")
      .flatMap((person) =>
        hedges.flatMap((hedge, ref) => {
          const [x, z] = pointOn(hedge, hedge.length / 2);
          const [dx, dz] = [x - person.x, z - person.z];
          const far = Math.hypot(dx, dz);
          const ahead = (dx * Math.sin(person.heading) + dz * Math.cos(person.heading)) / far;
          const free = !tried.has(ref) && far > 8 && far < 20 && ahead > 0.5;
          return free && !insideFootprint({ x, z }) ? [{ ref, far, x, z }] : [];
        }),
      )
      .sort((a, b) => a.far - b.far);
    if (!spot) {
      await page.waitForTimeout(500);
      continue;
    }
    tried.add(spot.ref);
    await place(page, spot.x, spot.z, 0);
    await page.keyboard.press("KeyJ");
    line = await hears(page, "witness", lastTime(street), 8000);
    if (line) break;
    await page.keyboard.press("KeyJ");
  }
  expect(line?.line).toBeTruthy();
  await expect.poll(() => subtitle(page), { intervals: [50] }).not.toBe("");
  const { incidents } = (await npc(page)).street;
  expect(incidents.find(({ who }) => who === line?.speaker)).toMatchObject({
    ...{ kind: "property", what: "hedge", by: "foot" },
  });
  await draws(page, true);
  await goesOn(page);
  await page.screenshot({ path: info.outputPath("pogo_hedge.png") });
});

/** How the line of the driver who smokes sounded: the recording, without words, or not yet. */
const smokeLine = (page: Page) =>
  page.evaluate(() => window.__game?.audio.probe?.smokeLine ?? null);

test("REQ-088 CR-08 the driver who smokes talks without words when the recording is not there", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.route("**/sounds/driver-smoke.wav", (route) => route.abort());
  await start(page, "&smoke=1&mute=0");
  const { id, yell } = await crash(page);
  expect(await smokeLine(page)).toBeNull();
  const line = await hears(page, "smoke", yell.time, 60_000);
  expect(line).toMatchObject({ speaker: id, line: "erstmal eene rochn" });
  await expect.poll(() => smokeLine(page)).toBe("generated");
  await goesOn(page);
});

test("REQ-088 CR-08 the driver smokes first, in the recording and with an English subtitle", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  // The file is asked for once, when the game is ready.
  const ready: (boolean | undefined)[] = [];
  await page.route("**/sounds/driver-smoke.wav", async (route) => {
    ready.push(await page.evaluate(() => window.__ready));
    await route.continue();
  });
  await start(page, "&smoke=1&mute=0");
  await expect.poll(() => page.evaluate(() => window.__game?.loading), SLOW).toBe(0);
  const { id, yell } = await crash(page);
  const line = await hears(page, "smoke", yell.time, 60_000);
  expect(line).toMatchObject({ speaker: id, line: "erstmal eene rochn" });
  await expect.poll(() => subtitle(page), { intervals: [50] }).toBe("First things first: a smoke.");
  expect([await smokeLine(page), ready]).toEqual(["recording", [true]]);
  await expect.poll(async () => (await npc(page)).street.smoke, { timeout: 60_000 }).toBe(true);
  // The lighter clicks twice: the first time it does not burn.
  await expect
    .poll(() => page.evaluate(() => window.__game?.audio.lighters), { timeout: 60_000 })
    .toBe(2);
  const { drivers } = (await npc(page)).states;
  expect(drivers.find((one) => one.id === id)?.stage).toBe("smoke");
  await draws(page, true);
  await goesOn(page);
  await page.screenshot({ path: info.outputPath("smoke.png") });
});

test("REQ-084 the subtitle says where a driver is whom the camera does not see", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await start(page);
  const { id } = await crash(page);
  const driver = (await npc(page)).states.drivers.find((one) => one.id === id);
  const heading = await page.evaluate(() => window.__game?.car.heading);
  if (!driver || heading === undefined) throw new Error("nobody got out");
  const sign = page.locator("#subtitle").getByRole("img");
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  // The car stands 20 m behind the driver, and looks away from them.
  const at = [driver.x - 20 * sin, driver.z - 20 * cos] as const;
  await teleport(page, ...at, heading + Math.PI, 0);
  await expect.poll(() => subtitle(page), { intervals: [50] }).not.toBe("");
  await expect(sign).toHaveText(en.voice.behind);
  await expect(sign).toHaveAccessibleName(en.voice.behind);
  const parts = await shownParts(page, "header, footer, #subtitle, #speedometer, #key-hint");
  expect(parts.map(({ name }) => name)).toContain("subtitle");
  expect(overlappingPairs(parts)).toEqual([]);
  await draws(page, true);
  await page.screenshot({ path: info.outputPath("behind.png") });
});
