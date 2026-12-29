// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-074: one journey through the new streets with the keyboard. The player takes a parked car
// (REQ-098), flies back from the red line in the middle of a chase (REQ-102), is caught and answers the
// question (REQ-100), borrows a bicycle (REQ-101), starts a race on it and stops it (REQ-099), and calls
// the taken car. Each step has tests of its own; here one follows the other in one game.
import { playFast, SLOW } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { load, startChase } from "./helpers/police";
import { GATES } from "./helpers/race";
import { allLoaded, ticks, ticksPassed } from "./helpers/simTime";
import { apart, beside, EAST, fromLine, now, parkedCars, put } from "./helpers/street";
import { expect as baseExpect, test } from "./helpers/test";

const expect = baseExpect.configure(SLOW);

test("REQ-074 a taken car, a chase over the red line, the question, a borrowed bicycle and a race in one game", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  await playFast(page, 3);
  const parked = parkedCars(page);
  const errors = await load(page, "&volume=0&quiz=6x7", { arrestScene: false });
  await allLoaded(page);
  const [car] = await parked;
  if (!car) throw new Error("no parked car");
  const own = (await now(page)).car;

  const taken = await test.step("F takes a parked car, and the own one stays", async () => {
    await put(page, "walker", beside(car, 0, 2.2));
    await expect.poll(async () => (await now(page)).take.offers).toBe("parked");
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("car");
    const { car: mine, take } = await now(page);
    expect(mine.taken).toBeDefined();
    expect(take.left).toMatchObject([{ x: own.x, z: own.z, vehicle: "hatchback" }]);
    return mine.taken;
  });

  await test.step("the red line throws it back in a chase, and nobody is caught in the air", async () => {
    await put(page, "car", EAST, 15);
    await startChase(page);
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await now(page)).edge.throws).toBe(1);
    await page.keyboard.up("KeyW");
    expect(await now(page)).toMatchObject({ phase: "chasing", edge: { flying: true } });
    await expect.poll(async () => (await now(page)).edge.flying).toBe(false);
    const { car: landed } = await now(page);
    expect(landed).toMatchObject({ taken, health: 100, wreck: false });
    expect(fromLine(landed)).toBeGreaterThan(78);
    expect(fromLine(landed)).toBeLessThan(122);
  });

  await test.step("the police catch the car, and the right answer gives it back", async () => {
    const question = page.getByRole("dialog", { name: "The police have a question" });
    await expect(question).toBeVisible();
    await page.keyboard.type("42");
    await page.keyboard.press("Enter");
    await expect(question).toBeHidden();
    expect(await now(page)).toMatchObject({ mode: "car", car: { taken }, quiz: { away: false } });
  });

  const left = (await now(page)).car;
  await test.step("a bicycle takes the player who walks up to it", async () => {
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("walk");
    const { bikes } = await now(page);
    const bike = bikes.places.find(({ kind }) => kind === "station");
    if (!bike) throw new Error("no bicycle at the station");
    await put(page, "walker", beside(bike, 4.5, 0, Math.PI));
    await ticksPassed(page, await ticks(page), 30);
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await now(page)).bikes.riding).toBeDefined();
    await page.keyboard.up("KeyW");
    expect(await now(page)).toMatchObject({ mode: "car", car: { vehicle: "bicycle" } });
  });

  const [start] = GATES;
  if (!start) throw new Error("no start line");
  await test.step("E starts a race on it and stops it, without a time", async () => {
    await put(page, "car", beside(start, -8, 0));
    await expect.poll(async () => (await now(page)).race.offer).toBe("start");
    await page.keyboard.press("KeyE");
    expect((await now(page)).race).toMatchObject({ track: "short", holds: true });
    await expect.poll(async () => (await now(page)).race.holds).toBe(false);
    expect((await now(page)).car.vehicle).toBe("bicycle");
    await page.keyboard.press("KeyE");
    expect((await now(page)).race).toMatchObject({ track: undefined, result: undefined });
  });

  await test.step("off the bicycle the taken car is the player's again, and S brings it", async () => {
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("walk");
    const off = await now(page);
    expect(off.bikes.riding).toBeUndefined();
    expect(off.bikes.moved).toHaveLength(1);
    expect(off.car.taken).toBe(taken);
    expect(apart(off.car, left)).toBeLessThan(1);
    // A short tap, at once, so that a slow machine does not hold the key.
    await page.evaluate(() => {
      for (const type of ["keydown", "keyup"])
        window.dispatchEvent(new KeyboardEvent(type, { code: "KeyS", cancelable: true }));
    });
    await expect
      .poll(async () => {
        const { car, player } = await now(page);
        return apart(car, player);
      })
      .toBeLessThan(8);
    expect((await now(page)).car.taken).toBe(taken);
  });
  expect(errors).toEqual([]);
});
