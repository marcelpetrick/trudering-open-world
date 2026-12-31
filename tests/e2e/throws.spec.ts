// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096, REQ-097: one visit to the game with a paint shot of the tank at a house, the bar of its
// reload, and a water and a paint balloon from the airplane.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { allLoaded, drawnNow, ticks, ticksPassed } from "./helpers/simTime";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });
/** The gun of the tank points at the wall of a house, 15 m away. */
const WALL = { x: 50.88, z: -151.96, heading: 0.644 };
/** Free ground in front of the airplane. */
const GROUND = { x: 441.17, z: -40.45, heading: 5.062 };

const throws = (page: Page) =>
  page.evaluate(() => {
    const now = window.__game;
    if (!now?.throws) throw new Error("no balloons in the game");
    const { actions, ...state } = now.throws;
    const allowed = Object.entries(actions).filter(([, action]) => action.allowed());
    return { ...state, allowed: allowed.map(([id]) => id), programs: now.shaderPrograms };
  });
const KEYS = { drop: "KeyT", load: "KeyX", fire: "KeyT" } as const;
/**
 * The key of the action goes down and up so many times, all before the next picture. Gives what is
 * known right after it: a later call may come one step of the game later.
 */
const press = (page: Page, id: keyof typeof KEYS, times = 1) =>
  page.evaluate(
    ([code, times]) => {
      for (let i = 0; i < times; i++)
        for (const type of ["keydown", "keyup"])
          document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
      const { balls, reload } = window.__game?.throws ?? {};
      return { balls, reload };
    },
    [KEYS[id], times] as const,
  );
const place = (page: Page, who: "car" | "walker", at: typeof WALL) =>
  page.evaluate(
    ([who, { x, z, heading }]) => {
      const { __teleport: teleport } = window as unknown as {
        __teleport: (who: string, x: number, z: number, heading: number) => void;
      };
      teleport(who, x, z, heading);
    },
    [who, at] as const,
  );
/** Waits until so many balloons have burst since the start, and reads what is known then. */
async function burst(page: Page, count: number) {
  await expect.poll(async () => (await throws(page)).bursts).toBe(count);
  return throws(page);
}

test("REQ-096 REQ-097 the tank paints a house and loads again, the airplane drops water and paint", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.addInitScript((key) => localStorage.setItem(key, "tank"), VEHICLE_STORAGE_KEY);
  await page.goto("./?teleport");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  const bar = page.getByRole("meter", { name: "Reload", includeHidden: true });
  await expect(bar).toBeHidden();
  expect(await throws(page)).toMatchObject({ ready: false, allowed: [] });

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await throws(page)).ready).toBe(true);
  await place(page, "car", WALL);
  await ticksPassed(page, await ticks(page), 60);
  await expect(bar).toHaveAttribute("aria-valuetext", "Ready");
  await expect(bar).toBeVisible();
  await allLoaded(page);
  const armed = await throws(page);
  expect(armed).toMatchObject({ allowed: ["fire"], reload: 1, balls: 0 });

  // Many presses are one shot, and none of them waits for the end of the loading.
  expect(await press(page, "fire", 20)).toEqual({ balls: 1, reload: 0 });
  const shot = await burst(page, 1);
  expect(shot).toMatchObject({ marks: 1, last: { on: "house", load: "paint" } });
  expect(Math.abs(shot.last?.ny ?? 1)).toBeLessThan(0.1);
  await expect.poll(async () => (await throws(page)).reload).toBe(1);
  await ticksPassed(page, await ticks(page), 60);
  const loaded = await throws(page);
  expect(loaded).toMatchObject({ balls: 0, bursts: 1, reload: 1 });
  // The first shot builds no shader (REQ-073).
  expect(loaded.programs).toBe(armed.programs);

  // The bar changes only with a drawn picture, and a slow machine draws none while the gun loads. So
  // it fires again and again until a picture shows it.
  await expect
    .poll(async () => {
      await press(page, "fire");
      return bar.getAttribute("aria-valuetext");
    })
    .toBe("Reloading");
  await expect(bar).toHaveAttribute("aria-valuetext", "Ready");
  await expect.poll(async () => (await throws(page)).balls).toBe(0);
  const { bursts } = await throws(page);
  await page.keyboard.press("KeyF");
  await expect(bar).toBeHidden();

  await place(page, "walker", GROUND);
  await page.keyboard.press("KeyV");
  await expect.poll(async () => (await throws(page)).allowed).toEqual(["drop", "load"]);
  await ticksPassed(page, await ticks(page), 150);
  // Who sat in a tank until now has seen no body with the plain shadow of the airplane: its first
  // shadow brings one small shader. A picture that is slow to come must not count it below.
  for (let picture = 0; picture < 4; picture++) await drawnNow(page);
  const aloft = await throws(page);
  await press(page, "drop", 2);
  expect(await burst(page, bursts + 1)).toMatchObject({ last: { load: "water", on: "ground" } });
  await press(page, "load");
  await expect(page.locator("#load-notice")).toHaveText("Paint balloons");
  await ticksPassed(page, await ticks(page), 30);
  await press(page, "drop");
  const last = await burst(page, bursts + 2);
  expect(last).toMatchObject({ balls: 0, load: "paint", last: { load: "paint" } });
  expect(last.programs).toBe(aloft.programs);
});
