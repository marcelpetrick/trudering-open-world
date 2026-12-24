// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: into a house with E, through an inner door, up the stairs and out again, in the built
// game. The waits count game ticks, never wall-clock time.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { NOT_INSIDE } from "../../src/inside/doorKey";
import { POLICE } from "../../src/police/rules";
import { doorWay, HOME_DOOR, house, inside, phase, place, toDoor } from "./helpers/house";
import { drawnNow, holdFor, ticks, TICKS_PER_SECOND, ticksPassed } from "./helpers/simTime";

/** The page changes once per frame, and a loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

test.setTimeout(300_000);

async function load(page: Page, search = "") {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.text().includes("does not open"))
      problems.push(message.text());
  });
  await page.goto(`./?teleport&volume=0${search}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return problems;
}
const hint = (page: Page) => page.locator("#door-hint");
const game = (page: Page) =>
  page.evaluate(() => {
    const state = window.__game;
    if (!state) throw new Error("window.__game is not set");
    const { mode, player, render } = state;
    return { mode, player: { ...player }, calls: render.calls, triangles: render.triangles };
  });

async function goIn(page: Page) {
  await toDoor(page);
  await expect(hint(page)).toHaveText(/^Press E to go in/);
  await page.keyboard.press("KeyE");
  await phase(page, "inside");
  await drawnNow(page);
}

test("REQ-065 E leads into a house, through its rooms, up the stairs and out again", async ({
  page,
}) => {
  const problems = await load(page);
  await toDoor(page);
  await drawnNow(page);
  const outside = await game(page);
  await goIn(page);

  // The player stands in the hall with the back to the door.
  const hall = await house(page);
  expect(hall).toMatchObject({ kind: "home", level: 0, room: 0 });
  expect(hall.rooms[0]?.kind).toBe("hall");
  expect(hall.rooms.length).toBeGreaterThan(3);
  expect((await inside(page)).side).toBeUndefined();
  await expect(hint(page)).toBeHidden();
  await expect(page.locator(".key-help")).toContainText("E at the door go out");
  const picture = await game(page);
  expect(picture.calls).toBeLessThan(outside.calls);
  expect(picture.triangles).toBeLessThan(outside.triangles);

  // Through an inner door on foot.
  const way = doorWay(hall);
  await place(page, way.x, way.z, way.heading);
  await drawnNow(page);
  const from = (await house(page)).room;
  await holdFor(page, "KeyW", 1.2);
  await drawnNow(page);
  const to = (await house(page)).room;
  expect(from).toBeDefined();
  expect(to).toBeDefined();
  expect(to).not.toBe(from);

  // Up the stairs.
  const { stairs } = hall;
  if (!stairs) throw new Error("the home has no stairs");
  await place(page, (stairs.x0 + stairs.x1) / 2, stairs.z0 - 0.5, 0);
  await holdFor(page, "KeyW", 4.5);
  await drawnNow(page);
  const above = await house(page);
  expect(above.level).toBe(1);
  expect(above.player.y).toBeCloseTo(3, 2);
  expect(above.rooms[above.room ?? -1]?.kind).toBe("landing");

  // No airplane, vehicle, pogo stick or picnic in here.
  for (const key of ["KeyV", "KeyJ", "KeyP", "KeyF", "KeyG"]) {
    await page.keyboard.press(key);
    await expect(hint(page)).toHaveText(NOT_INSIDE);
  }
  expect((await game(page)).mode).toBe("walk");
  await expect(page.getByRole("dialog", { name: "Vehicles" })).toBeHidden();

  // Out of the same door, to the place in front of it.
  await place(page, 0, 0.9, Math.PI);
  await expect(hint(page)).toHaveText("Press E to go out");
  await page.keyboard.press("KeyE");
  await phase(page, "outside");
  await drawnNow(page);
  const { player } = await game(page);
  expect(Math.hypot(player.x - outside.player.x, player.z - outside.player.z)).toBeLessThan(0.3);
  const { stats } = await inside(page);
  expect(stats.visits).toBe(1);
  expect(stats.freed.geometries).toBeGreaterThan(5);
  expect(stats.freed.textures).toBeGreaterThan(5);

  // The street goes on: the player walks away from the door.
  await holdFor(page, "KeyW", 1);
  await drawnNow(page);
  const away = (await game(page)).player;
  expect(Math.hypot(away.x - HOME_DOOR.x, away.z - HOME_DOOR.z)).toBeGreaterThan(1.5);
  expect(problems).toEqual([]);
});

test("REQ-065 A-64 at a door E is the door, and a running errand and its clock go on", async ({
  page,
}) => {
  const problems = await load(page);
  const errand = () =>
    page.evaluate(() => {
      const state = window.__game?.missions;
      return state && { phase: state.phase, confirming: state.confirming, seconds: state.seconds };
    });
  await expect.poll(async () => (await errand())?.phase).toBe("offered");
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await errand())?.phase).toBe("running");
  await goIn(page);
  const before = await errand();
  expect(before).toMatchObject({ phase: "running", confirming: false });
  await ticksPassed(page, await ticks(page), 60);
  expect((await errand())?.seconds).toBeGreaterThan((before?.seconds ?? 0) + 0.9);
  // In the middle of the room E is the errand again: the first press asks for a second one.
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await errand())?.confirming).toBe(true);
  // At the door it is not, and the hint says so.
  await place(page, 0, 0.9, Math.PI);
  await expect(hint(page)).toHaveText(/^Press E to go out/);
  await page.keyboard.press("KeyE");
  await phase(page, "outside");
  expect((await errand())?.phase).toBe("running");
  expect(problems).toEqual([]);
});

test("REQ-065 A-64 REQ-051 the police give up when the player hides in a house for 20 s", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const problems = await load(page);
  const police = () =>
    page.evaluate(() => {
      const { ticks, police } = window.__game ?? {};
      return { ticks: ticks ?? 0, phase: police?.phase, car: police?.car };
    });
  // Four crashes with traffic cars, as the traffic reports them; they count only at the wheel.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await page.evaluate(() => {
    const car = window.__game?.car;
    if (!car) throw new Error("window.__game is not set");
    for (const id of [101, 102, 103, 104])
      window.dispatchEvent(
        new CustomEvent("traffic-crash", {
          detail: { kind: "car", point: [car.x, car.z], normal: [0, 1], impactSpeed: 1.7, id },
        }),
      );
  });
  const start = await police();
  expect(start.phase).toBe("chasing");
  // Out of the car while the police are still far away, and into the house.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("walk");
  // As fast as the frames allow: whoever stands beside the police for 1.5 s is caught.
  await toDoor(page);
  await page.waitForFunction(() => window.__game?.inside?.side === "in", null, { timeout: 60_000 });
  await page.keyboard.press("KeyE");
  await phase(page, "inside");
  expect((await police()).phase).toBe("chasing");
  await page.waitForFunction(() => window.__game?.police?.phase !== "chasing", null, {
    timeout: 500_000,
  });
  const end = await police();
  expect(end.phase).toBe("leaving");
  const seconds = (end.ticks - start.ticks) / TICKS_PER_SECOND;
  // At least the wait at the door, and well before the end of every chase after 120 s.
  expect(seconds).toBeGreaterThan(POLICE.hideTime);
  expect(seconds).toBeLessThan(POLICE.chaseTime - 10);
  expect((await inside(page)).phase).toBe("inside");
  expect(problems).toEqual([]);
});
