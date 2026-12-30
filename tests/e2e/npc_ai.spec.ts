// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: traffic cars and people react to the player in the real game (production build,
// real time, seed 1). The test hook shows each NPC's state and the latest reactions.
import { expect, test, type Page } from "./helpers/test";
import { MAX_CALLS } from "./helpers/budget";

type Npc = NonNullable<NonNullable<Window["__game"]>["npc"]>;
type Who = "walker" | "car";

async function start(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./?npc=1&teleport");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  // The player gets into the car at the spawn; teleports then move the car with them.
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  return errors;
}

async function npc(page: Page): Promise<Npc> {
  const state = await page.evaluate(() => window.__game?.npc);
  if (!state) throw new Error("the NPC layer is off");
  return state;
}

const teleport = (page: Page, x: number, z: number, heading: number, speed = 0) =>
  page.evaluate(
    ({ x, z, heading, speed }) =>
      (
        window as unknown as {
          __teleport: (w: Who, x: number, z: number, h: number, v: number) => void;
        }
      ).__teleport("car", x, z, heading, speed),
    { x, z, heading, speed },
  );

/** Sideways distance of (x, z) from the line through `from` with heading `heading`. */
function besideLine(from: { x: number; z: number }, heading: number, x: number, z: number) {
  return Math.abs((x - from.x) * Math.cos(heading) - (z - from.z) * Math.sin(heading));
}

test("REQ-028 a traffic car honks at the player's parked car, then passes or waits", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = await start(page);
  await expect
    .poll(async () => (await npc(page)).states.cars.length, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(4);
  const tried = new Set<number>();
  let honked: number | undefined;
  for (let attempt = 0; attempt < 6 && honked === undefined; attempt++) {
    // A moving car with a long stretch of its lane ahead.
    const player = await page.evaluate(() => ({ ...window.__game?.car }));
    let candidates: Npc["states"]["cars"] = [];
    await expect
      .poll(
        async () => {
          candidates = (await npc(page)).states.cars
            .filter((car) => !tried.has(car.id) && car.speed > 3 && car.room > 90)
            .sort(
              (a, b) =>
                Math.hypot(a.x - (player.x ?? 0), a.z - (player.z ?? 0)) -
                Math.hypot(b.x - (player.x ?? 0), b.z - (player.z ?? 0)),
            );
          return candidates.length;
        },
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0);
    const target = candidates[0];
    if (!target) break;
    tried.add(target.id);
    // Park 30 m ahead of it on its lane, facing the same way.
    const ahead = 30;
    await teleport(
      page,
      target.x + ahead * Math.sin(target.heading),
      target.z + ahead * Math.cos(target.heading),
      target.heading,
    );
    try {
      await expect
        .poll(
          async () =>
            (await npc(page)).events.some(
              (event) => event.kind === "honk" && event.id === target.id,
            ),
          { timeout: 25_000 },
        )
        .toBe(true);
      honked = target.id;
    } catch {
      // The lane bent away from the parked car, or the car turned off: try another one.
      console.log(`car ${target.id} did not honk; trying another`);
    }
  }
  expect(honked).toBeDefined();
  // After the honk it passes on the opposite lane when that is free, otherwise it waits, and
  // honks again now and then (REQ-078).
  let outcome = "";
  const pass = expect.poll(
    async () => {
      const { states, events } = await npc(page);
      const passed = events.some((event) => event.kind === "pass" && event.id === honked);
      outcome = passed ? "pass" : (states.cars.find((car) => car.id === honked)?.state ?? "gone");
      return passed;
    },
    { timeout: 15_000 },
  );
  await pass.toBe(true).catch(() => undefined);
  console.log(`car ${honked}: ${outcome}`);
  expect(["pass", "wait", "honk"]).toContain(outcome);
  expect((await page.evaluate(() => window.__game?.car))?.health).toBe(100);
  expect(errors).toEqual([]);
});

test("REQ-028 a person jumps aside from the player's car coming at them", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await start(page);
  await expect
    .poll(async () => (await npc(page)).states.pedestrians.length, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(6);
  const tried = new Set<number>();
  let jumped = false;
  for (let attempt = 0; attempt < 6 && !jumped; attempt++) {
    const person = (await npc(page)).states.pedestrians.find(
      (someone) => someone.state === "walk" && !tried.has(someone.id),
    );
    if (!person) break;
    tried.add(person.id);
    // The car 7 m ahead of the person on their path, coming at them at 40 km/h.
    const from = {
      x: person.x + 7 * Math.sin(person.heading),
      z: person.z + 7 * Math.cos(person.heading),
    };
    const heading = person.heading + Math.PI;
    await teleport(page, from.x, from.z, heading, 40 / 3.6);
    try {
      await expect
        .poll(
          async () =>
            (await npc(page)).events.some(
              (event) => event.kind === "flee" && event.id === person.id,
            ),
          { timeout: 5_000 },
        )
        .toBe(true);
      // The jump takes them out of the car's path (2 m from its line, plus a margin).
      await expect
        .poll(
          async () => {
            const now = (await npc(page)).states.pedestrians.find(({ id }) => id === person.id);
            return now ? besideLine(from, heading, now.x, now.z) : 0;
          },
          { timeout: 5_000 },
        )
        .toBeGreaterThan(2);
      jumped = true;
    } catch {
      console.log(`person ${person.id} did not jump; trying another`);
      await teleport(page, from.x, from.z, heading, 0);
    }
  }
  expect(jumped).toBe(true);
  const render = await page.evaluate(() => window.__game?.render);
  expect(render?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
  expect(errors).toEqual([]);
});

test("REQ-031 a person jumps clear of the car at 50 km/h, shouts and the car takes no damage", async ({
  page,
}) => {
  test.setTimeout(240_000);
  // A bubble comes with a drawn picture. Without a graphics card one of the usual size can take longer
  // than the shout.
  await page.setViewportSize({ width: 640, height: 360 });
  const errors = await start(page);
  await expect
    .poll(async () => (await npc(page)).states.pedestrians.length, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(6);
  const tried = new Set<number>();
  let result: { beside: number; gap: number; bubbles: number; shout: string | null } | undefined;
  for (let attempt = 0; attempt < 6 && !result; attempt++) {
    const person = (await npc(page)).states.pedestrians.find(
      (someone) => someone.state === "walk" && !tried.has(someone.id),
    );
    if (!person) break;
    tried.add(person.id);
    // The car 14 m ahead of the person on their path, coming at them at 50 km/h.
    const from = {
      x: person.x + 14 * Math.sin(person.heading),
      z: person.z + 14 * Math.cos(person.heading),
    };
    const heading = person.heading + Math.PI;
    await teleport(page, from.x, from.z, heading, 50 / 3.6);
    // Watch every frame for 1.5 s: the smallest gap between the car body and the person, the
    // largest distance of the person from the car's line, and the speech bubble.
    const seen = await page.evaluate(
      ({ id, from, heading }) =>
        new Promise<{ beside: number; gap: number; bubbles: number; shout: string | null }>(
          (resolve) => {
            const out = { beside: 0, gap: Infinity, bubbles: 0, shout: null as string | null };
            const end = performance.now() + 1500;
            const frame = () => {
              const game = window.__game;
              const someone = game?.npc?.states.pedestrians.find((p) => p.id === id);
              if (game && someone) {
                const { car } = game;
                const fx = Math.sin(car.heading);
                const fz = Math.cos(car.heading);
                const dx = someone.x - car.x;
                const dz = someone.z - car.z;
                const along = Math.abs(dx * fx + dz * fz) - 4.1 / 2;
                const side = Math.abs(dx * fz - dz * fx) - 1.8 / 2;
                const outside = Math.hypot(Math.max(along, 0), Math.max(side, 0));
                const gap = (outside > 0 ? outside : Math.max(along, side)) - 0.3;
                out.gap = Math.min(out.gap, gap);
                out.beside = Math.max(
                  out.beside,
                  Math.abs(
                    (someone.x - from.x) * Math.cos(heading) -
                      (someone.z - from.z) * Math.sin(heading),
                  ),
                );
                out.bubbles = Math.max(out.bubbles, game.npc?.drawnBubbles ?? 0);
                out.shout = out.shout ?? someone.shout;
              }
              if (performance.now() < end) requestAnimationFrame(frame);
              else resolve(out);
            };
            requestAnimationFrame(frame);
          },
        ),
      { id: person.id, from, heading },
    );
    // Stop the car where it is, so it hits nothing further on.
    const now = await page.evaluate(() => ({ ...window.__game?.car }));
    const health = now.health;
    await teleport(page, now.x ?? 0, now.z ?? 0, now.heading ?? 0, 0);
    const fled = (await npc(page)).events.some(
      (event) => event.kind === "flee" && event.id === person.id,
    );
    console.log(`person ${person.id}: fled ${fled}, ${JSON.stringify(seen)}, health ${health}`);
    if (fled && seen.beside > 2 && health === 100 && seen.bubbles > 0) result = seen;
  }
  expect(result).toBeDefined();
  // Out of the car's path (2 m from its line), never touched, with a bubble and a line.
  expect(result?.beside).toBeGreaterThan(2);
  expect(result?.gap).toBeGreaterThan(0);
  expect(result?.bubbles).toBeGreaterThanOrEqual(1);
  expect(result?.shout).toEqual(expect.any(String));
  // The shout reached the sound (counted while muted, as the honks).
  expect((await page.evaluate(() => window.__game?.audio))?.shouts).toBeGreaterThan(0);
  const render = await page.evaluate(() => window.__game?.render);
  expect(render?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
  expect(errors).toEqual([]);
});
