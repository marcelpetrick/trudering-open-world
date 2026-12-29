// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: after a catch officers get out of the police car and beat the player up as in a cartoon.
// Then the player is free beside the vehicle.
import type { WebGLRenderer } from "three";
import { expect, test, type Page } from "./helpers/test";
import { POLICE } from "../../src/police/rules";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { drive, load, phase, police, startChase } from "./helpers/police";
import { TICKS_PER_SECOND, ticks, ticksPassed, allLoaded } from "./helpers/simTime";

interface Frame {
  readonly tick: number;
  readonly phase: string;
  readonly act: string | undefined;
  readonly shown: number;
  readonly figure: boolean;
  readonly mode: string;
  readonly calls: number;
  readonly triangles: number;
  readonly cars: number;
  readonly dots: number;
  readonly dial: boolean;
  /** The step of the last picture: a slow machine leaves out pictures, and the dial with them. */
  readonly drawn: number;
}

/** Notes every frame from now on, as the page draws it. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const frames: object[] = [];
    Object.assign(window, { arrestFrames: frames });
    const look = () => {
      const game = window.__game;
      if (!game?.police) return;
      const { phase, arrest, cars } = game.police;
      frames.push({
        tick: game.ticks,
        phase,
        act: arrest?.act,
        shown: arrest?.officers.filter(({ shown }) => shown).length ?? 0,
        figure: arrest?.figure.shown ?? false,
        mode: game.mode,
        calls: game.render.calls,
        triangles: game.render.triangles,
        cars: cars.length,
        dots: window.__minimap?.police.length ?? 0,
        dial: window.__speedometer?.shown ?? false,
        drawn: game.drawn.ticks,
      });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

const framesOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { arrestFrames: unknown }).arrestFrames as Frame[]);

/** Waits until this act of the scene runs, or a later one. */
const act = (page: Page, wanted: string) =>
  page.waitForFunction((wanted) => window.__game?.police?.arrest?.act === wanted, wanted, {
    timeout: 120_000,
  });

const places = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("window.__game is not set");
    const { mode, player, car, orbit, plane, options } = game;
    return {
      mode,
      player: { ...player },
      car: { x: car.x, z: car.z, vehicle: car.vehicle, health: car.health },
      yaw: orbit.yaw,
      flying: plane !== undefined,
      options: { ...options },
    };
  });

const between = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

/** Chooses the vehicle in its menu. */
async function choose(page: Page, name: string) {
  await page.keyboard.press("KeyG");
  await page.getByRole("dialog", { name: "Vehicles" }).getByRole("radio", { name }).click();
  await page.keyboard.press("KeyG");
}

/** Airplane, get in or out, pogo stick, picnic, repair, errand and moving. */
async function pressKeys(page: Page) {
  for (const key of ["KeyV", "KeyF", "KeyJ", "KeyP", "KeyR", "KeyE", "KeyW", "Space"]) {
    await page.keyboard.press(key);
  }
}

/** Without car damage the hits of a test leave no scratches, which have their own shader program. */
const withoutDamage = (page: Page) =>
  page.addInitScript(() => {
    localStorage.setItem("trudering-open-world.car-damage", "0");
  });

const programsOf = (page: Page) => page.evaluate(() => window.__game?.shaderPrograms);

/** The frames of the scene, checked for its length and for the budget of a frame. */
async function checkScene(page: Page) {
  const frames = await framesOf(page);
  const caught = frames.filter(({ phase }) => phase === "caught");
  const free = frames.find(({ phase }) => phase === "leaving");
  if (!caught[0] || !free) throw new Error("no scene");
  // One frame holds at most 30 steps on a slow machine.
  const length = (free.tick - caught[0].tick) / TICKS_PER_SECOND;
  expect(length).toBeGreaterThan(7);
  expect(length).toBeLessThanOrEqual(POLICE.sceneMost + 0.5);
  expect(Math.max(...frames.map(({ shown }) => shown))).toBeGreaterThanOrEqual(2);
  expect(Math.max(...frames.map(({ calls }) => calls))).toBeLessThanOrEqual(MAX_CALLS);
  expect(Math.max(...frames.map(({ triangles }) => triangles))).toBeLessThanOrEqual(MAX_TRIANGLES);
  return { frames, free };
}

test("REQ-061 two police cars come, officers beat up the driver, no key disturbs it, then the player is free beside the car", async ({
  page,
}) => {
  test.setTimeout(300_000);
  // Without a graphics card a picture of the usual size can take longer than the officers need.
  // Then none shows the beating, and nobody can tell whether the dial is in it.
  await page.setViewportSize({ width: 640, height: 360 });
  await withoutDamage(page);
  const errors = await load(page);
  await drive(page);
  // The dial comes with the next drawn picture.
  await page.waitForFunction(() => window.__speedometer?.shown === true, null, { timeout: 60_000 });
  await allLoaded(page);
  const programs = await programsOf(page);
  await watch(page);
  await startChase(page);
  await page.waitForFunction(() => window.__game?.police?.arrest !== undefined, null, {
    timeout: 180_000,
  });
  const before = await places(page);
  await pressKeys(page);
  // The vehicle menu opens, but the police keep the vehicle.
  await choose(page, "Tank");
  await ticksPassed(page, await ticks(page), 5);
  expect(await places(page)).toMatchObject({ mode: "car", car: before.car, flying: false });
  await phase(page, "leaving", 20);
  const after = await places(page);
  expect(after).toMatchObject({ mode: "walk", car: before.car, flying: false });
  expect(between(after.player, after.car)).toBeLessThan(3);

  const { frames } = await checkScene(page);
  const acts = [...new Set(frames.flatMap(({ act }) => act ?? []))];
  expect(acts).toEqual(["approach", "beat", "back"]);
  expect(frames.some(({ act, figure }) => act === "beat" && figure)).toBe(true);
  // REQ-064: the dial shows in the chase and covers nothing of the scene.
  expect(frames.some(({ phase, dial }) => phase === "chasing" && dial)).toBe(true);
  // Only pictures drawn since the catch count.
  const caughtAt = frames.find(({ phase }) => phase === "caught")?.tick ?? Infinity;
  const beaten = frames.filter(({ act, drawn }) => act === "beat" && drawn >= caughtAt);
  expect(beaten.length).toBeGreaterThan(0);
  expect(beaten.filter(({ dial }) => dial)).toEqual([]);
  // Two police cars, both on the map.
  expect(Math.max(...frames.map(({ cars }) => cars))).toBeGreaterThanOrEqual(2);
  expect(Math.max(...frames.map(({ dots }) => dots))).toBeGreaterThanOrEqual(2);
  // Officers, stars and cars were compiled while the game loaded.
  expect(await programsOf(page)).toBe(programs);
  // The player can get in again at once.
  await drive(page);
  expect(errors).toEqual([]);
});

test("REQ-061, REQ-075 at night the headlamps go out once the driver is out of the car", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 640, height: 360 });
  await withoutDamage(page);
  // three.js shows its renderer to this object, so the test reads what the graphics card gets.
  await page.addInitScript(() => {
    const tools = new EventTarget();
    tools.addEventListener("observe", (event) => {
      const { detail } = event as CustomEvent<{ isWebGLRenderer?: boolean }>;
      if (detail.isWebGLRenderer) Object.assign(window, { seenRenderer: detail });
    });
    Object.assign(window, { __THREE_DEVTOOLS__: tools });
  });
  const errors = await load(page, "&time=night");
  await drive(page);
  await allLoaded(page);
  /** Notes for each picture whether the driver is out, and how strong the headlamps are. */
  await page.evaluate(() => {
    const { seenRenderer } = window as unknown as { seenRenderer: WebGLRenderer };
    const gl = seenRenderer.getContext();
    const pictures: { out: boolean; strength: number }[] = [];
    Object.assign(window, { pictures });
    let last = -1;
    const look = () => {
      const game = window.__game;
      if (game && game.drawn.frames !== last) {
        last = game.drawn.frames;
        const strengths = (seenRenderer.info.programs ?? []).flatMap(({ program }) => {
          const place = gl.getUniformLocation(program as WebGLProgram, "lampLight[1]");
          return place
            ? [(gl.getUniform(program as WebGLProgram, place) as Float32Array)[3] ?? 0]
            : [];
        });
        const out = game.police?.arrest?.figure.shown ?? false;
        pictures.push({ out, strength: Math.max(...strengths) });
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await startChase(page);
  await act(page, "beat");
  await phase(page, "leaving", 20);
  const pictures = await page.evaluate(
    () =>
      (window as unknown as { pictures: unknown }).pictures as { out: boolean; strength: number }[],
  );
  const strengths = (out: boolean) =>
    pictures.filter((picture) => picture.out === out).map(({ strength }) => strength);
  expect(Math.max(...strengths(false))).toBeGreaterThan(10);
  expect(strengths(true).length).toBeGreaterThan(0);
  expect(Math.max(...strengths(true))).toBe(0);
  expect(errors).toEqual([]);
});

test("REQ-061 on foot the scene runs without a vehicle and the player stands where they were caught", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = await load(page);
  await drive(page);
  await startChase(page);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await places(page)).mode).toBe("walk");
  const start = await places(page);
  await watch(page);
  await act(page, "beat");
  await pressKeys(page);
  await page.keyboard.press("KeyF");
  await ticksPassed(page, await ticks(page), 5);
  const hobbies = await page.evaluate(() => ({
    pogo: window.__game?.pogo !== undefined,
    picnic: window.__game?.picnic.state,
  }));
  expect(hobbies).toEqual({ pogo: false, picnic: "idle" });
  expect(await places(page)).toMatchObject({ mode: "walk", car: start.car, flying: false });
  await phase(page, "leaving", 20);
  const after = await places(page);
  expect(after).toMatchObject({ mode: "walk", car: start.car });
  expect(between(after.player, start.player)).toBeLessThan(1);
  await checkScene(page);
  // The player walks again.
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => between((await places(page)).player, after.player), { timeout: 60_000 })
    .toBeGreaterThan(0.5);
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

for (const name of ["Buggy", "Tank"]) {
  test(`REQ-061 the driver of the ${name.toLowerCase()} gets out for the scene and stands beside it at the end`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await withoutDamage(page);
    const errors = await load(page);
    await drive(page);
    await choose(page, name);
    expect((await places(page)).car.vehicle).toBe(name.toLowerCase());
    // The new vehicle brings shader programs of its own.
    const { frames: drawn } = await page.evaluate(() => window.__game?.drawn ?? { frames: 0 });
    await page.waitForFunction((n) => (window.__game?.drawn.frames ?? 0) > n + 2, drawn);
    await allLoaded(page);
    const programs = await programsOf(page);
    await watch(page);
    await startChase(page);
    await act(page, "beat");
    await phase(page, "leaving", 20);
    const after = await places(page);
    expect(after.mode).toBe("walk");
    expect(between(after.player, after.car)).toBeLessThan(5);
    await checkScene(page);
    expect(await programsOf(page)).toBe(programs);
    await drive(page);
    expect(errors).toEqual([]);
  });
}

test("REQ-061 the scene goes on behind an open dialog, and clearing Arrest scene there ends it at once", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = await load(page);
  await drive(page);
  await startChase(page);
  await page.waitForFunction(() => window.__game?.police?.arrest !== undefined, null, {
    timeout: 180_000,
  });
  await page.keyboard.press("KeyO");
  const seconds = async () => (await police(page)).arrest?.seconds ?? 0;
  const opened = await seconds();
  await expect.poll(seconds, { timeout: 60_000 }).toBeGreaterThan(opened);
  await page.getByRole("checkbox", { name: "Arrest scene", exact: true }).click();
  await ticksPassed(page, await ticks(page), 2);
  expect((await police(page)).arrest).toBeUndefined();
  const { mode, player, car } = await places(page);
  expect(mode).toBe("walk");
  expect(between(player, car)).toBeLessThan(3);
  await page.keyboard.press("KeyO");
  await phase(page, "leaving", 10);
  await drive(page);
  expect(errors).toEqual([]);
});

test("REQ-061 when the vehicle explodes in the scene, the scene ends and the player is free", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = await load(page);
  await drive(page);
  await startChase(page);
  await act(page, "beat");
  // One hit in a second costs health, so the car takes several.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const car = window.__game?.car;
          if (!car) throw new Error("window.__game is not set");
          const [x, z] = [Math.sin(car.heading), Math.cos(car.heading)];
          const detail = {
            ...{ kind: "car", point: [car.x + 2 * x, car.z + 2 * z] },
            ...{ normal: [-x, -z], impactSpeed: 60 },
          };
          window.dispatchEvent(new CustomEvent("traffic-crash", { detail }));
          return car.wreck;
        }),
      { timeout: 60_000 },
    )
    .toBe(true);
  await ticksPassed(page, await ticks(page), 2);
  expect((await police(page)).arrest).toBeUndefined();
  expect((await places(page)).mode).toBe("walk");
  await phase(page, "leaving", 10);
  const { player } = await places(page);
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => between((await places(page)).player, player), { timeout: 60_000 })
    .toBeGreaterThan(0.5);
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

test("REQ-061 a page in the background stops the scene, and it goes on when the page is back", async ({
  page,
}) => {
  test.setTimeout(300_000);
  // The browser gives a hidden page no frames. Here the page holds them back itself.
  await page.addInitScript(() => {
    const next = window.requestAnimationFrame.bind(window);
    const held: FrameRequestCallback[] = [];
    let hidden = false;
    window.requestAnimationFrame = (frame) => (hidden ? held.push(frame) : next(frame));
    Object.assign(window, {
      hidePage(on: boolean) {
        hidden = on;
        if (!on) held.splice(0).forEach((frame) => next(frame));
      },
    });
  });
  const hidePage = (on: boolean) =>
    page.evaluate((on) => {
      (window as unknown as { hidePage: (on: boolean) => void }).hidePage(on);
      return window.__game?.ticks ?? 0;
    }, on);
  const errors = await load(page);
  await drive(page);
  await startChase(page);
  await act(page, "beat");
  await hidePage(true);
  // The frame that was asked for before still comes.
  await page.waitForTimeout(1000);
  const stopped = await ticks(page);
  await page.waitForTimeout(20_000);
  // Longer than the scene and its limit, but the game stood still.
  expect(await hidePage(false)).toBe(stopped);
  expect((await police(page)).phase).toBe("caught");
  await phase(page, "leaving", 20);
  const { mode, player, car } = await places(page);
  expect(mode).toBe("walk");
  expect(between(player, car)).toBeLessThan(3);
  expect(errors).toEqual([]);
});
