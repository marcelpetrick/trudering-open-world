// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051: four hits start a police chase, a catch holds the car for 5 s, an escape ends it.
// REQ-052: with police chases off no chase starts, and turning them off ends a running one.
import { expect, test, type Page } from "@playwright/test";
import { CAR_WIDTH } from "../../src/car/spec";
import { POLICE } from "../../src/police/rules";
import { MAX_CALLS } from "./helpers/budget";
import { outsideScreen, overlappingPairs, shownParts } from "./helpers/layout";
import { TICKS_PER_SECOND, ticks, ticksPassed } from "./helpers/simTime";

const CHASE_TEXT = "Polizei: Bitte anhalten!";
const CAUGHT_TEXT = "Polizei: Angehalten!";

interface Pose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/** Four objects of the shipped world: 3 m before the bumper of the car, driving at them. */
const RUNS: readonly (Pose & { readonly what: string })[] = [
  { what: "a street lamp", x: -76.17, z: -95.76, heading: 0 },
  { what: "a traffic sign", x: -337.97, z: 19.39, heading: Math.PI / 2 },
  { what: "a traffic light", x: 118.84, z: -274.74, heading: 0 },
  { what: "a parked car", x: -305.16, z: 104.67, heading: 0 },
];
/** A street about 1 km from the start: the police car needs far more than 15 s to get there. */
const FAR_STREET: Pose = { x: 1085, z: -700, heading: 0 };
/** A yard 47 m from the start: the police car waits on the street, so the chase goes on for 120 s. */
const YARD: Pose = { x: -42.4, z: -65.7, heading: 0 };

/** The sound on but at volume 0, for the siren: a muted siren has the level 0 at any time. */
const SOUND_ON = "&mute=0&volume=0";

async function load(page: Page, search = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`./?teleport${search}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

const police = (page: Page) =>
  page.evaluate(() => {
    const state = window.__game?.police;
    if (!state) throw new Error("no police in the test hook");
    return state;
  });

/** Waits until the siren is heard, so that a level of 0 later means that it has stopped. */
const sirenSounds = (page: Page) =>
  expect.poll(async () => (await police(page)).siren, { timeout: 60_000 }).toBeGreaterThan(0);

const banner = (page: Page) => page.locator("#police-banner");

/** The siren that sounds now: the recording, the generated one, or none. */
const sirenVoice = (page: Page) => page.evaluate(() => window.__game?.audio.probe?.siren);
const SIREN_FILE = "**/sounds/police-siren.wav";

async function drive(page: Page) {
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
}

const teleport = (page: Page, { x, z, heading }: Pose, kmh = 0) =>
  page.evaluate(
    ([x, z, heading, speed]) => {
      const { __teleport: put } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      put("car", x, z, heading, speed);
    },
    [x, z, heading, kmh / 3.6] as const,
  );

/** Reports a crash with a traffic car, as the traffic does it. Without `id` it does not count. */
const hitTraffic = (page: Page, id?: number) =>
  page.evaluate((id) => {
    const car = window.__game?.car;
    if (!car) throw new Error("window.__game is not set");
    const ahead = [Math.sin(car.heading), Math.cos(car.heading)] as const;
    window.dispatchEvent(
      new CustomEvent("traffic-crash", {
        detail: {
          kind: "car",
          point: [car.x + 2.05 * ahead[0], car.z + 2.05 * ahead[1]],
          normal: [-ahead[0], -ahead[1]],
          impactSpeed: 6 / 3.6,
          ...(id !== undefined && { id }),
        },
      }),
    );
  }, id);

/**
 * Puts the player's car 24 m ahead of a driving traffic car, until one stops behind it. Waiting
 * for a car to come along by itself takes minutes on a slow machine.
 */
async function standInTraffic(page: Page) {
  const stopped = () =>
    page.evaluate(() => {
      const game = window.__game;
      if (!game?.npc) return false;
      const { x, z, heading } = game.car;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      return game.npc.states.cars.some((car) => {
        const [dx, dz] = [car.x - x, car.z - z];
        const behind = -(dx * sin + dz * cos);
        return car.speed < 0.5 && behind > 5 && behind < 30 && Math.abs(dx * cos - dz * sin) < 3;
      });
    });
  for (let turn = 0; turn < 8; turn++) {
    await page.waitForFunction(() => window.__game?.npc?.states.cars.some((car) => car.speed > 4));
    const place = await page.evaluate((turn) => {
      const cars = window.__game?.npc?.states.cars.filter((car) => car.speed > 4) ?? [];
      const car = cars[turn % cars.length];
      if (!car) throw new Error("no traffic car drives");
      const { x, z, heading } = car;
      return { x: x + 24 * Math.sin(heading), z: z + 24 * Math.cos(heading), heading };
    }, turn);
    await teleport(page, place);
    for (let half = 0; half < 20; half++) {
      await ticksPassed(page, await ticks(page), TICKS_PER_SECOND / 2);
      if (await stopped()) return;
    }
  }
  throw new Error("no traffic car stopped behind the player");
}

async function startChase(page: Page) {
  for (const id of [101, 102, 103, 104]) await hitTraffic(page, id);
  expect((await police(page)).phase).toBe("chasing");
}

/** Waits for a state of the chase, at most `seconds` of game time. */
async function phase(page: Page, wanted: string, seconds: number) {
  const until = (await ticks(page)) + seconds * TICKS_PER_SECOND;
  await page.waitForFunction(
    ([wanted, until]) =>
      window.__game?.police?.phase === wanted || (window.__game?.ticks ?? 0) > until,
    [wanted, until] as const,
    { timeout: 120_000 },
  );
  expect((await police(page)).phase).toBe(wanted);
}

/** Waits until the police car is on the road. */
async function carShows(page: Page) {
  // It shows with a drawn frame, see the blue dot below.
  await page.waitForFunction(() => window.__game?.police?.car !== undefined, null, {
    timeout: 120_000,
  });
}

test("REQ-051 a lamp, a sign, a traffic light and a parked car start a chase with a police car, siren and banner", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page, SOUND_ON);
  expect(await police(page)).toEqual({ phase: "idle", hits: 0, car: undefined, siren: 0 });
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
    page.waitForFunction(() => window.__minimap?.police !== undefined, null, { timeout: 120_000 }),
    // It drives to the player.
    phase(page, "caught", 60),
  ]);
  expect(await page.evaluate(() => window.__game?.render.calls ?? Infinity)).toBeLessThanOrEqual(
    MAX_CALLS,
  );
  expect(errors).toEqual([]);
});

test("REQ-051 a catch holds the car for 5 s with a banner, then play goes on", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await load(page, SOUND_ON);
  await drive(page);
  // Without car damage the hits of this test leave no scratches, which have their own program.
  await page.keyboard.press("KeyO");
  await page.getByRole("checkbox", { name: "Car damage", exact: true }).click();
  await page.keyboard.press("KeyO");
  await startChase(page);
  const programs = await page.evaluate(() => window.__game?.shaderPrograms);
  expect(programs).toBeGreaterThan(5);
  // Every frame of the chase, seen from the page.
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
  const errors = await load(page);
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

test("REQ-051 a police car gets close through the traffic and drives through no car", async ({
  page,
}) => {
  test.setTimeout(360_000);
  const errors = await load(page, "&npc=1");
  await drive(page);
  // The police car comes from behind. A car that stands in the lane there is in its way.
  await standInTraffic(page);
  await startChase(page);
  const start = await ticks(page);
  // Every frame of the chase: the way left to the player, and the draw calls.
  await page.evaluate(() => {
    const seen = { nearest: Infinity, calls: 0 };
    Object.assign(window, { chaseSeen: seen });
    const look = () => {
      const game = window.__game;
      const car = game?.police?.car;
      if (car) {
        seen.nearest = Math.min(seen.nearest, Math.hypot(car.x - game.car.x, car.z - game.car.z));
        seen.calls = Math.max(seen.calls, game.render.calls);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const seen = () =>
    page.evaluate(
      () => (window as unknown as { chaseSeen: { nearest: number; calls: number } }).chaseSeen,
    );
  // It appears at least spawnMin away. A queue behind the player can keep it from the last metres.
  await expect
    .poll(async () => (await seen()).nearest, { timeout: 120_000 })
    .toBeLessThan(POLICE.spawnMin / 2);
  // Without a car in its way it needs 8 s for the whole way to the player.
  await page.waitForFunction(
    (until) => window.__game?.police?.phase !== "chasing" || window.__game.ticks >= until,
    start + 15 * TICKS_PER_SECOND,
    { timeout: 120_000 },
  );
  // The game measures the gap in every fixed step, also between two drawn frames.
  const { gap } = await police(page);
  expect(gap).toBeGreaterThan(-0.05);
  // A traffic car was close: the police car had to get past it or wait behind it.
  expect(gap).toBeLessThan(5);
  const { calls } = await seen();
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
  await teleport(page, FAR_STREET);
  const start = await ticks(page);
  await page.waitForFunction(() => window.__game?.police?.phase !== "chasing", null, {
    timeout: 120_000,
  });
  const took = (await ticks(page)) - start;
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
  expect(await police(page)).toEqual({ phase: "idle", hits: 0, car: undefined, siren: 0 });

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
  expect(await police(page)).toEqual({ phase: "idle", hits: 0, car: undefined, siren: 0 });
  await expect(banner(page)).toHaveText("");
  expect((await page.evaluate(() => window.__minimap))?.police).toBeUndefined();
  expect(errors).toEqual([]);
});

test("REQ-051 the siren follows the distance, sounds on foot too, and M silences it", async ({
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
  await page.keyboard.press("KeyM");
  await expect.poll(siren).toBe(0);
  expect((await police(page)).phase).toBe("chasing");
  await page.keyboard.press("KeyM");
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

/**
 * The banner lies on the screen, clear of the touch buttons, the HUD texts and the map. All boxes
 * are of one moment: the button of an errand (REQ-050) goes when the car leaves the start.
 */
async function expectBannerClear(page: Page, text: string, label: string) {
  const look = async () => {
    const parts = await shownParts(
      page,
      "#police-banner, header, footer, #minimap, .touch-controls :is(button, summary)",
    );
    return {
      text: parts.find(({ name }) => name === "police-banner")?.text,
      // On a touch screen the map stands in the header.
      pairs: overlappingPairs(parts).filter((pair) => pair !== "header / minimap"),
      outside: outsideScreen(page, parts),
    };
  };
  // The buttons follow a new screen size, or a button that goes, within a frame.
  await expect
    .poll(look, { message: label, timeout: 60_000 })
    .toEqual({ text, pairs: [], outside: [] });
}

test.describe("a phone", () => {
  test.use({
    viewport: { width: 640, height: 320 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });

  test("REQ-051 the banner covers no button, no HUD text and no map", async ({ page }) => {
    test.setTimeout(240_000);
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
    expect(errors).toEqual([]);
  });
});
