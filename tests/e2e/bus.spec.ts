// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: the school bus is there at the start when it was chosen before, turns, brakes with a hiss,
// opens its door on the right, tears a hedge, and loads when the menu asks for it. Two page loads.
// CR-13: people get on at one stop and off at another one, with the people in the streets.
import { expect, test, type Page } from "./helpers/test";
import { bus } from "../../src/car/busSpec";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import type { Pose } from "./helpers/police";
import { drawnNow, drawnSince, holdFor, ticks, ticksPassed } from "./helpers/simTime";
import { beside as aheadOf, putInGap } from "./helpers/street";

/** The middle of a hedge is 12 m ahead of here, and the way is free before and behind it. */
const HEDGE = { x: -29.961, z: -59.046, heading: 2.2273 };
const BUS_CODE = "**/assets/busRide-*.js";
const YELLOW = 0xf2c014;

const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
const menuOf = (page: Page) => page.getByRole("dialog", { name: "Vehicles" });
const radio = (page: Page, name: string) => menuOf(page).getByRole("radio", { name });

const game = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    const { rides, lastRide } = view.audio;
    return {
      ...{ mode: view.mode, player: { ...view.player }, car: { ...view.car }, rides, lastRide },
      broken: view.broken.things.map(({ kind }) => kind),
      render: { ...view.render },
    };
  });
const placeCar = (page: Page, x: number, z: number, heading: number, speed: number) =>
  page.evaluate(
    (pose) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "car", ...pose: readonly number[]) => void;
      };
      __teleport("car", ...pose);
    },
    [x, z, heading, speed] as const,
  );
/** Where the player is, seen from the vehicle: metres to its left and ahead. */
const beside = ({ player, car }: Awaited<ReturnType<typeof game>>) => {
  const [x, z] = [player.x - car.x, player.z - car.z];
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  return { left: x * cos - z * sin, ahead: x * sin + z * cos };
};

test.use({ viewport: { width: 800, height: 500 } });

test("REQ-090 the school bus: there at the start, get in, drive, brake, get out, and choose it", async ({
  page,
  missing,
}, info) => {
  test.setTimeout(300_000);
  await page.addInitScript(
    ([key, id]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, id);
    },
    [VEHICLE_STORAGE_KEY, "bus"] as const,
  );
  await page.goto("./?teleport");
  await ready(page);
  const before = await game(page);
  expect(before.car).toMatchObject({ vehicle: "bus", colour: YELLOW, health: 100 });

  // The door hisses for the driver.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await expect(page.locator("#mode")).toHaveText("Bus · 0 km/h");
  await expect.poll(async () => (await game(page)).rides).toBeGreaterThan(before.rides);
  expect((await game(page)).lastRide).toBe("doors");

  // Along the street, round a bend, and a stop with the hiss of the air brake.
  await holdFor(page, "KeyW", 4);
  const rolling = await game(page);
  expect(rolling.car.speed * 3.6).toBeGreaterThan(15);
  await page.keyboard.down("KeyA");
  await holdFor(page, "KeyW", 1.5);
  await drawnNow(page);
  await page.screenshot({ path: info.outputPath("bend.png"), timeout: 60_000 });
  await page.keyboard.up("KeyA");
  const bent = await game(page);
  expect(bent.car.heading - rolling.car.heading).toBeGreaterThan(0.2);
  expect(bent.render.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(bent.render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  // The bend leads off the street, through a fence and a tree. The stop is back at the start.
  await placeCar(page, before.car.x, before.car.z, before.car.heading, 4);
  // The tree may have stopped the bus before, with a hiss of its own: only a new one counts.
  const { rides } = await game(page);
  await page.keyboard.down("Space");
  await expect
    .poll(async () => (await game(page)).rides, { timeout: 60_000 })
    .toBeGreaterThan(rides);
  expect(await game(page)).toMatchObject({ lastRide: "airBrake" });
  await page.keyboard.up("Space");

  // The driver gets out on the right at the front door, and it opens for them.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("walk");
  const out = beside(await game(page));
  // The view of the game rounds each place to 0.1 m.
  expect(Math.abs(out.left + bus.width / 2 + 0.55)).toBeLessThan(0.15);
  expect(Math.abs(out.ahead - bus.exit.along)).toBeLessThan(0.15);
  await expect.poll(async () => (await game(page)).lastRide).toBe("doors");
  await drawnSince(page, (await ticks(page)) + 45);
  await page.screenshot({ path: info.outputPath("out.png"), timeout: 60_000 });
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");

  // Through a hedge at 30 km/h without a stop.
  await page.keyboard.down("KeyW");
  await placeCar(page, HEDGE.x, HEDGE.z, HEDGE.heading, 30 / 3.6);
  await expect
    .poll(async () => (await game(page)).broken.includes("hedge"), { timeout: 60_000 })
    .toBe(true);
  await page.keyboard.up("KeyW");
  expect((await game(page)).car.speed).toBeGreaterThan(5);

  // Its code does not come: the menu says so, and the next choice loads it again (REQ-080).
  missing.push("The school bus does not load");
  await page.route(BUS_CODE, (route) => route.abort());
  await page.evaluate((key) => localStorage.setItem(key, "hatchback"), VEHICLE_STORAGE_KEY);
  await page.reload();
  await ready(page);
  expect((await game(page)).car.vehicle).toBe("hatchback");
  await page.keyboard.press("KeyG");
  await radio(page, "School bus").click();
  await expect(menuOf(page).getByRole("status")).toHaveText(/^The school bus did not load\./);
  await expect(radio(page, "Red car")).toBeChecked();
  await page.unroute(BUS_CODE);
  await radio(page, "School bus").click();
  await expect(radio(page, "School bus")).toBeChecked();
  await expect(menuOf(page).getByRole("status")).toHaveText("");
  await expect(menuOf(page).getByRole("radio", { name: "Yellow" })).toBeChecked();
  await page.screenshot({ path: info.outputPath("menu.png"), timeout: 60_000 });
  expect((await game(page)).car).toMatchObject({ vehicle: "bus", colour: YELLOW, health: 100 });
  expect(await page.evaluate((key) => localStorage.getItem(key), VEHICLE_STORAGE_KEY)).toBe("bus");
});

type Riders = Required<NonNullable<NonNullable<Window["__game"]>["riders"]>>;
type Waiting = Riders["waiting"][number];

const riders = (page: Page) =>
  page.evaluate(() => {
    const now = window.__game?.riders;
    // Before the guests have loaded there is only `ready`.
    if (!now?.guests) return undefined;
    return structuredClone({ ...now }) as Riders;
  });
const aboard = async (page: Page) => (await riders(page))?.aboard ?? [];
const sorted = (ids: readonly number[]) => [...ids].sort((a, b) => a - b);
const pass = async (page: Page, seconds: number) => {
  await ticksPassed(page, await ticks(page), Math.round(seconds * 60));
};
/**
 * Puts the bus so far (m) ahead of its place at a stop, on the lane, with a speed. Before that it goes
 * `home`, where it stood at the start, about 300 m away: the cars that it held up at the stop go then.
 */
async function busAt(page: Page, home: Pose, { berth }: Waiting, ahead: number, speed: number) {
  if (!berth) throw new Error("no lane at this stop");
  await placeCar(page, home.x, home.z, home.heading, 0);
  // A car at 30 km/h stops within 30 m behind the bus, and the bus needs its own way ahead.
  const half = bus.length / 2;
  const room = { behind: half + 30, ahead: half + 5 + 3 * speed };
  await putInGap(page, aheadOf(berth, ahead - bus.exit.along, 0), speed, room);
}
/** Brakes to a full stop at a bus stop and waits until the visit is over. Returns the fewest riders meanwhile. */
async function visit(page: Page, home: Pose, stop: Waiting) {
  await page.keyboard.down("Space");
  await busAt(page, home, stop, -1, 3);
  const seen = { least: Infinity };
  await expect
    .poll(
      async () => {
        const now = await riders(page);
        seen.least = Math.min(seen.least, now?.aboard.length ?? Infinity);
        return now?.stage === "served" && now.stop === stop.stop;
      },
      { timeout: 120_000, intervals: [100] },
    )
    .toBe(true);
  // The last one is still in the door.
  await pass(page, 1);
  await page.keyboard.up("Space");
  return seen;
}

test("REQ-090 CR-13 people ride in the school bus from one stop to another", async ({
  page,
}, info) => {
  test.setTimeout(600_000);
  await page.addInitScript(
    ([key, id]) => {
      localStorage.setItem(key, id);
    },
    [VEHICLE_STORAGE_KEY, "bus"] as const,
  );
  await page.goto("./?teleport&npc=1");
  await ready(page);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  const home = (await game(page)).car;
  /** The first stop where people wait now, without one of them. */
  const stopBut = async (not?: number) => {
    const others = async () =>
      ((await riders(page))?.waiting ?? []).filter(({ stop }) => stop !== not);
    await expect.poll(async () => (await others()).length, { timeout: 180_000 }).toBeGreaterThan(0);
    return (await others())[0] as Waiting;
  };
  const a = await stopBut();
  const note = page.locator("#bus-notice");

  // CR-13.1: a full stop, and they get in.
  await visit(page, home, a);
  const first = await aboard(page);
  expect(sorted(first)).toEqual(sorted(a.ids));
  await expect(note).toHaveText(`${first.length} passenger${first.length === 1 ? "" : "s"}`);
  await drawnNow(page);
  await page.screenshot({ path: info.outputPath("full.png"), timeout: 60_000 });
  // CR-13.4: the same ones while the bus stands.
  await pass(page, 5);
  expect(await aboard(page)).toEqual(first);
  expect((await riders(page))?.guests.filter(({ id }) => first.includes(id))).toEqual([]);
  // CR-13.3: nobody waits here now: the next group comes 90 s after the pickup.
  expect((await riders(page))?.waiting.some(({ stop }) => stop === a.stop)).toBe(false);

  const b = await stopBut(a.stop);

  // CR-13.2: a stop between two stops, and a drive past the second one.
  await busAt(page, home, a, 22, 0);
  await pass(page, 3);
  await expect(note).toHaveText(
    /^Next bus stop: \d+ m (ahead|to the left|to the right|behind you)$/,
  );
  await busAt(page, home, b, -12, 10);
  await pass(page, 2);
  const passing = await riders(page);
  expect(passing).toMatchObject({ stage: "driving", aboard: first, doors: 0 });

  // CR-13.3: at the second stop they get off, and then the next ones get on.
  const { least } = await visit(page, home, b);
  const second = await aboard(page);
  expect(least).toBe(0);
  expect(sorted(second)).toEqual(sorted(b.ids));
  await drawnNow(page);
  await page.screenshot({ path: info.outputPath("off.png"), timeout: 60_000 });
  // The first ones walk on in the crowd, and nobody is there twice.
  await expect
    .poll(async () => sorted((await riders(page))?.adopted ?? []), { timeout: 120_000 })
    .toEqual(expect.arrayContaining(sorted(first)));
  const later = await riders(page);
  const everybody = [
    ...(later?.aboard ?? []),
    ...(later?.adopted ?? []),
    ...(later?.guests ?? []).map(({ id }) => id),
  ];
  expect(new Set(everybody).size).toBe(everybody.length);
  const crowd = await page.evaluate(
    () => window.__game?.npc?.states.pedestrians.map(({ id }) => id) ?? [],
  );
  expect(crowd.filter((id) => first.includes(id)).length).toBeGreaterThan(0);

  // CR-13.3: back at the first stop the riders get off. On a slow machine the next group may wait
  // there by now, and get on.
  await visit(page, home, a);
  expect((await aboard(page)).filter((id) => second.includes(id))).toEqual([]);

  // CR-13.5: the menu names the bus in the language of the player.
  await page.keyboard.press("KeyO");
  await page.locator('dialog[open] input[name="language"][value="de"]').evaluate((input) => {
    (input as HTMLInputElement).click();
  });
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.keyboard.press("KeyG");
  await expect(
    page.locator("dialog[open]").getByRole("radio", { name: /^Schulbus/ }),
  ).toBeChecked();
});
