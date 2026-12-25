// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the game does not crash: an error in one part, files that are missing or broken, blocked
// storage, blocked sound, a long rest in the background and a window without a size. The lost
// graphics context is in context_lost.spec.ts.
import { expect, test, type Page } from "./helpers/test";
import { goesOn, moves, open, player, SLOW } from "./helpers/guard";
import { place, toDoor } from "./helpers/house";
import { withoutPicture } from "./helpers/layout";

test.describe.configure({ timeout: 600_000 });

const caught = (page: Page, part: string) =>
  page.evaluate(
    (part) => window.__guard?.caught.find((one) => one.part === part)?.count ?? 0,
    part,
  );

/** The next piece of work of the part throws; waits until the guard has caught it. */
async function breaks(page: Page, part: string, times = 1) {
  await page.evaluate((part) => window.__guard?.breakNext?.(part), part);
  await expect.poll(() => caught(page, part), { timeout: 120_000 }).toBe(times);
}

const FRAME_PARTS = ["sound", "effects", "people", "police", "errands", "maps", "speedometer"];

test("REQ-080 each part breaks, and the player still walks and drives", async ({
  page,
  allowed,
}) => {
  allowed.push(...FRAME_PARTS, "cats", "houses");
  await withoutPicture(page);
  await open(page, "?teleport&volume=0&npc=1");

  await test.step("a window of 0 x 0 for a moment", async () => {
    const resize = (sides: readonly (readonly [string, number])[]) =>
      page.evaluate((sides) => {
        const before = sides.map(([side]) => [side, Reflect.get(window, side) as number] as const);
        for (const [side, value] of sides)
          Object.defineProperty(window, side, { value, configurable: true });
        window.dispatchEvent(new Event("resize"));
        return before;
      }, sides);
    const before = await resize([
      ["innerWidth", 0],
      ["innerHeight", 0],
    ]);
    await goesOn(page);
    expect(await page.evaluate(() => window.__game?.camera.fov)).toBeGreaterThan(0);
    await resize(before);
    await goesOn(page, 1);
  });

  await test.step("a house puts the player back in front of its door", async () => {
    await toDoor(page);
    const before = await player(page);
    await expect(page.locator("#door-hint")).toHaveText(/^Press E to go in/, SLOW);
    await page.keyboard.press("KeyE");
    const phase = () => page.evaluate(() => window.__game?.inside?.phase);
    await expect.poll(phase, SLOW).toBe("inside");
    await breaks(page, "houses");
    await expect.poll(phase, SLOW).toBe("outside");
    const after = await player(page);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(3);
    await moves(page, 0.5);
  });

  await test.step("each part of the frame once", async () => {
    await expect(page.locator("#minimap")).toHaveCount(1);
    const muted = await page.evaluate(() => window.__game?.audio.muted);
    for (const part of [...FRAME_PARTS, "cats"]) {
      await breaks(page, part);
      await goesOn(page, 1);
    }
    // These start again; the maps and the speedometer stay away.
    const parts = await page.evaluate(() => ({
      police: window.__game?.police?.phase,
      errands: window.__game?.missions !== undefined,
      people: window.__game?.npc !== undefined,
      muted: window.__game?.audio.muted,
    }));
    expect(parts).toEqual({ police: "idle", errands: true, people: true, muted });
    await expect(page.locator("#minimap, #speedometer")).toHaveCount(0);
    await moves(page, 1);
    const { x, z } = await player(page);
    await page.evaluate(
      ([x, z]) => {
        const { __teleport } = window as unknown as {
          __teleport: (who: "car", x: number, z: number, heading: number) => void;
        };
        __teleport("car", x + 3, z, 0);
      },
      [x, z] as const,
    );
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await player(page)).mode, SLOW).toBe("car");
    await moves(page, 3);
  });

  await test.step("a part that breaks in every frame goes off for good", async () => {
    await breaks(page, "errands", 2);
    expect(await page.evaluate(() => window.__game?.missions !== undefined)).toBe(true);
    // The errands ask in every frame whether the touch buttons show; so does the hint at the doors.
    await page.evaluate(() => {
      document.body.classList.contains = () => {
        throw new Error("broken on purpose");
      };
    });
    await expect
      .poll(() => page.evaluate(() => window.__game?.missions === undefined), SLOW)
      .toBe(true);
    await goesOn(page);
    expect(await caught(page, "errands")).toBe(3);
  });
});

const MISSING = { status: 404, body: "" };

/** Answers each of these files with an error or a page, and notes which ones the game asked for. */
async function without(page: Page, files: readonly string[], answer = MISSING) {
  const asked = new Set<string>();
  await page.route(
    (url) => files.some((file) => url.pathname.includes(file)),
    (route) => {
      const path = new URL(route.request().url()).pathname;
      for (const file of files) if (path.includes(file)) asked.add(file);
      return route.fulfill(answer);
    },
  );
  return asked;
}

test("REQ-080 the game starts without its lanes, its shops, its pictures and its lists", async ({
  page,
  allowed,
}) => {
  allowed.push("files");
  await withoutPicture(page);
  const files = [
    ...["roadgraph.json", "shops.json", "textures/roads/", "ground.", "textures/trees/"],
    ...["building-appearance", "signs.json", "streetlife.json", "tree-landclass"],
    // Only the high quality loads this one, the map of grass and forest.
    "landclass.png",
  ];
  const asked = await without(page, files);
  const sports = await without(page, ["/sports.bin"], { status: 200, body: "<!doctype html>" });
  await open(page, "?teleport&volume=0&quality=high");
  await moves(page, 1);
  expect([...asked].sort()).toEqual([...files].sort());

  await test.step("a broken sports ground leaves the photo of the ground", async () => {
    const before = await caught(page, "files");
    expect([...sports]).toEqual([]);
    // It loads when the player comes near.
    await place(page, -2160, -378, 0);
    await expect.poll(() => sports.size, SLOW).toBe(1);
    await expect.poll(() => caught(page, "files"), SLOW).toBeGreaterThan(before);
    await moves(page, 1);
  });
});

test("REQ-080 the game runs without roads, trees, rooms and crows, with blocked storage and sound", async ({
  page,
  allowed,
}) => {
  allowed.push("files");
  await withoutPicture(page);
  const start = ["roads.bin.gz", "trees.bin"];
  const asked = await without(page, start);
  const modules: string[] = [];
  await page.route(
    (url) => /\/assets\/open-.*\.js$/.test(url.pathname),
    (route) => {
      modules.push(route.request().url());
      return route.fulfill(MISSING);
    },
  );
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    Object.defineProperty(window, "AudioContext", {
      value: function () {
        throw new DOMException("blocked", "NotAllowedError");
      },
    });
    // A page in the background gets no frames; here the clock of the frames jumps.
    const next = window.requestAnimationFrame.bind(window);
    const rest = { ms: 0 };
    window.requestAnimationFrame = (frame) => next((time) => frame(time + rest.ms));
    Object.assign(window, { __rest: rest });
  });
  await open(page);
  expect([...asked].sort()).toEqual(start);
  const atStart = await caught(page, "files");
  expect(atStart).toBeGreaterThanOrEqual(start.length);

  await test.step("a key starts the sound, and U stores the choice", async () => {
    await page.keyboard.press("KeyU");
    await page.keyboard.press("KeyU");
    await moves(page, 1);
  });

  await test.step("eight hours in the background", async () => {
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await player(page)).mode, SLOW).toBe("car");
    await moves(page, 3);
    const before = await player(page);
    await page.evaluate(() => {
      (window as unknown as { __rest: { ms: number } }).__rest.ms = 8 * 3_600_000;
    });
    await goesOn(page, 1);
    const after = await player(page);
    // Eight hours are 1.7 million steps; one frame simulates half a second at most.
    expect(after.ticks - before.ticks).toBeLessThan(30 * 60);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(200);
    await goesOn(page);
    await expect
      .poll(async () => {
        await page.keyboard.press("KeyF");
        return (await player(page)).mode;
      }, SLOW)
      .toBe("walk");
  });

  await test.step("a door stays shut", async () => {
    await toDoor(page);
    await expect(page.locator("#door-hint")).toHaveText(/^Press E to go in/, SLOW);
    await page.keyboard.press("KeyE");
    await expect.poll(() => caught(page, "files"), SLOW).toBeGreaterThan(atStart);
    await expect
      .poll(() => page.evaluate(() => window.__game?.inside?.phase), SLOW)
      .toBe("outside");
  });

  await test.step("the sports ground has no crows", async () => {
    const before = await caught(page, "files");
    // They load when the player comes near. A player near the door may ask for the rooms again, so
    // the module files count, not the problems.
    await place(page, -2160, -378, 0);
    await expect.poll(() => new Set(modules).size, SLOW).toBe(2);
    await expect.poll(() => caught(page, "files"), SLOW).toBeGreaterThan(before);
    await moves(page, 1);
  });
});

for (const [name, file, answer] of [
  ["a missing manifest", "manifest.json", { status: 404, body: "" }],
  ["a page in place of the manifest", "manifest.json", { status: 200, body: "<!doctype html>" }],
  ["a cut terrain", "terrain.bin.gz", { status: 200, body: "\u001f" }],
  ["missing houses", "buildings.glb.gz", { status: 404, body: "" }],
  ["empty walls", "collision.bin", { status: 200, body: "" }],
] as const) {
  test(`REQ-080 ${name}: the game says that it cannot start`, async ({ page }) => {
    await page.route(
      (url) => url.pathname.endsWith(`/${file}`),
      (route) => route.fulfill(answer),
    );
    await page.goto("./");
    const box = page.getByRole("alert");
    await expect(box).toContainText(/The game cannot start\. The .+ did not load\./, SLOW);
    await expect(box.getByRole("button", { name: "Load again" })).toBeVisible();
  });
}

for (const chunk of ["index", "three"]) {
  test(`REQ-080 the page says so when the program file "${chunk}" is missing`, async ({ page }) => {
    await page.route(
      (url) => url.pathname.includes(`/assets/${chunk}-`) && url.pathname.endsWith(".js"),
      (route) => route.fulfill({ status: 404, body: "" }),
    );
    await page.goto("./");
    await expect(page.locator("#status")).toContainText("The game did not load", SLOW);
  });
}
