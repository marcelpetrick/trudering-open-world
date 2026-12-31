// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: a full round on the shortest track with its time and the best time after a reload; a missed
// gate, the way to stop a race, and the errand that waits; and a race with a taken police car (REQ-098).
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { open, playFast } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { drive, startChase, teleport } from "./helpers/police";
import {
  atTheStart,
  GATES,
  go,
  loadRace,
  race,
  ready,
  throughTheGates,
  toGate,
} from "./helpers/race";
import { allLoaded, drawnNow, ticks, ticksPassed } from "./helpers/simTime";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });
// The tests read the rules and the texts, so a small picture is enough, and it draws faster.
test.use({ viewport: { width: 640, height: 360 } });
/** The time of the errand (s). */
const errand = (page: Page) => page.evaluate(() => window.__game?.missions?.seconds);

test("REQ-099 a full round through every gate shows its time, and the best time stays after a reload", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await loadRace(page);
  await drive(page);
  await atTheStart(page);
  const box = page.locator("#race");
  await expect(box).toHaveText(/^Short round · 1.1 km · 8 gatesPress E to start the race$/);
  await allLoaded(page);
  const { programs } = await race(page);

  await page.keyboard.press("KeyE");
  expect(await race(page)).toMatchObject({ track: "short", holds: true, next: 1, seconds: 0 });
  // The car stands still until go, also with full throttle.
  const place = () =>
    page.evaluate(() => {
      const { car, race } = window.__game ?? {};
      return { x: car?.x, z: car?.z, holds: race?.holds };
    });
  const before = await place();
  expect(before.holds).toBe(true);
  await page.keyboard.down("KeyW");
  await ticksPassed(page, await ticks(page), 20);
  expect(await place()).toEqual(before);
  await page.keyboard.up("KeyW");
  await go(page);
  await throughTheGates(page);

  const { result, track } = await race(page);
  if (!result) throw new Error("no result");
  expect(track).toBeUndefined();
  expect(result).toMatchObject({ track: "short", vehicle: "hatchback", before: undefined });
  expect(result.seconds).toBeGreaterThan(2);
  const sheet = page.getByRole("region", { name: "Race result" });
  await expect(sheet).toContainText(
    /Short roundTime\d:\d\d\.\dBest time\d:\d\d\.\dDifference–New best time!/,
  );
  // The gates of a race build no shader (REQ-073).
  expect((await race(page)).programs).toBe(programs);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  await page.reload();
  await ready(page);
  await drive(page);
  await atTheStart(page);
  await expect(box).toContainText("best time 0:");
});

test("REQ-099 a missed gate is told, a gate from behind does not count, and E and getting out stop the race", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await loadRace(page);
  // An errand runs before the race: at the start line E is for the race, and the errand waits.
  const phase = () => page.evaluate(() => window.__game?.missions?.phase);
  await expect.poll(phase).toBe("offered");
  await page.keyboard.press("KeyE");
  await expect.poll(phase).toBe("running");
  await drive(page);
  await atTheStart(page);
  await page.keyboard.press("KeyE");
  expect((await race(page)).track).toBe("short");
  const waits = await errand(page);
  expect(waits).toBeGreaterThan(0);
  await go(page);
  const call = page.locator("#race-call");
  // Through gate 2 while gate 1 is the next one.
  await toGate(page, 2, 6, 40);
  await expect(call).toHaveText("Missed gate 1");
  expect((await race(page)).next).toBe(1);
  // Through gate 1 from its other side.
  const gate = GATES[1];
  if (!gate) throw new Error("no gate 1");
  const { x, z, heading } = gate;
  const back = { x: x + 6 * Math.sin(heading), z: z + 6 * Math.cos(heading) };
  await teleport(page, { ...back, heading: heading + Math.PI }, 40);
  await expect(call).toHaveText("Gate 1 counts only from the other side");
  await toGate(page, 1, 6, 40);
  await expect.poll(async () => (await race(page)).next).toBe(2);

  expect(await errand(page)).toBe(waits);
  await page.keyboard.press("KeyE");
  expect(await race(page)).toMatchObject({ track: undefined, result: undefined });
  await expect(call).toHaveText("The race has stopped.");
  await expect.poll(() => errand(page)).toBeGreaterThan(waits ?? 0);
  expect(await phase()).toBe("running");

  await toGate(page, 0, 8);
  await expect.poll(async () => (await race(page)).offer).toBe("start");
  await page.keyboard.press("KeyE");
  expect((await race(page)).track).toBe("short");
  await go(page);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await race(page)).track).toBeUndefined();
  await drawnNow(page);
  await expect(page.locator("#race")).toBeHidden();
});

test("REQ-098, REQ-099 a taken police car races for a time of its own, explodes, and comes back whole", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await withoutPicture(page);
  await playFast(page, 2);
  // With its sound on: the siren is off while the game is muted.
  await open(page, "?teleport&mute=0&volume=0");
  await allLoaded(page);
  const car = () =>
    page.evaluate(() => {
      const { taken, siren, health, wreck, respawns } = window.__game?.car ?? {};
      const sound = window.__game?.audio.sirenLevel;
      return { taken, siren, health, wreck, respawns, sound };
    });
  await page.evaluate(() => window.__game?.takeCar?.("police"));
  await expect.poll(car).toMatchObject({ taken: "police" });

  await test.step("the siren goes on through a full round", async () => {
    await atTheStart(page);
    await page.keyboard.press("KeyB");
    await expect.poll(car).toMatchObject({ siren: true, sound: 1 });
    await page.keyboard.press("KeyE");
    expect(await race(page)).toMatchObject({ track: "short" });
    await go(page);
    await throughTheGates(page);
    expect((await race(page)).result).toMatchObject({ track: "short", before: undefined });
    expect(await car()).toMatchObject({ siren: true, sound: 1 });
  });

  await test.step("the best time is that of the police car, not of the red car", async () => {
    const box = page.locator("#race");
    await toGate(page, 0, 8);
    await expect(box).toContainText("best time 0:");
    await page.keyboard.press("KeyG");
    const menu = page.getByRole("dialog", { name: "Vehicles" });
    await menu.getByRole("radio", { name: "Red car" }).check();
    await page.keyboard.press("KeyG");
    await expect.poll(car).toMatchObject({ taken: undefined });
    await toGate(page, 0, 8);
    await expect(box).toContainText("Press E to start the race");
    await expect(box).not.toContainText("best time");
    await page.evaluate(() => window.__game?.takeCar?.("police"));
    await expect.poll(car).toMatchObject({ taken: "police" });
  });

  await test.step("in a chase no race starts", async () => {
    await toGate(page, 0, 8);
    await expect.poll(async () => (await race(page)).offer).toBe("start");
    await startChase(page);
    expect((await race(page)).offer).toBeUndefined();
    await page.keyboard.press("KeyE");
    expect((await race(page)).track).toBeUndefined();
  });

  await test.step("after an explosion the same car comes back, whole and quiet", async () => {
    const { respawns } = await car();
    // One hit in a second costs health, so the car takes several.
    await expect
      .poll(async () => {
        await page.evaluate(() => {
          const { x = NaN, z = NaN } = window.__game?.car ?? {};
          const detail = {
            ...({ kind: "car", point: [x, z + 2], normal: [0, -1], impactSpeed: 60 } as const),
          };
          window.dispatchEvent(new CustomEvent("traffic-crash", { detail }));
        });
        return (await car()).wreck;
      })
      .toBe(true);
    await expect.poll(car).toMatchObject({ sound: 0 });
    await expect.poll(async () => (await car()).respawns).toBe((respawns ?? NaN) + 1);
    expect(await car()).toMatchObject({ taken: "police", health: 100, wreck: false });
  });
});
