// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051: four hits start a police chase, a catch holds the car for 5 s, an escape ends it.
// REQ-052: with police chases off no chase starts, and turning them off ends a running one.
import { expect, test, type Page } from "./helpers/test";
import { CAR_WIDTH } from "../../src/car/spec";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { POLICE } from "../../src/police/rules";
import { MAX_CALLS } from "./helpers/budget";
import { outsideScreen, overlappingPairs, shownParts, withoutPicture } from "./helpers/layout";
import {
  carShows,
  drive,
  hitTraffic,
  load,
  phase,
  police,
  startChase,
  teleport,
  type Pose,
} from "./helpers/police";
import { TICKS_PER_SECOND, ticks, ticksPassed, allLoaded } from "./helpers/simTime";

const CHASE_TEXT = "Police: Please stop!";
const CAUGHT_TEXT = "Police: Stopped!";
const NO_CHASE = { phase: "idle", hits: 0, car: undefined, cars: [], arrest: undefined, siren: 0 };

/** Four objects of the shipped world: 3 m before the bumper of the car, driving at them. */
const RUNS: readonly (Pose & { readonly what: string })[] = [
  { what: "a street lamp", x: -76.17, z: -95.76, heading: 0 },
  { what: "a traffic sign", x: -337.97, z: 19.39, heading: Math.PI / 2 },
  { what: "a traffic light", x: 118.84, z: -274.74, heading: 0 },
  { what: "a parked car", x: -305.16, z: 104.67, heading: 0 },
];
/**
 * Open ground about 1 km from the start: the police car needs far more than 15 s to get there. The next
 * lane is more than 300 m away, so no other car of the chase appears near the player. It is 180 m
 * inside the edge of the map, which throws nobody back there (REQ-102).
 */
const FAR_AWAY: Pose = { x: -680, z: 740, heading: 0 };
/** A yard 47 m from the start: the police car waits on the street, so the chase goes on for 120 s. */
const YARD: Pose = { x: -42.4, z: -65.7, heading: 0 };
/** A lane where two traffic cars stand behind a stopped car after about 20 s. */
const BUSY_LANE: Pose = { x: -1059.66, z: 787.38, heading: -2.7095 };

/** What the queue test sees in the frames of a chase. */
interface ChaseSeen {
  calls: number;
  back?: number;
}

/** The sound on but at volume 0, for the siren: a muted siren has the level 0 at any time. */
const SOUND_ON = "&mute=0&volume=0";

/** Waits until the siren is heard, so that a level of 0 later means that it has stopped. */
const sirenSounds = (page: Page) =>
  expect.poll(async () => (await police(page)).siren, { timeout: 60_000 }).toBeGreaterThan(0);

const banner = (page: Page) => page.locator("#police-banner");

/** The siren that sounds now: the recording, the generated one, or none. */
const sirenVoice = (page: Page) => page.evaluate(() => window.__game?.audio.probe?.siren);
const SIREN_FILE = "**/sounds/police-siren.wav";

test("REQ-051 a lamp, a sign, a traffic light and a parked car start a chase with a police car, siren and banner", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page, SOUND_ON);
  expect(await police(page)).toEqual(NO_CHASE);
  await expect(banner(page)).toHaveText("");
  await drive(page);
  for (const [index, run] of RUNS.entries()) {
    expect(await police(page), run.what).toMatchObject({ phase: "idle", siren: 0 });
    // A crash counts after a second without contact.
    await ticksPassed(page, await ticks(page), 70);
    await teleport(page, run, 30);
    if (index < 3) {
      await expect.poll(async () => (await police(page)).hits, run.what).toBe(index + 1);
    }
  }
  await phase(page, "chasing", 5);
  // The four hits are used up.
  expect((await police(page)).hits).toBe(0);
  await expect(banner(page)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: CHASE_TEXT })).toBeVisible();
  await carShows(page);
  await sirenSounds(page);
  const { car } = await police(page);
  const player = await page.evaluate(() => window.__game?.car);
  if (!car || !player) throw new Error("no cars");
  const away = Math.hypot(car.x - player.x, car.z - player.z);
  expect(away).toBeGreaterThan(20);
  expect(away).toBeLessThanOrEqual(POLICE.spawnMax);
  await Promise.all([
    // The blue dot is where the police car is. The map changes only with a drawn frame, and a
    // machine without a graphics card can need more than 10 s for one, so the catch can be first.
    page.waitForFunction(() => (window.__minimap?.police.length ?? 0) > 0, null, {
      timeout: 120_000,
    }),
    // It drives to the player.
    phase(page, "caught", 60),
  ]);
  expect(await page.evaluate(() => window.__game?.render.calls ?? Infinity)).toBeLessThanOrEqual(
    MAX_CALLS,
  );
  expect(errors).toEqual([]);
});

test("REQ-051 without the arrest scene a catch holds the car for 5 s with a banner, then play goes on", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page, SOUND_ON, { arrestScene: false });
  await drive(page);
  // Without car damage the hits of this test leave no scratches, which have their own program.
  await page.keyboard.press("KeyO");
  await page.getByRole("checkbox", { name: "Car damage", exact: true }).click();
  await page.keyboard.press("KeyO");
  await allLoaded(page);
  // Every frame of the chase, seen from the page. It begins before the chase: on a slow machine the
  // catch can come before the next line of this test.
  await page.evaluate(() => {
    const frames: object[] = [];
    Object.assign(window, { chaseFrames: frames });
    const look = () => {
      const game = window.__game;
      if (!game?.police) return;
      const { x, z, speed } = game.car;
      const text = document.querySelector("#police-banner")?.textContent;
      const { phase, siren } = game.police;
      frames.push({ tick: game.ticks, phase, siren, text, x, z, speed });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await startChase(page);
  await allLoaded(page);
  const programs = await page.evaluate(() => window.__game?.shaderPrograms);
  expect(programs).toBeGreaterThan(5);
  await phase(page, "caught", 60);
  const { car } = await police(page);
  const at = await page.evaluate(() => window.__game?.car);
  if (!car || !at) throw new Error("no cars");
  expect(Math.hypot(car.x - at.x, car.z - at.z)).toBeLessThanOrEqual(POLICE.catchRange);
  await expect(banner(page)).toHaveText(CAUGHT_TEXT);
  // The gas pedal does nothing now.
  await page.keyboard.down("KeyS");
  await phase(page, "leaving", 10);
  await expect(banner(page)).toHaveText("");
  // Let go, the car obeys again.
  await expect
    .poll(() => page.evaluate(() => window.__game?.car.speed ?? 0), { timeout: 60_000 })
    .toBeLessThan(-1);
  await page.keyboard.up("KeyS");

  const frames = await page.evaluate(
    () =>
      (window as unknown as { chaseFrames: unknown }).chaseFrames as {
        tick: number;
        phase: string;
        siren: number;
        text: string;
        x: number;
        z: number;
        speed: number;
      }[],
  );
  const of = (name: string) => frames.filter((frame) => frame.phase === name);
  const [chasing, caught, leaving] = [of("chasing"), of("caught"), of("leaving")];
  const [first, free] = [caught[0], leaving[0]];
  if (!first || !free) throw new Error("no frames");
  // One frame holds at most 30 steps on a slow machine.
  expect(free.tick - first.tick).toBeGreaterThanOrEqual(270);
  expect(free.tick - first.tick).toBeLessThanOrEqual(330);
  expect(
    new Set(caught.map(({ x, z, speed, text }) => JSON.stringify([x, z, speed, text]))),
  ).toEqual(new Set([JSON.stringify([first.x, first.z, 0, CAUGHT_TEXT])]));
  expect(new Set(chasing.map(({ text }) => text))).toEqual(new Set([CHASE_TEXT]));
  // The siren sounds only during the chase.
  expect(Math.max(...chasing.map(({ siren }) => siren))).toBeGreaterThan(0);
  expect(Math.max(...[...caught, ...leaving].map(({ siren }) => siren))).toBe(0);
  // The police car was compiled while the game loaded: its first show makes no new program.
  expect(await page.evaluate(() => window.__game?.shaderPrograms)).toBe(programs);
  expect(errors).toEqual([]);
});

test("REQ-051 the police car is solid for the player's car and for the walker", async ({
  page,
}) => {
  test.setTimeout(240_000);
  // The arrest scene keeps the player from getting out.
  const errors = await load(page, "", { arrestScene: false });
  await drive(page);
  await startChase(page);
  await carShows(page);
  const walkerAway = () =>
    page.evaluate(() => {
      const game = window.__game;
      const car = game?.police?.car;
      if (!car) throw new Error("no police car");
      return Math.hypot(car.x - game.player.x, car.z - game.player.z);
    });
  /** Puts the player half a metre beside the middle of the police car. */
  const putInside = (who: "car" | "walker") =>
    page.evaluate((who) => {
      const car = window.__game?.police?.car;
      if (!car) throw new Error("no police car");
      const { __teleport: put } = window as unknown as {
        __teleport: (who: string, x: number, z: number, heading: number) => void;
      };
      const x = car.x + 0.5 * Math.cos(car.heading);
      const z = car.z - 0.5 * Math.sin(car.heading);
      put(who, x, z, car.heading);
      return { police: car, player: { x, z } };
    }, who);
  // The police car stands during the hold, so only the player's car can make room.
  await phase(page, "caught", 60);
  const before = await putInside("car");
  await ticksPassed(page, await ticks(page), 2);
  const after = await page.evaluate(() => {
    const game = window.__game;
    return { phase: game?.police?.phase, police: game?.police?.car, player: game?.car };
  });
  if (!after.police || !after.player) throw new Error("no cars");
  expect(after.phase).toBe("caught");
  const moved = (from: { x: number; z: number }, to: { x: number; z: number }) =>
    Math.hypot(to.x - from.x, to.z - from.z);
  expect(moved(before.police, after.police)).toBeLessThan(0.05);
  expect(moved(before.player, after.player)).toBeGreaterThan(CAR_WIDTH - 0.5 - 0.05);
  expect(moved(after.police, after.player)).toBeGreaterThan(CAR_WIDTH - 0.05);
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("walk");
  await putInside("walker");
  await ticksPassed(page, await ticks(page), 2);
  expect(await walkerAway()).toBeGreaterThan(CAR_WIDTH / 2);
  expect(errors).toEqual([]);
});

test("REQ-061 rammed police cars call others, until ten of them chase the player", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = await load(page, "&npc=1&checks=1", { arrestScene: false });
  await expect.poll(async () => (await police(page)).checks?.ready, { timeout: 60_000 }).toBe(true);
  const site = (await police(page)).checks?.sites[0];
  if (!site) throw new Error("no speed check");
  await drive(page);
  // The patrol car of a speed check opens behind the back of the player.
  const [sin, cos] = [Math.sin(site.heading), Math.cos(site.heading)];
  const back = { x: site.x - 80 * sin, z: site.z - 80 * cos, heading: site.heading + Math.PI };
  await teleport(page, back);
  await expect
    .poll(async () => (await police(page)).checks?.car, { timeout: 60_000 })
    .toBeDefined();
  const parked = (await police(page)).checks?.car;
  if (!parked) throw new Error("no patrol car");
  expect((await police(page)).incidents).toBeUndefined();

  // Every text of the banner, however short it shows on a slow machine.
  await page.evaluate(() => {
    const element = document.querySelector("#police-banner");
    if (!element) throw new Error("no banner");
    const texts: (string | null)[] = [];
    Object.assign(window, { texts });
    new MutationObserver(() => texts.push(element.textContent)).observe(element, {
      childList: true,
    });
  });
  // The real car runs into it at 30 km/h: the first incident, which starts the chase.
  const at = (gap: number) => ({
    x: parked.x - gap * Math.sin(parked.heading),
    z: parked.z - gap * Math.cos(parked.heading),
    heading: parked.heading,
  });
  await teleport(page, at(6), 30);
  await ticksPassed(page, await ticks(page), 60);
  expect(await police(page)).toMatchObject({ phase: "chasing", incidents: 1 });
  // Nobody gets to the player in this yard, so all of them come. The hook rams four more.
  await teleport(page, YARD);
  await carShows(page);
  await page.evaluate(() => {
    const seen = { most: 0, calls: 0 };
    Object.assign(window, { seen });
    const look = () => {
      const game = window.__game;
      const slots = game?.police?.slots?.filter((slot) => slot !== "empty").length ?? 0;
      seen.most = Math.max(seen.most, slots);
      if (slots === 10) seen.calls = Math.max(seen.calls, game?.render.calls ?? 0);
      if (game?.police?.phase === "chasing" && (game.police.wanted ?? 0) < 10) {
        game.police.slots
          ?.filter((slot) => slot === "car")
          .forEach((_, id) => game.police?.ram?.(id));
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await expect.poll(async () => (await police(page)).cars.length, { timeout: 180_000 }).toBe(10);
  expect(await police(page)).toMatchObject({ phase: "chasing", wanted: 10 });
  await ticksPassed(page, await ticks(page), 300);
  await page.screenshot({ path: test.info().outputPath("ten.png") });
  const { seen, texts } = await page.evaluate(() => {
    const noted = window as unknown as {
      seen: { most: number; calls: number };
      texts: readonly string[];
    };
    return { seen: noted.seen, texts: noted.texts };
  });
  expect(seen.most).toBe(10);
  expect(seen.calls).toBeGreaterThan(0);
  expect(seen.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(texts.slice(0, 2)).toEqual([CHASE_TEXT, "More police are on their way."]);
  expect(errors).toEqual([]);
});

test("REQ-082 the tank presses a police car flat, and the chase goes on with the others", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.addInitScript((key) => {
    localStorage.setItem(key, "tank");
  }, VEHICLE_STORAGE_KEY);
  const errors = await load(page, "&npc=1", { arrestScene: false });
  await drive(page);
  await startChase(page);
  await carShows(page);
  /** Puts the tank 9 m behind the nearest police car, at 36 km/h towards it. */
  await page.keyboard.down("KeyW");
  await expect
    .poll(
      async () => {
        await page.evaluate(() => {
          const police = window.__game?.police;
          if (police?.phase !== "chasing" || !police.car) return;
          if (window.__game?.npc?.states.wrecks.some(({ id }) => id < 0)) return;
          const { x, z, heading } = police.car;
          const { __teleport: put } = window as unknown as {
            __teleport: (who: "car", ...pose: readonly number[]) => void;
          };
          put("car", x - 9 * Math.sin(heading), z - 9 * Math.cos(heading), heading, 15);
        });
        const from = await ticks(page);
        await ticksPassed(page, from, 90);
        return page.evaluate(() =>
          (window.__game?.npc?.states.wrecks ?? [])
            .filter(({ id }) => id < 0)
            .some(({ height }) => height < 1.2),
        );
      },
      { timeout: 180_000 },
    )
    .toBe(true);
  await page.keyboard.up("KeyW");
  // The other cars go on, or the next one comes: the player is chased or caught.
  await expect
    .poll(async () => (await police(page)).cars.length, { timeout: 60_000 })
    .toBeGreaterThan(0);
  expect(["chasing", "caught"]).toContain((await police(page)).phase);
  expect(errors).toEqual([]);
});

/** What the test of the officer at a tank sees in the frames. */
interface TankSeen {
  readonly phases: string[];
  readonly states: string[];
  readonly texts: string[];
  readonly programs: number[];
}

test("REQ-095 an officer pulls the player out of a tank that stands, and one arrest scene follows", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.addInitScript((key) => {
    localStorage.setItem(key, "tank");
  }, VEHICLE_STORAGE_KEY);
  const errors = await load(page, "&npc=1");
  await drive(page);
  await allLoaded(page);
  await startChase(page);
  await page.evaluate(() => {
    const seen: TankSeen = { phases: [], states: [], texts: [], programs: [] };
    Object.assign(window, { seen });
    const note = <T>(list: T[], value: T | undefined) => {
      if (value !== undefined && list.at(-1) !== value) list.push(value);
    };
    const look = () => {
      const game = window.__game;
      note(seen.phases, game?.police?.phase);
      note(seen.states, game?.police?.tank);
      note(seen.texts, document.querySelector("#police-banner")?.textContent ?? "");
      if (game?.police?.tank) note(seen.programs, game.shaderPrograms);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.waitForFunction(() => window.__game?.police?.tank === "run", null, {
    timeout: 180_000,
  });
  await page.screenshot({ path: test.info().outputPath("run.png") });
  await phase(page, "caught", 20);
  // The figure comes out of the hatch, beside the officer.
  await page.waitForFunction(() => window.__game?.police?.arrest?.figure.shown === true, null, {
    timeout: 60_000,
  });
  await page.screenshot({ path: test.info().outputPath("pull.png") });
  await phase(page, "leaving", 60);
  const after = await page.evaluate(() => {
    const game = window.__game;
    const { seen } = window as unknown as { seen: TankSeen };
    if (!game) throw new Error("window.__game is not set");
    return { seen, mode: game.mode };
  });
  expect(after.seen.phases).toEqual(["chasing", "caught", "leaving"]);
  expect(after.seen.states).not.toContain("back");
  expect(after.seen.texts).toContain("An officer pulls you out of the tank.");
  // The officers were compiled while the game loaded.
  expect(new Set(after.seen.programs).size).toBe(1);
  expect(after.mode).toBe("walk");
  expect(errors).toEqual([]);
});

test("REQ-051 a chase ends in a catch although a queue stands between, and touches no car", async ({
  page,
}) => {
  test.setTimeout(360_000);
  const errors = await load(page, "&npc=1");
  await drive(page);
  await teleport(page, BUSY_LANE);
  // The player's car blocks its lane. The police car comes from behind, where two cars wait now.
  await page.waitForFunction(
    () => {
      const game = window.__game;
      if (!game?.npc) return false;
      const { x, z, heading } = game.car;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const waiting = game.npc.states.cars.filter((other) => {
        const [dx, dz] = [other.x - x, other.z - z];
        const back = -(dx * sin + dz * cos);
        const inLane = back > 3 && back < 25 && Math.abs(dx * cos - dz * sin) < 2;
        return inLane && other.speed < 0.1;
      });
      return waiting.length > 1;
    },
    null,
    { timeout: 150_000 },
  );
  await startChase(page);
  // Every frame of the chase: the draw calls, and how far behind the player the police car started.
  await page.evaluate(() => {
    const seen: ChaseSeen = { calls: 0 };
    Object.assign(window, { chaseSeen: seen });
    const look = () => {
      const game = window.__game;
      const police = game?.police?.car;
      if (game && police) {
        const { x, z, heading } = game.car;
        const [dx, dz] = [police.x - x, police.z - z];
        seen.back ??= -(dx * Math.sin(heading) + dz * Math.cos(heading));
        seen.calls = Math.max(seen.calls, game.render.calls);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await phase(page, "caught", 60);
  // The game measures the gap in every fixed step, also between two drawn frames.
  const { gap } = await police(page);
  expect(gap).toBeGreaterThan(-0.05);
  // A traffic car was close: the police car had to get past it.
  expect(gap).toBeLessThan(5);
  const { calls, back } = await page.evaluate(
    () => (window as unknown as { chaseSeen: ChaseSeen }).chaseSeen,
  );
  // It started behind the queue.
  expect(back).toBeGreaterThan(25);
  expect(calls).toBeGreaterThan(0);
  expect(calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(errors).toEqual([]);
});

test("REQ-051 a player who is far away for 15 s escapes and the police car goes", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page, SOUND_ON);
  await drive(page);
  await startChase(page);
  await carShows(page);
  await sirenSounds(page);
  await teleport(page, FAR_AWAY);
  const start = await ticks(page);
  await page.waitForFunction(() => window.__game?.police?.phase !== "chasing", null, {
    timeout: 120_000,
  });
  const took = (await ticks(page)) - start;
  const { car, edge } = await page.evaluate(() => {
    const { car, edge } = window.__game ?? {};
    return { car: { x: car?.x, z: car?.z }, edge };
  });
  expect(car).toEqual({ x: FAR_AWAY.x, z: FAR_AWAY.z });
  expect(edge?.throws ?? 0).toBe(0);
  expect(took).toBeGreaterThanOrEqual(POLICE.escapeTime * TICKS_PER_SECOND - 30);
  expect(took).toBeLessThan(POLICE.escapeTime * TICKS_PER_SECOND + 180);
  await phase(page, "idle", 5);
  expect(await police(page)).toMatchObject({ phase: "idle", hits: 0, siren: 0 });
  expect((await police(page)).car).toBeUndefined();
  await expect(banner(page)).toHaveText("");
  expect(errors).toEqual([]);
});

test("REQ-052 with police chases off no chase starts, and turning them off ends a running one", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page, SOUND_ON);
  const box = page.getByRole("checkbox", { name: "Police chases", exact: true });
  const toggle = async () => {
    await page.keyboard.press("KeyO");
    await box.click();
    await page.keyboard.press("KeyO");
    await expect(box).toBeHidden();
  };
  await drive(page);
  await toggle();
  for (const id of [1, 2, 3, 4, 5]) await hitTraffic(page, id);
  await ticksPassed(page, await ticks(page), 30);
  expect(await police(page)).toEqual(NO_CHASE);

  // On again: a crash without a car id does not count, four different cars do.
  await toggle();
  for (let i = 0; i < 5; i++) await hitTraffic(page);
  // The same car counts once.
  await hitTraffic(page, 7);
  await hitTraffic(page, 7);
  expect(await police(page)).toMatchObject({ phase: "idle", hits: 1 });
  for (const id of [8, 9, 10]) await hitTraffic(page, id);
  expect((await police(page)).phase).toBe("chasing");
  await carShows(page);
  await sirenSounds(page);
  await page.keyboard.press("KeyO");
  await expect(box).toBeChecked();
  await box.click();
  // At once: the dialog is still open.
  await ticksPassed(page, await ticks(page), 1);
  expect(await police(page)).toEqual(NO_CHASE);
  await expect(banner(page)).toHaveText("");
  // The map changes only with a drawn frame.
  await expect.poll(() => page.evaluate(() => window.__minimap?.police)).toEqual([]);
  expect(errors).toEqual([]);
});

test("REQ-051 the siren follows the distance, sounds on foot too, and U silences it", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const file = page.waitForResponse(SIREN_FILE);
  const errors = await load(page, SOUND_ON);
  expect((await file).status()).toBe(200);
  await drive(page);
  await expect
    .poll(() => page.evaluate(() => window.__game?.audio.probe?.state), { timeout: 60_000 })
    .toBe("running");
  const siren = async () => (await police(page)).siren;
  await startChase(page);
  await carShows(page);
  const far = await expect.poll(siren, { timeout: 60_000 }).toBeGreaterThan(0).then(siren);
  await page.keyboard.press("KeyU");
  await expect.poll(siren).toBe(0);
  expect((await police(page)).phase).toBe("chasing");
  await page.keyboard.press("KeyU");
  await expect.poll(siren, { timeout: 60_000 }).toBeGreaterThan(far);
  // The browser has decoded the recording, and it plays.
  expect(await sirenVoice(page)).toBe("recording");
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("walk");
  const { phase: now, siren: level } = await police(page);
  // Getting out next to the police car is a catch, and then the siren stops.
  expect([now, level > 0]).toEqual([now, now === "chasing"]);
  expect(errors).toEqual([]);
});

test("REQ-051 the generated siren sounds when the recording cannot be decoded", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.route(SIREN_FILE, (route) => route.fulfill({ status: 200, body: "not a sound" }));
  const file = page.waitForResponse(SIREN_FILE);
  const errors = await load(page, SOUND_ON);
  await file;
  await drive(page);
  await expect
    .poll(() => page.evaluate(() => window.__game?.audio.probe?.state), { timeout: 60_000 })
    .toBe("running");
  expect(await sirenVoice(page)).toBeUndefined();
  await startChase(page);
  await expect.poll(() => sirenVoice(page), { timeout: 60_000 }).toBe("generated");
  expect((await police(page)).siren).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

/** On a touch screen the map and the errand stand in the HUD box. */
const IN_HUD_BOX: readonly string[] = ["header / minimap", "header / mission"];

/**
 * The banner lies on the screen, clear of the touch buttons, the HUD texts, the errand and the map.
 * All boxes are of one moment: the button of an errand (REQ-050) goes when the car leaves the start.
 */
async function expectBannerClear(page: Page, text: string, label: string, inBox = IN_HUD_BOX) {
  const look = async () => {
    const parts = await shownParts(
      page,
      "#police-banner, header, footer, #minimap, #mission, .touch-controls :is(button, summary)",
    );
    return {
      text: parts.find(({ name }) => name === "police-banner")?.text,
      pairs: overlappingPairs(parts).filter((pair) => !inBox.includes(pair)),
      outside: outsideScreen(page, parts),
    };
  };
  // The buttons follow a new screen size, or a button that goes, within a frame.
  await expect
    .poll(look, { message: label, timeout: 60_000 })
    .toEqual({ text, pairs: [], outside: [] });
}

test("REQ-051 in a desktop window of 600 to 1080 px height the banner covers no HUD box, no errand and no map", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await withoutPicture(page);
  const errors = await load(page);
  // A running errand stays in the car, so its box shows at every size.
  const errand = () => page.evaluate(() => window.__game?.missions?.phase);
  await expect.poll(errand, { timeout: 60_000 }).toBe("offered");
  await page.keyboard.press("KeyE");
  await expect.poll(errand, { timeout: 60_000 }).toBe("running");
  await drive(page);
  for (const selector of ["#mission", "#minimap"]) {
    await expect(page.locator(selector)).toBeVisible();
  }
  // Only the place of the banner counts here, so it gets its text without a chase.
  await banner(page).evaluate((element, text) => (element.textContent = text), CHASE_TEXT);
  for (const width of [800, 900, 1024, 1280, 1920]) {
    for (const height of [600, 660, 720, 900, 1080]) {
      await page.setViewportSize({ width, height });
      await expectBannerClear(page, CHASE_TEXT, `${width} x ${height}`, []);
    }
  }
  expect(errors).toEqual([]);
});

test.describe("a tablet", () => {
  test.use({ viewport: { width: 834, height: 1194 }, hasTouch: true, isMobile: true });

  test("REQ-051 the banner covers no button, no HUD text and no map on a touch screen of 600 px height and more", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await withoutPicture(page);
    const errors = await load(page);
    await page.getByRole("button", { name: "Get in the car" }).tap();
    await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
    await banner(page).evaluate((element, text) => (element.textContent = text), CHASE_TEXT);
    const map = page.getByRole("button", { name: "Map", exact: true });
    for (const open of [false, true]) {
      if (open) await map.tap();
      await expect(map).toHaveAttribute("aria-pressed", String(open));
      for (const [width, height] of [
        [1024, 600],
        [1024, 768],
        [1194, 834],
        [1366, 1024],
        [768, 1024],
        [834, 1194],
      ] as const) {
        await page.setViewportSize({ width, height });
        const label = `${width} x ${height}, map ${open ? "open" : "closed"}`;
        await expectBannerClear(page, CHASE_TEXT, label);
      }
    }
    expect(errors).toEqual([]);
  });
});

test.describe("a phone", () => {
  test.use({
    viewport: { width: 640, height: 320 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });

  test("REQ-051 the banner covers no button, no HUD text and no map", async ({ page }) => {
    test.setTimeout(240_000);
    await withoutPicture(page);
    const errors = await load(page);
    await page.getByRole("button", { name: "Get in the car" }).tap();
    await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
    const street = await page.evaluate(() => window.__game?.car);
    if (!street) throw new Error("window.__game is not set");
    // A slow machine needs longer for all the screen sizes than the police car to the street.
    await teleport(page, YARD);
    await startChase(page);
    // The offer of the errand ends here. Its button was there before, so the buttons change now.
    await expect(page.locator('[data-touch-button="errand"]')).toBeHidden({ timeout: 60_000 });
    const map = page.getByRole("button", { name: "Map", exact: true });
    for (const open of [false, true]) {
      if (open) await map.tap();
      await expect(map).toHaveAttribute("aria-pressed", String(open));
      for (const [width, height] of [
        [640, 320],
        [667, 375],
        [750, 340],
        [360, 640],
        [390, 844],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
        const label = `${width} x ${height}, map ${open ? "open" : "closed"}`;
        await expectBannerClear(page, CHASE_TEXT, label);
      }
    }
    await page.setViewportSize({ width: 640, height: 320 });
    await teleport(page, street);
    await phase(page, "caught", 60);
    await expectBannerClear(page, CAUGHT_TEXT, "caught");
    await page.screenshot({ path: test.info().outputPath("police-phone.png") });
    // REQ-061: after the scene the player stands beside the car, and its button is there again.
    await phase(page, "leaving", 20);
    await page.getByRole("button", { name: "Get in the car" }).tap();
    await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
    expect(errors).toEqual([]);
  });
});
