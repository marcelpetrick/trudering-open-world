// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-019: the game makes sound in the real page (production build). Every page here plays at
// ?volume=0 and Chromium runs with --mute-audio, so no test outputs audio. ?mute=0 lets the
// audio graph start under automation; without it an automated browser starts muted.
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { withoutPicture } from "./helpers/layout";
import { allLoaded } from "./helpers/simTime";
import { expect, test, type Page } from "./helpers/test";

type Audio = NonNullable<Window["__game"]>["audio"];
type Npc = NonNullable<NonNullable<Window["__game"]>["npc"]>;

async function open(page: Page, query: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`./${query}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

// These tests read the sound, the HUD and the game, not the 3D picture.
test.beforeEach(({ page }) => withoutPicture(page));

async function audio(page: Page): Promise<Audio> {
  const state = await page.evaluate(() => window.__game?.audio);
  if (!state) throw new Error("no audio in the test hook");
  return state;
}

const stored = (page: Page) =>
  page.evaluate(() => localStorage.getItem("trudering-open-world.muted"));

test("REQ-019 U mutes and unmutes, the HUD shows it, and the choice is kept", async ({ page }) => {
  // Two page loads with software WebGL.
  test.setTimeout(120_000);
  const errors = await open(page, "?volume=0");
  const label = page.locator("#sound");
  // An automated browser starts muted and opens no audio context.
  await expect(label).toHaveText("Muted (U)");
  expect(await audio(page)).toMatchObject({ muted: true, started: false, probe: undefined });

  await page.keyboard.press("KeyU");
  await expect(label).toHaveText("Sound on (U)");
  // The same key press is the user gesture that starts the audio.
  await expect.poll(async () => (await audio(page)).probe?.state).toBe("running");
  expect(await audio(page)).toMatchObject({ muted: false, started: true });
  expect(await stored(page)).toBe("0");

  await page.keyboard.press("KeyU");
  await expect(label).toHaveText("Muted (U)");
  expect((await audio(page)).muted).toBe(true);
  expect(await stored(page)).toBe("1");
  // Muted, the audio clock stops (no CPU use).
  await expect.poll(async () => (await audio(page)).probe?.state).toBe("suspended");

  // Sound on again, then a reload starts with the stored choice.
  await page.keyboard.press("KeyU");
  await expect(label).toHaveText("Sound on (U)");
  await expect.poll(async () => (await audio(page)).probe?.state).toBe("running");
  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await expect(label).toHaveText("Sound on (U)");
  expect(await audio(page)).toMatchObject({ muted: false, started: false });
  expect(errors).toEqual([]);
});

test("REQ-019 the first key press starts the audio; the engine follows the car", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await open(page, "?mute=0&volume=0");
  expect(await audio(page)).toMatchObject({ muted: false, started: false, probe: undefined });

  // F is the first key press: it starts the audio and gets into the car (engine start).
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await expect.poll(async () => (await audio(page)).probe?.state).toBe("running");
  // After the crank and the start flare the engine idles at 900 rpm: 30 Hz on four cylinders.
  await expect
    .poll(async () => (await audio(page)).probe?.engineLevel ?? 0, { timeout: 10_000 })
    .toBeGreaterThan(0.95);
  await expect
    .poll(async () => (await audio(page)).probe?.engineHz ?? 0, { timeout: 10_000 })
    .toBeLessThan(36);
  const idle = (await audio(page)).probe;
  expect(idle?.engineHz).toBeGreaterThan(25);

  // Full throttle: the pitch rises with the rpm and the wind with the speed.
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await audio(page)).probe?.engineHz ?? 0, { timeout: 15_000 })
    .toBeGreaterThan(60);
  await expect
    .poll(async () => (await audio(page)).probe?.windGain ?? 0, { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  await page.keyboard.up("KeyW");

  // Leaving the car stops the engine: its level falls to silence. The handbrake stops the car
  // first (S would turn into reverse at a standstill).
  await page.keyboard.down("Space");
  await expect
    .poll(async () => (await page.evaluate(() => window.__game?.car.speed)) ?? 1, {
      timeout: 30_000,
    })
    .toBe(0);
  await page.keyboard.up("Space");
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("walk");
  await expect
    .poll(async () => (await audio(page)).probe?.engineLevel ?? 1, { timeout: 10_000 })
    .toBeLessThan(0.01);
  expect(errors).toEqual([]);
});

test("REQ-042 the car plays the recorded engine once the files are there", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await open(page, "?mute=0&volume=0");
  await page.keyboard.press("KeyF");
  await expect
    .poll(async () => (await audio(page)).probe?.engine, { timeout: 30_000 })
    .toBe("recording");
  // The pedals, a gear shift and the handbrake run through the recordings without an error.
  await page.keyboard.down("KeyW");
  await expect
    .poll(() => page.evaluate(() => window.__game?.car.speed ?? 0), { timeout: 60_000 })
    .toBeGreaterThan(14);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("Space");
  await expect
    .poll(() => page.evaluate(() => window.__game?.car.speed ?? 1), { timeout: 30_000 })
    .toBe(0);
  await page.keyboard.up("Space");
  expect(errors).toEqual([]);
});

test("REQ-042 without the engine files the car keeps the generated engine", async ({ page }) => {
  test.setTimeout(120_000);
  let blocked = 0;
  await page.route("**/sounds/engine-*.wav", (route) => {
    blocked++;
    return route.abort();
  });
  const errors = await open(page, "?mute=0&volume=0");
  await page.keyboard.press("KeyF");
  await expect
    .poll(async () => (await audio(page)).probe?.engineLevel ?? 0, { timeout: 10_000 })
    .toBeGreaterThan(0.95);
  expect((await audio(page)).probe?.engine).toBe("generated");
  expect(blocked).toBe(6);
  // The browser itself reports each blocked file; the game reports nothing.
  expect(errors.filter((text) => !text.startsWith("Failed to load resource"))).toEqual([]);
});

test("REQ-042 each kind of engine has its own sound, and loads when the player first drives it", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const asked: string[] = [];
  page.on("request", (request) => {
    const file = /sounds\/((?:small|sports|diesel|bus)-.*)\.wav$/.exec(request.url())?.[1];
    if (file) asked.push(file);
  });
  const errors = await open(page, "?teleport&mute=0&volume=0");
  await allLoaded(page);
  await page.keyboard.press("KeyF");
  const kind = async () => (await audio(page)).probe?.engineKind;
  await expect.poll(kind, { timeout: 60_000 }).toBe("compact");
  expect(asked).toEqual([]);
  // The places in the list of src/cars/carShapes.ts: hatchback, saloon, van and taxi.
  for (const [type, wanted] of [
    ...([
      [0, "small"],
      [1, "sports"],
      [3, "diesel"],
      [7, "electric"],
    ] as const),
    ["police", "sports"] as const,
  ]) {
    await page.evaluate((next) => window.__game?.takeCar?.(next), type);
    await expect.poll(kind, { timeout: 60_000 }).toBe(wanted);
  }
  expect(asked.map((file) => file.split("-")[0])).toEqual([
    ...Array<string>(5).fill("small"),
    ...Array<string>(5).fill("sports"),
    ...Array<string>(4).fill("diesel"),
  ]);
  expect(errors).toEqual([]);
});

test("REQ-042 the vehicle of the last visit starts with its own engine", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript((key) => localStorage.setItem(key, "tank"), VEHICLE_STORAGE_KEY);
  const errors = await open(page, "?mute=0&volume=0");
  await page.keyboard.press("KeyF");
  await expect
    .poll(async () => (await audio(page)).probe?.engineKind, { timeout: 60_000 })
    .toBe("bus");
  expect(await page.evaluate(() => window.__game?.car.vehicle)).toBe("tank");
  expect(errors).toEqual([]);
});

test("REQ-019 walking makes one footstep per footfall, by the ground under the foot", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await open(page, "?mute=0&volume=0");
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await audio(page)).footsteps, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(3);
  await page.keyboard.up("KeyW");
  const state = await audio(page);
  expect(state.started).toBe(true);
  expect(["asphalt", "paving", "grass"]).toContain(state.lastSurface);
  // Standing still, the feet settle and then make no more steps. Waits count simulation
  // ticks (60 per second), as software WebGL can run behind the wall clock.
  const waitTicks = async (count: number) => {
    const from = (await page.evaluate(() => window.__game?.ticks)) ?? 0;
    await page.waitForFunction((end) => (window.__game?.ticks ?? 0) >= end, from + count, {
      timeout: 30_000,
    });
  };
  await waitTicks(120);
  const settled = (await audio(page)).footsteps;
  await waitTicks(60);
  expect((await audio(page)).footsteps).toBe(settled);
  expect(errors).toEqual([]);
});

const teleport = (page: Page, x: number, z: number, heading: number) =>
  page.evaluate(
    ({ x, z, heading }) =>
      (
        window as unknown as {
          __teleport: (w: "car", x: number, z: number, h: number) => void;
        }
      ).__teleport("car", x, z, heading),
    { x, z, heading },
  );

async function npc(page: Page): Promise<Npc> {
  const state = await page.evaluate(() => window.__game?.npc);
  if (!state) throw new Error("the NPC layer is off");
  return state;
}

test("REQ-019 REQ-028 REQ-078 a traffic car's honk reaches the sound, louder when near", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = await open(page, "?npc=1&teleport&mute=0&volume=0");
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await expect
    .poll(async () => (await npc(page)).states.cars.length, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(4);
  // Park 30 m ahead of a moving traffic car on its lane, as in npc_ai.spec.ts.
  const tried = new Set<number>();
  for (let attempt = 0; attempt < 6 && (await audio(page)).honks === 0; attempt++) {
    let target: Npc["states"]["cars"][number] | undefined;
    await expect
      .poll(
        async () => {
          target = (await npc(page)).states.cars.find(
            (car) => !tried.has(car.id) && car.speed > 3 && car.room > 90,
          );
          return target !== undefined;
        },
        { timeout: 30_000 },
      )
      .toBe(true);
    if (!target) break;
    tried.add(target.id);
    await teleport(
      page,
      target.x + 30 * Math.sin(target.heading),
      target.z + 30 * Math.cos(target.heading),
      target.heading,
    );
    await expect
      .poll(async () => (await audio(page)).honks, { timeout: 25_000 })
      .toBeGreaterThan(0)
      .catch(() => console.log(`car ${target?.id} did not honk; trying another`));
  }
  const state = await audio(page);
  expect(state.honks).toBeGreaterThan(0);
  const honks = (await npc(page)).events.filter((event) => event.kind === "honk");
  expect(honks.length).toBeGreaterThan(0);
  // REQ-078: each honk tells its reason, and the horns have been loaded with the sound.
  for (const { reason, pattern, variant, seconds } of honks) {
    expect(reason).toMatch(/^(blocked|green|sleeper|touched|nearMiss|oncoming|braking|cutIn)$/);
    expect(pattern).toMatch(/^(tap|double|normal|long)$/);
    expect(variant).toBeGreaterThanOrEqual(0);
    expect(seconds).toBeGreaterThanOrEqual(0.12);
    expect(seconds).toBeLessThanOrEqual(2.5);
  }
  const loaded = await page.evaluate(() =>
    performance.getEntriesByType("resource").some(({ name }) => name.includes("hornSound")),
  );
  expect(loaded).toBe(true);
  // The honking car stands close behind the player: near, so loud (1 up to 5 m, 5 / d beyond).
  expect(state.lastHonkGain).toBeGreaterThan(0.1);
  expect(state.lastHonkGain).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});
