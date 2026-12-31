// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, REQ-106: the race of two people at one keyboard, with real keys: the start, two cars at once,
// a ram and a wreck, another car, the pause, and a whole race with names and best times.
import type { Camera, Object3D, Vector3, WebGLRenderer } from "three";
import { test, type Page } from "./helpers/test";
import {
  apart,
  beforeGate,
  BLUE,
  expect,
  GATES,
  phase,
  race,
  RED,
  throughAll,
} from "./helpers/race2";
import { toGrid, toStart } from "./helpers/race2";
import { drawsOnDemand } from "./helpers/guard";
import { drawnSince, ticks, ticksPassed } from "./helpers/simTime";
import { apart as between, EAST, put } from "./helpers/street";
import { GARAGE, HOUSE, placeAt, TANK_OUT } from "../../src/city/garage/site";

test.use({ viewport: { width: 960, height: 640 } });
test.beforeEach(() => {
  test.setTimeout(400_000);
});

/** What the page says in one half. */
const half = (page: Page, name: "Red" | "Blue") =>
  page.getByRole("group", { name: `Race of ${name}` });
const car = async (page: Page, racer: number) => {
  const found = (await race(page)).cars[racer];
  if (!found) throw new Error("no such racer");
  return found;
};
const steps = async (page: Page, count: number) => ticksPassed(page, await ticks(page), count);

test("REQ-104 blue starts, the countdown holds both, and both drive at once and apart", async ({
  page,
}) => {
  await toGrid(page);
  await expect(page.getByRole("heading", { name: "City race for two" })).toBeVisible();
  const grid = (await race(page)).cars;
  expect(grid.map(({ vehicle, health, seat }) => [vehicle, health, seat])).toEqual([
    ["hatchback", 100, "car"],
    ["hatchback", 100, "car"],
  ]);

  // The page itself looks at each picture of the countdown: nobody moves before START.
  const held = page.evaluate(async () => {
    const { twoPlayers } = window.__game ?? {};
    const cars = () => twoPlayers?.cars ?? [];
    const from = cars();
    const words = new Set<string>();
    let moved = 0;
    while (twoPlayers?.phase !== "running") {
      cars().forEach(({ x, z }, at) => {
        moved = Math.max(moved, Math.hypot(x - (from[at]?.x ?? 0), z - (from[at]?.z ?? 0)));
      });
      words.add(document.querySelector(".race-half.blue .race-word")?.textContent ?? "");
      await new Promise(requestAnimationFrame);
    }
    return { moved, words: [...words].filter(Boolean).join() };
  });
  // A long press of Enter by blue starts the race for both.
  await page.keyboard.down("Enter");
  await phase(page, "countdown");
  await page.keyboard.up("Enter");
  // Red forwards, blue backwards.
  await page.keyboard.down("KeyW");
  await page.keyboard.down("ArrowDown");
  const { moved, words } = await held;
  expect(moved).toBe(0);
  // On a slow machine too: the countdown waits for the pictures.
  expect(words).toBe("5,4,3,2,1");

  // The keys that are down count from START on.
  await phase(page, "running");
  await expect.poll(async () => (await car(page, RED)).speed).toBeGreaterThan(5);
  await expect.poll(async () => (await car(page, BLUE)).speed).toBeLessThan(-2);
  // Red has crossed the line, blue has not.
  await expect.poll(async () => (await race(page)).racers.map(({ next }) => next)).toEqual([1, 0]);
  await expect(half(page, "Red")).toContainText("Checkpoint 1/5");
  await expect(half(page, "Blue")).toContainText("Start line");
  expect(await page.evaluate(() => scrollY)).toBe(0);

  // Esc stops everything for both, and goes on with the keys that are down.
  await page.keyboard.press("Escape");
  await phase(page, "paused");
  await expect(half(page, "Red")).toContainText("Paused");
  await expect(half(page, "Blue")).toContainText("Paused");
  const still = await race(page);
  await page.waitForTimeout(500);
  expect(await race(page)).toEqual(still);
  await page.keyboard.press("Escape");
  await phase(page, "running");
  await expect.poll(async () => (await race(page)).seconds).toBeGreaterThan(still.seconds + 0.5);

  // The checkpoint counts from the other side and on the sidewalk too, and only for who crosses it.
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ArrowDown");
  await beforeGate(page, RED, 1, { metres: 4, speed: 12, turned: true, left: 3.7 });
  await expect.poll(async () => (await race(page)).racers.map(({ next }) => next)).toEqual([2, 0]);
});

test("REQ-104 a ram damages both, and after a wreck another car or a bicycle goes on", async ({
  page,
}) => {
  await toStart(page, "&npc=1");
  await expect
    .poll(() => page.evaluate(() => window.__game?.loading), { timeout: 240_000 })
    .toBe(0);
  await beforeGate(page, BLUE, 0, { metres: -14 });
  const stood = await car(page, BLUE);
  await beforeGate(page, RED, 0, { metres: -4, speed: 22, health: 8 });
  await expect.poll(async () => (await car(page, RED)).wreck).toBe(true);
  const hit = await car(page, BLUE);
  expect(hit.health).toBeLessThan(100);
  // The ram pushes the car of blue.
  await expect.poll(async () => apart(await car(page, BLUE), stood)).toBeGreaterThan(0.5);
  await expect
    .poll(async () =>
      Number(await half(page, "Blue").getByRole("meter").last().getAttribute("aria-valuenow")),
    )
    .toBeLessThan(100);
  // Red stands on foot beside the wreck, and no new car comes.
  await expect.poll(async () => (await car(page, RED)).seat).toBe("walk");
  expect(await page.evaluate(() => window.__game?.car.wreck)).toBeDefined();

  // Blue gets out in the yard of the garage, where no car of the traffic waits that red could take. Their
  // car is not for red, although it stands empty.
  const yard = { ...placeAt(HOUSE.length / 2 + 3, -4.4), heading: GARAGE.heading };
  await page.evaluate((pose) => window.__game?.twoPlayers?.put(1, pose), yard);
  await expect.poll(async () => Math.abs((await car(page, BLUE)).speed)).toBeLessThan(0.1);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await car(page, BLUE)).seat).toBe("walk");
  const { x, z, heading, walker } = await car(page, BLUE);
  await put(page, "walker", { x: 2 * x - walker.x, z: 2 * z - walker.z, heading });
  await steps(page, 30);
  await page.keyboard.press("KeyF");
  await steps(page, 60);
  expect((await car(page, RED)).seat).toBe("walk");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await car(page, BLUE)).seat).toBe("car");

  // A car of the traffic stops before the car of blue. Red takes it, and its driver gets out.
  const target = await stopOne(page);
  const side = {
    x: target.x + 2.2 * Math.cos(target.heading),
    z: target.z - 2.2 * Math.sin(target.heading),
  };
  await put(page, "walker", { ...side, heading: target.heading });
  await expect.poll(() => page.evaluate(() => window.__game?.take?.offers)).toBe("traffic");
  await expect(half(page, "Red")).toContainText("Get in");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await car(page, RED)).seat).toBe("car");
  expect(await car(page, RED)).toMatchObject({ wreck: false });

  // Out again, and onto a bicycle.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await car(page, RED)).seat).toBe("walk");
  const bike = await page.evaluate(() =>
    window.__game?.bikes?.places.find(({ kind }) => kind === "station"),
  );
  if (!bike) throw new Error("no bicycle at the station");
  await put(page, "walker", {
    x: bike.x + 4.5 * Math.sin(bike.heading),
    z: bike.z + 4.5 * Math.cos(bike.heading),
    heading: bike.heading + Math.PI,
  });
  await steps(page, 30);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await car(page, RED)).vehicle).toBe("bicycle");
  await page.keyboard.up("KeyW");
});

test("REQ-104 the wreck of blue burns while the car of red is whole", async ({ page }) => {
  await toStart(page);
  await beforeGate(page, RED, 0, { metres: -14 });
  await beforeGate(page, BLUE, 0, { metres: -4, speed: 22, health: 8 });
  await expect.poll(async () => (await car(page, BLUE)).wreck).toBe(true);
  // Red has a whole car far away, so all that glows after the flash is the fire of blue.
  await beforeGate(page, RED, 1);
  /** A picture that shows the game more than two seconds later; a slow machine draws few of them. */
  const later = async () => drawnSince(page, (await ticks(page)) + 130);
  // The first one has the flash itself, and the next one is 2 s older: a flame lives for 1.4 s at most.
  await later();
  await later();
  expect((await race(page)).cars.map(({ health, wreck }) => [health, wreck])).toEqual([
    [100, false],
    [0, true],
  ]);
  const glow = () => page.evaluate(() => window.__game?.effects.glow);
  expect(await glow()).toBeGreaterThan(0);
  // It goes on.
  await later();
  expect(await glow()).toBeGreaterThan(0);
});

test("REQ-104 the police catch blue, red drives on past them, and the clock runs", async ({
  page,
}) => {
  await showRenderer(page);
  // Many pictures of the short scene also on a slow machine.
  await drawsOnDemand(page);
  await toStart(page);
  await expect
    .poll(() => page.evaluate(() => window.__game?.loading), { timeout: 240_000 })
    .toBe(0);
  await watchBeating(page);
  await beforeGate(page, BLUE, 0, { metres: 30 });
  await page.evaluate(() => window.__game?.twoPlayers?.alarm(1));
  await expect.poll(async () => (await car(page, BLUE)).chase).toBe("chasing");
  await expect(half(page, "Blue").locator("..").getByRole("status")).toContainText("Stop");
  await expect(page.locator(".race-view.red > [role=status]")).toHaveText("");
  await expect.poll(async () => (await car(page, BLUE)).act, { timeout: 180_000 }).toBeDefined();
  // Red is free: their keys work, and the clock of the race runs.
  const { seconds } = await race(page);
  await beforeGate(page, RED, 0, { metres: 12 });
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await car(page, RED)).speed).toBeGreaterThan(5);
  await page.keyboard.up("KeyW");
  expect(await car(page, RED)).toMatchObject({ chase: "idle", seat: "car" });
  expect((await race(page)).seconds).toBeGreaterThan(seconds);
  // Then blue is free beside their own car, without a question, and gets in again.
  await expect.poll(async () => (await car(page, BLUE)).seat, { timeout: 180_000 }).toBe("walk");
  expect((await car(page, BLUE)).act).toBeUndefined();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The half of blue has shown how they were beaten: the whole figure, and the officers around it.
  const beaten = await beatingOf(page, BLUE);
  expect(beaten.length).toBeGreaterThan(0);
  expect(beaten.filter(({ figure }) => !figure)).toEqual([]);
  expect(beaten.filter(({ officers }) => officers < 2)).toEqual([]);
  // The camera of the scene stands at most 6.2 m away (src/police/arrestView.ts), that of the car farther.
  expect(Math.max(...beaten.map(({ away }) => away))).toBeLessThan(7);
  expect(await beatingOf(page, RED)).toEqual([]);
  await expect(half(page, "Blue")).toContainText("Get in");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await car(page, BLUE)).seat).toBe("car");
});

/** three.js shows its renderer to this object, so a test can read what each half shows. */
const showRenderer = (page: Page) =>
  page.addInitScript(() => {
    const tools = new EventTarget();
    tools.addEventListener("observe", (event) => {
      const { detail } = event as CustomEvent<{ isWebGLRenderer?: boolean }>;
      if (detail.isWebGLRenderer) Object.assign(window, { seenRenderer: detail });
    });
    Object.assign(window, { __THREE_DEVTOOLS__: tools });
  });

/** What the half of a racer shows in one picture of their beating. */
interface Beating {
  readonly racer: number;
  /** The figure is in it from the feet to the head. */
  readonly figure: boolean;
  /** So far (m) is the camera from its feet. */
  readonly away: number;
  /** So many officers have their heads in it. */
  readonly officers: number;
}
/** From now on each picture in which the police beat a racer is noted, as their camera sees it. */
const watchBeating = (page: Page) =>
  page.evaluate(() => {
    const { seenRenderer } = window as unknown as { seenRenderer: WebGLRenderer };
    const [beatings, cameras]: [object[], Camera[]] = [[], []];
    Object.assign(window, { beatings });
    const render = seenRenderer.render.bind(seenRenderer);
    seenRenderer.render = (scene, camera) => {
      render(scene, camera);
      // What belongs to red came first, and the half of red is drawn first.
      const stages = scene.getObjectsByProperty("name", "arrest scene");
      if (stages.length === 0) return;
      if (!cameras.includes(camera)) cameras.push(camera);
      const racer = cameras.indexOf(camera);
      if (window.__game?.twoPlayers?.cars[racer]?.act !== "beat") return;
      const figure = scene.getObjectsByProperty("name", "player figure")[racer]?.parent;
      if (!figure) throw new Error("no figure");
      const above = ({ position }: Object3D, height: number) => {
        const at = position.clone();
        at.y += height;
        return at;
      };
      const shows = (at: Vector3) => {
        const { x, y, z } = at.project(camera);
        return Math.abs(x) < 1 && Math.abs(y) < 1 && z < 1;
      };
      const officers = (stages[racer]?.children ?? []).filter(
        ({ name, visible }) => name === "officer" && visible,
      );
      beatings.push({
        racer,
        figure: figure.visible && [0.05, 1.7].every((height) => shows(above(figure, height))),
        away: figure.position.distanceTo(camera.position),
        officers: officers.filter((officer) => shows(above(officer, 1.6))).length,
      });
    };
  });
const beatingOf = async (page: Page, racer: number) => {
  const all = await page.evaluate(
    () => (window as unknown as { beatings: readonly Beating[] }).beatings,
  );
  return all.filter((one) => one.racer === racer);
};

test("REQ-102, REQ-070 the edge of the map throws blue back too, and the crows see blue", async ({
  page,
}) => {
  await toStart(page);
  await expect
    .poll(() => page.evaluate(() => window.__game?.loading), { timeout: 240_000 })
    .toBe(0);
  const edge = () => page.evaluate(() => window.__game?.edge);
  // Red stays at the start, more than 250 m from the edge and from the sports ground.
  const red = await car(page, RED);
  expect(await edge()).toMatchObject({ posts: 0, throws: 0, flying: false });
  await page.evaluate((pose) => window.__game?.twoPlayers?.put(1, pose, 15), EAST);
  await expect.poll(async () => (await edge())?.posts).toBeGreaterThan(20);
  await page.keyboard.down("ArrowUp");
  await expect.poll(async () => (await edge())?.throws).toBe(1);
  await page.keyboard.up("ArrowUp");
  await expect.poll(async () => (await edge())?.flying).toBe(false);
  const back = between(await car(page, BLUE), EAST);
  expect(back).toBeGreaterThan(50);
  expect(back).toBeLessThan(110);
  expect(await car(page, BLUE)).toMatchObject({ wreck: false, seat: "car" });
  expect(apart(await car(page, RED), red)).toBeLessThan(1);

  // Without somebody near them the crows are not even loaded.
  const crows = () => page.evaluate(() => window.__game?.crows?.shown);
  expect(await crows()).toBeUndefined();
  // The middle of the northern pitch (crows.spec.ts).
  const pitch = { x: -2160, z: -378, heading: 0 };
  await page.evaluate((pose) => window.__game?.twoPlayers?.put(1, pose), pitch);
  await expect.poll(crows).toBe(true);
  await beforeGate(page, BLUE, 1);
  await expect.poll(crows).toBe(false);
});

test("REQ-104 the police hunt both, the worse one harder, and beat and free both", async ({
  page,
}) => {
  await toStart(page);
  await expect
    .poll(() => page.evaluate(() => window.__game?.loading), { timeout: 240_000 })
    .toBe(0);
  await beforeGate(page, BLUE, 0, { metres: 30 });
  await beforeGate(page, RED, 2);
  // Red has done more than blue.
  await page.evaluate(() => {
    const { alarm } = window.__game?.twoPlayers ?? {};
    for (const racer of [1, 0, 0, 0, 0]) alarm?.(racer);
  });
  await expect
    .poll(async () => (await race(page)).cars.map(({ chase }) => chase))
    .toEqual(["chasing", "chasing"]);
  // `cars` has the police cars of red, and `slots` those of the city.
  const cars = () =>
    page.evaluate(() => {
      const { cars = [], slots = [] } = window.__game?.police ?? {};
      const all = slots.filter((slot) => slot === "car").length;
      return { ahead: cars.length > all - cars.length, blue: all > cars.length };
    });
  const { seconds } = await race(page);
  /** The keys of a racer who is held do nothing. */
  async function heldAndFreed(racer: number, gas: string, enter: string) {
    // The page looks at each picture, as the beating is short.
    await page.waitForFunction(
      (racer) => window.__game?.twoPlayers?.cars[racer]?.act === "beat",
      racer,
      { timeout: 180_000 },
    );
    const held = await car(page, racer);
    await page.keyboard.down(gas);
    await steps(page, 20);
    await page.keyboard.up(gas);
    expect(apart(await car(page, racer), held)).toBeLessThan(0.01);
    await expect.poll(async () => (await car(page, racer)).seat, { timeout: 180_000 }).toBe("walk");
    const freed = await car(page, racer);
    expect(freed).toMatchObject({ act: undefined, vehicle: "hatchback", wreck: false });
    expect(apart(freed, held)).toBeLessThan(0.01);
    await page.keyboard.press(enter);
    await expect.poll(async () => (await car(page, racer)).seat).toBe("car");
  }
  // All at once: a slow machine may see the cars only when the first racer is caught.
  await Promise.all([
    expect.poll(cars, { timeout: 180_000 }).toEqual({ ahead: true, blue: true }),
    heldAndFreed(RED, "KeyW", "KeyF"),
    heldAndFreed(BLUE, "ArrowUp", "Enter"),
  ]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const { phase: now, seconds: later } = await race(page);
  expect(now).toBe("running");
  expect(later).toBeGreaterThan(seconds + 5);
});

test("REQ-029 one half shows the frame rate, and the bars have their names", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("trudering-open-world.fps-box", "large");
  });
  await toStart(page);
  const box = page.locator("#fps");
  await expect(box).toHaveCount(1);
  await expect(box).toBeVisible();
  const [place, blue] = [await box.boundingBox(), await half(page, "Blue").boundingBox()];
  expect((place?.y ?? 0) + (place?.height ?? 0)).toBeLessThan(blue?.y ?? 0);
  for (const name of ["Red", "Blue"] as const)
    await expect(half(page, name)).toContainText(/Speed.*km\/h.*Boost.*Health/s);
});

/** The car of blue stands across the lane of the traffic, until a car waits before it. */
async function stopOne(page: Page) {
  const cars = () => page.evaluate(() => window.__game?.npc?.states.cars ?? []);
  const tried = new Set<number>();
  for (let attempt = 0; attempt < 12; attempt++) {
    const [next] = (await cars()).filter(
      ({ id, speed, room }) => !tried.has(id) && speed > 3 && room > 60,
    );
    if (!next) {
      await steps(page, 120);
      continue;
    }
    tried.add(next.id);
    const { x, z, heading } = next;
    const pose = {
      x: x + 25 * Math.sin(heading),
      z: z + 25 * Math.cos(heading),
      heading: heading + Math.PI / 2,
    };
    await page.evaluate((pose) => window.__game?.twoPlayers?.put(1, pose), pose);
    for (let look = 0; look < 20; look++) {
      await steps(page, 30);
      const same = (await cars()).find(({ id }) => id === next.id);
      if (!same) break;
      if (same.speed < 0.2) return same;
    }
  }
  throw new Error("no car of the traffic stopped");
}

test("REQ-105 blue opens the garage with their own key, and red takes the tank", async ({
  page,
}) => {
  await toStart(page);
  await expect
    .poll(() => page.evaluate(() => window.__game?.loading), { timeout: 240_000 })
    .toBe(0);
  const garage = () => page.evaluate(() => window.__game?.garage);
  // Blue stops beside the way of the tank, and gets out near the door.
  const pose = { ...placeAt(HOUSE.length / 2 + 3, -4.4), heading: GARAGE.heading };
  await page.evaluate((pose) => window.__game?.twoPlayers?.put(1, pose), pose);
  await expect.poll(async () => (await garage())?.built).toBe(true);
  await expect(half(page, "Blue")).toContainText("Get out");
  await page.keyboard.press("Enter");
  await expect(half(page, "Blue")).toContainText("Open the garage");
  // E is the key of red, who is far away.
  await page.keyboard.press("KeyE");
  await steps(page, 30);
  expect((await garage())?.phase).toBe("shut");
  await page.keyboard.press("Backspace");
  await expect.poll(async () => (await garage())?.phase).toBe("out");
  await expect(half(page, "Blue")).not.toContainText("Open the garage");
  // The own car of blue is far away: what they can get into here is the tank.
  await beforeGate(page, BLUE, 1);
  await steps(page, 10);
  await expect(half(page, "Blue")).toContainText("Get in");

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await car(page, RED)).seat).toBe("walk");
  await put(page, "walker", { ...placeAt(TANK_OUT, 3), heading: GARAGE.heading });
  await expect(half(page, "Red")).toContainText("Get in");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await car(page, RED)).vehicle).toBe("tank");

  // Red only gets out: the empty tank is nobody's, and blue, who still stands there, takes it.
  await expect(half(page, "Blue")).not.toContainText("Get in");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await car(page, RED)).seat).toBe("walk");
  await put(page, "walker", { ...placeAt(TANK_OUT + 20, 3), heading: GARAGE.heading });
  await expect.poll(async () => (await car(page, RED)).vehicle).toBe("hatchback");
  await expect(half(page, "Blue")).toContainText("Get in");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const { vehicle, seat } = await car(page, BLUE);
      return [vehicle, seat];
    })
    .toEqual(["tank", "car"]);
});

test("REQ-104 red and blue fire the garage tank in the race, each with their own key", async ({
  page,
}) => {
  await toStart(page);
  await expect
    .poll(() => page.evaluate(() => window.__game?.loading), { timeout: 240_000 })
    .toBe(0);
  const throws = () =>
    page.evaluate(() => {
      const { actions, ...now } = window.__game?.throws ?? {};
      return { ...now, red: actions?.fire.allowed() };
    });
  // Nobody sits in a tank: the keys do nothing, and the paint has not loaded.
  await page.keyboard.press("KeyT");
  await page.keyboard.press("Comma");
  await steps(page, 10);
  expect(await throws()).toMatchObject({ ready: false, bursts: 0, balls: 0, red: false });

  // Red opens the garage beside the way of the tank, and gets in.
  const beside = { ...placeAt(HOUSE.length / 2 + 3, -4.4), heading: GARAGE.heading };
  await page.evaluate((pose) => window.__game?.twoPlayers?.put(0, pose), beside);
  await expect.poll(() => page.evaluate(() => window.__game?.garage?.built)).toBe(true);
  await page.keyboard.press("KeyF");
  await expect(half(page, "Red")).toContainText("Open the garage");
  await page.keyboard.press("KeyE");
  await expect.poll(() => page.evaluate(() => window.__game?.garage?.phase)).toBe("out");
  await beforeGate(page, RED, 1);
  await put(page, "walker", { ...placeAt(TANK_OUT, 3), heading: GARAGE.heading });
  await expect(half(page, "Red")).toContainText("Get in");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await car(page, RED)).vehicle).toBe("tank");
  await expect.poll(async () => (await throws()).ready).toBe(true);

  // The key of blue, who sits in their own car, fires nothing.
  await page.keyboard.press("Comma");
  await steps(page, 10);
  expect(await throws()).toMatchObject({ bursts: 0, balls: 0, reload: 1, red: true });
  await page.keyboard.press("KeyT");
  await expect.poll(async () => (await throws()).bursts).toBe(1);
  expect(await throws()).toMatchObject({ marks: 1, last: { load: "paint" } });
  await expect.poll(async () => (await throws()).reload).toBe(1);

  // Red gets out and goes away; blue takes the tank.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await car(page, RED)).seat).toBe("walk");
  await put(page, "walker", { ...placeAt(TANK_OUT + 20, 3), heading: GARAGE.heading });
  await expect.poll(async () => (await car(page, RED)).vehicle).toBe("hatchback");
  await page.evaluate((pose) => window.__game?.twoPlayers?.put(1, pose), beside);
  await expect(half(page, "Blue")).toContainText("Get out");
  await page.keyboard.press("Enter");
  await expect(half(page, "Blue")).toContainText("Get in");
  await beforeGate(page, BLUE, 1);
  await steps(page, 10);
  await expect(half(page, "Blue")).toContainText("Get in");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await car(page, BLUE)).vehicle).toBe("tank");
  await page.keyboard.press("KeyT");
  await steps(page, 10);
  expect(await throws()).toMatchObject({ bursts: 1, balls: 0, red: false });
  const health = (await race(page)).cars.map((one) => one.health);
  await page.keyboard.press("Comma");
  await expect.poll(async () => (await throws()).bursts).toBe(2);
  expect((await throws()).marks).toBe(2);
  expect((await race(page)).cars.map((one) => one.health)).toEqual(health);
});

test("REQ-104 both finish at night, their names and times stay, and they race again", async ({
  page,
}) => {
  await toStart(page, "&time=night");
  await throughAll(page, BLUE);
  const first = (await race(page)).racers;
  expect(first.map(({ status, laps }) => [status, laps])).toEqual([
    ["racing", 0],
    ["finished", 3],
  ]);
  await expect(half(page, "Blue")).toContainText("Finished!");
  // Blue goes off the road, so red gets through.
  const surfaceOf = () => page.evaluate(() => window.__game?.twoPlayers?.cars[1]?.onStreet);
  await expect.poll(surfaceOf).toBe(false);
  expect(apart(await car(page, BLUE), GATES[0] as (typeof GATES)[number])).toBeLessThan(80);
  await throughAll(page, RED);
  await phase(page, "results");

  const result = page.getByRole("dialog");
  await expect(result).toContainText("Blue wins!");
  // The keys of the race write names now.
  await result.getByRole("textbox", { name: "Name of Blue" }).fill("Zoë 🚲");
  await result.getByRole("textbox", { name: "Name of Blue" }).press("Enter");
  await result.getByRole("textbox", { name: "Name of Red" }).click();
  await page.keyboard.type("wasd");
  await page.keyboard.press("Enter");
  await expect(result.getByRole("listitem")).toHaveCount(2);
  await result.getByRole("button", { name: "Race again" }).click();

  // A new page, a new city, and the start screen with the best times.
  await phase(page, "grid");
  const start = page.getByRole("dialog");
  await expect(start.getByRole("listitem").first()).toContainText("Zoë 🚲");
  await expect(start.getByRole("listitem").last()).toContainText("wasd");
  await start.getByRole("button", { name: "Back to the city" }).click();
  await page.waitForFunction(() => window.__ready === true && !window.__game?.twoPlayers);
  await expect(page.locator(".race-half")).toHaveCount(0);
});

test("REQ-104 the browser asks before it closes a race that runs", async ({ page }) => {
  await toStart(page);
  const asked = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await phase(page, "running");
});

test("REQ-104 a race that does not load says so after Start, and there is a way back", async ({
  page,
  missing,
}) => {
  missing.push("The race does not load");
  // The cars come late enough for a click on Start.
  let lose: () => void = () => undefined;
  const clicked = new Promise<void>((done) => (lose = done));
  await page.route(/\/cast-[^/]*\.js$/, async (route) => {
    await clicked;
    await route.abort();
  });
  await page.goto("./?race2&volume=0");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  lose();
  await expect(page.getByRole("alert")).toContainText("The race did not load");
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back to the city" })).toBeEnabled();
});

test.describe("on a device with a touch screen and a keyboard", () => {
  test.use({ hasTouch: true });
  const controls = (page: Page) => page.locator(".touch-controls");
  const start = (page: Page) => page.getByRole("button", { name: "Start", exact: true });

  test("REQ-104 a finger brings no touch buttons into the race", async ({ page }) => {
    await toGrid(page);
    await page.mouse.move(300, 300);
    await page.mouse.click(5, 5);
    await expect(start(page)).toBeEnabled();
    // A finger says that this is a touch device, and a key says that there is a keyboard.
    await page.touchscreen.tap(5, 5);
    await expect(page.getByRole("alert")).toContainText("needs a keyboard");
    await expect(start(page)).toBeDisabled();
    await page.keyboard.press("KeyW");
    await expect(page.getByRole("alert")).toBeHidden();
    await start(page).tap();
    await phase(page, "running");
    await page.touchscreen.tap(700, 500);
    await steps(page, 10);
    await expect(controls(page)).toBeHidden();
    await expect(page.locator("body")).not.toHaveClass(/touch-active/);
    expect((await car(page, RED)).seat).toBe("car");
  });
});

test("REQ-104 a small window says why the race is not possible", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 560 });
  await page.goto("./?race2&volume=0");
  await expect(page.getByRole("alert")).toContainText("The window is too small");
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 960, height: 640 });
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeEnabled();
});
