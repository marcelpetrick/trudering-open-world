// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-054: the minimap shows the streets around the player, follows the walk and the drive, and
// N or the touch Map button shows and hides it. REQ-062: it turns, so that the way ahead is up.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./helpers/test";
import type { MinimapState } from "../../src/ui/minimap";
import { coveredControls, overlaps, withoutPicture } from "./helpers/layout";
import { drawnNow, holdFor, ticks, ticksPassed } from "./helpers/simTime";

async function load(page: Page, search = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`./${search}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

/** The map state together with the poses of the game, read in the same instant. */
async function read(page: Page) {
  const state = await page.evaluate(() => {
    const [map, game] = [window.__minimap, window.__game];
    return (
      map &&
      game && {
        map: { ...map } satisfies MinimapState,
        mode: game.mode,
        player: { ...game.player },
        car: { x: game.car.x, z: game.car.z },
      }
    );
  });
  if (!state) throw new Error("window.__minimap or window.__game is not set");
  return state;
}

const picture = (page: Page) => page.getByRole("img", { name: /^Map of the streets around you/ });

/** The choice "Map turns with me" is off (REQ-062), as after a visit to the options. */
const northUp = (page: Page) =>
  page.addInitScript(() => localStorage.setItem("trudering-open-world.map-turns", "0"));

/** For the tests that read the map and the page. MINIMAP_SCREENSHOTS asks for the game behind it. */
const mapOnly = async (page: Page) => {
  if (!process.env.MINIMAP_SCREENSHOTS) await withoutPicture(page);
};

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

test("REQ-054 a desktop shows the map in a corner; N hides and shows it, not in an overlay", async ({
  page,
}) => {
  await mapOnly(page);
  const errors = await load(page);
  const map = picture(page);
  await expect(map).toBeVisible();
  const box = await map.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("no map box");
  expect([box.width, box.height]).toEqual([200, 200]);
  // The lower right corner, clear of the HUD boxes.
  expect(viewport.width - box.x - box.width).toBeLessThan(32);
  expect(viewport.height - box.y - box.height).toBeLessThan(32);
  for (const selector of ["header", "footer"]) {
    const hud = await page.locator(selector).boundingBox();
    if (!hud) throw new Error(`no ${selector}`);
    expect(overlaps(box, hud), selector).toBe(false);
  }
  await expect(page.locator("#minimap-button")).toBeHidden();
  if (process.env.MINIMAP_SCREENSHOTS) {
    await drawnNow(page);
    await page.screenshot({ path: `${process.env.MINIMAP_SCREENSHOTS}/minimap.png` });
  }

  await page.keyboard.press("KeyN");
  await expect(map).toBeHidden();
  expect((await read(page)).map.shown).toBe(false);
  await page.keyboard.press("KeyN");
  await expect(map).toBeVisible();

  // Help, About and Sources keep the key to themselves.
  for (const [name, key] of [
    ["Help", "KeyH"],
    ["About", "KeyI"],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await page.keyboard.press("KeyN");
    expect((await read(page)).map.shown, name).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name })).toBeHidden();
  }
  await page.getByRole("button", { name: "Sources", exact: true }).click();
  await page.keyboard.press("KeyN");
  expect((await read(page)).map.shown).toBe(true);
  expect(errors).toEqual([]);
});

test("REQ-054 the map draws Turnerstraße where the street data has it, north up", async ({
  page,
}) => {
  await mapOnly(page);
  await northUp(page);
  await load(page);
  await drawnNow(page);
  const { streets } = JSON.parse(
    readFileSync(
      new URL("../../web/public/world/turnerschule/signs.json", import.meta.url),
      "utf8",
    ),
  ) as { streets: { name: string; points: [number, number][] }[] };
  const points = streets
    .filter(({ name }) => name === "Turnerstraße")
    .flatMap((street) => street.points);
  const sampled = await page.evaluate((places) => {
    const map = window.__minimap;
    const canvas = document.querySelector<HTMLCanvasElement>("#minimap");
    const context = canvas?.getContext("2d");
    if (!map?.player || !canvas || !context) throw new Error("no map");
    const { player, pixelsPerMetre } = map;
    const { data, width } = context.getImageData(0, 0, canvas.width, canvas.height);
    const opaque = (x: number, y: number) => (data[4 * (y * width + x) + 3] ?? 0) > 200;
    /** Share of the places in reach that are drawn as street; flip mirrors the map. */
    const share = (flipX: number, flipZ: number) => {
      const hits = places.flatMap(([x, z]) => {
        const px = Math.floor(width / 2 + flipX * (x - player.x) * pixelsPerMetre);
        const py = Math.floor(width / 2 + flipZ * (z - player.z) * pixelsPerMetre);
        // Leave out the markers in the middle.
        if (Math.hypot(px - width / 2, py - width / 2) < width / 12) return [];
        return px >= 0 && py >= 0 && px < width && py < width ? [opaque(px, py)] : [];
      });
      return { places: hits.length, share: hits.filter(Boolean).length / hits.length };
    };
    let covered = 0;
    for (let index = 3; index < data.length; index += 4) if ((data[index] ?? 0) > 200) covered++;
    return {
      north: share(1, 1),
      mirrored: [share(-1, 1).share, share(1, -1).share, share(-1, -1).share],
      covered: covered / (width * width),
    };
  }, points);
  console.log(`Minimap streets: ${JSON.stringify(sampled)}`);
  expect(sampled.north.places).toBeGreaterThan(10);
  expect(sampled.north.share).toBeGreaterThan(0.95);
  for (const share of sampled.mirrored) expect(share).toBeLessThan(0.7);
  // Streets, not a filled square and not an empty one.
  expect(sampled.covered).toBeGreaterThan(0.05);
  expect(sampled.covered).toBeLessThan(0.4);
});

test("REQ-054 the map follows the walk and the drive and marks the red car", async ({ page }) => {
  // Software WebGL on a busy machine draws a frame only every few seconds.
  test.setTimeout(240_000);
  await mapOnly(page);
  await northUp(page);
  const errors = await load(page, "?teleport");
  await drawnNow(page);
  const start = await read(page);
  expect(start.map.player).toEqual(start.player);
  expect(start.map.tiles).toBeGreaterThan(4);
  expect(start.map.car?.inside).toBe(true);

  // Walk away from the car, which stands ahead of the start.
  await holdFor(page, "KeyS", 3);
  await drawnNow(page);
  const walked = await read(page);
  expect(distance(walked.player, start.player)).toBeGreaterThan(2);
  if (!walked.map.player) throw new Error("no place on the map");
  expect(distance(walked.map.player, start.player)).toBeGreaterThan(2);

  // 200 m east of the walker the car stands to the right on the map; 500 m away at its edge.
  const place = async (east: number) => {
    const { player } = await read(page);
    await page.evaluate(
      ([x, z]) => {
        const { __teleport: teleport } = window as unknown as {
          __teleport: (who: "car", x: number, z: number, heading: number) => void;
        };
        teleport("car", x, z, 0);
      },
      [player.x + east, player.z] as const,
    );
    await drawnNow(page);
    return (await read(page)).map.car;
  };
  const right = await place(200);
  expect(right?.inside).toBe(true);
  expect(right?.x).toBeGreaterThan(160);
  expect(right?.x).toBeLessThan(172);
  expect(right?.y).toBeCloseTo(100, 0);
  expect(await place(500)).toMatchObject({ x: 194, inside: false });

  // In the car the map is centred on the car and moves with it.
  await place(2.5);
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await drawnNow(page);
  const entered = await read(page);
  await page.keyboard.down("KeyW");
  await ticksPassed(page, await ticks(page), 120);
  await page.keyboard.up("KeyW");
  await drawnNow(page);
  const driven = await read(page);
  if (!driven.map.player) throw new Error("no place on the map");
  expect(distance(driven.map.player, entered.car)).toBeGreaterThan(1);
  expect(driven.map.car).toEqual({ x: 100, y: 100, inside: true });
  expect(errors).toEqual([]);
});

test("REQ-062 the map turns with the car: what lies ahead is up, and it stands still at rest", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await mapOnly(page);
  const errors = await load(page, "?teleport");
  await drawnNow(page);
  await expect(picture(page)).toHaveAccessibleName(/the way ahead up$/);
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, -2.4]) {
    await page.evaluate((way) => {
      const car = window.__game?.car;
      const { __teleport: teleport } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number) => void;
      };
      if (car) teleport("car", car.x, car.z, way);
    }, heading);
    /** How far the way that is up is from the heading of the car, over the short side. */
    const off = () =>
      page.evaluate(() => {
        const [up, car] = [window.__minimap?.up, window.__game?.car.heading];
        if (up === undefined || car === undefined) return Infinity;
        return Math.abs(Math.atan2(Math.sin(up - car), Math.cos(up - car)));
      });
    await expect.poll(off, { timeout: 60_000 }).toBeLessThan(0.02);
    const { map } = await read(page);
    // The car is the player: it stays below the middle, in the middle from side to side.
    expect(map.car?.x).toBeCloseTo(100, 0);
    expect(map.car?.y).toBeCloseTo(124, 0);
  }
  // The map ends its turn on the heading itself; the way there can be a full turn away from it.
  const settled = () => page.evaluate(() => window.__minimap?.up === window.__game?.car.heading);
  await expect.poll(settled, { timeout: 60_000 }).toBe(true);
  const rest = (await read(page)).map.up;
  await ticksPassed(page, await ticks(page), 60);
  expect((await read(page)).map.up).toBe(rest);
  expect(errors).toEqual([]);
});

test("REQ-062 on foot the view is up, whichever way the walker turns", async ({ page }) => {
  test.setTimeout(240_000);
  await mapOnly(page);
  await load(page);
  await drawnNow(page);
  const before = (await read(page)).map.up;
  await holdFor(page, "KeyD", 1);
  await drawnNow(page);
  const walked = (await read(page)).map.up;
  expect(walked).toBeCloseTo(before ?? NaN, 6);
  // A drag of 200 pixels to the right turns the view by 1 rad to the right.
  await page.mouse.move(500, 400);
  await page.mouse.down();
  await page.mouse.move(700, 400, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => ((await read(page)).map.up ?? NaN) - (before ?? NaN), { timeout: 60_000 })
    .toBeCloseTo(-1, 2);
});

test("REQ-054 the map adds no more than 2 draw calls to the 3D view", async ({ page }) => {
  test.setTimeout(240_000);
  await load(page);
  /** The fewest draw calls of a few frames in a row, so a shadow redraw does not count. */
  const calls = async () => {
    const counts: number[] = [];
    for (let frame = 0; frame < 3; frame++) {
      await drawnNow(page);
      counts.push((await page.evaluate(() => window.__game?.render.calls)) ?? NaN);
    }
    return Math.min(...counts);
  };
  await expect(picture(page)).toBeVisible();
  const withMap = await calls();
  await page.keyboard.press("KeyN");
  await expect(picture(page)).toBeHidden();
  const without = await calls();
  console.log(`Draw calls: ${withMap} with the map, ${without} without.`);
  expect(without).toBeGreaterThan(0);
  // A 2D canvas adds no WebGL call. This check guards against a later move of the map into the
  // 3D scene.
  expect(withMap - without).toBeLessThanOrEqual(2);
});

/** The map stands inside the HUD box, beside its text and buttons. */
async function expectMapBesideText(page: Page) {
  const boxOf = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`no box: ${selector}`);
    return box;
  };
  const [map, header] = [await boxOf("#minimap"), await boxOf("header")];
  expect(map.x).toBeGreaterThanOrEqual(header.x);
  expect(map.y).toBeGreaterThanOrEqual(header.y);
  expect(map.x + map.width).toBeLessThanOrEqual(header.x + header.width);
  expect(map.y + map.height).toBeLessThanOrEqual(header.y + header.height);
  for (const selector of ["#street", "#minimap-button", "#mission", "#car-health"]) {
    for (const element of await page.locator(`header ${selector}`).all()) {
      const box = await element.boundingBox();
      if (box) expect(overlaps(map, box), selector).toBe(false);
    }
  }
}

for (const [name, viewport] of [
  // A small phone with the browser bars showing.
  ["upright", { width: 375, height: 553 }],
  ["sideways", { width: 750, height: 340 }],
] as const) {
  test.describe(`a phone held ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

    test("REQ-054 starts without the map; the Map button shows it clear of the controls", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await mapOnly(page);
      const errors = await load(page, "?teleport");
      // The buttons follow a HUD box of a new height one frame later.
      const controlsFollow = async () => {
        for (let frame = 0; frame < 2; frame++) await drawnNow(page);
      };
      const map = picture(page);
      const button = page.getByRole("button", { name: "Map", exact: true });
      await expect(button).toBeVisible();
      await expect(map).toBeHidden();
      await button.tap();
      await expect(map).toBeVisible();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await drawnNow(page);

      await expectMapBesideText(page);
      const onFoot = await coveredControls(page);
      expect(onFoot.count).toBeGreaterThan(8);
      expect(onFoot.pairs).toEqual([]);
      await page.screenshot({ path: test.info().outputPath(`minimap-${name}-walk.png`) });

      // The stick moves the player on the map too.
      const before = await read(page);
      const cdp = await page.context().newCDPSession(page);
      const thumb = { x: viewport.width * 0.15, y: viewport.height - 70 };
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: y === undefined ? [] : [{ id: 1, x: thumb.x, y }],
        });
      await touch("touchStart", thumb.y);
      await touch("touchMove", thumb.y + 60);
      await ticksPassed(page, await ticks(page), 120);
      await touch("touchEnd");
      await drawnNow(page);
      const after = await read(page);
      if (!after.map.player) throw new Error("no place on the map");
      expect(distance(after.map.player, before.player)).toBeGreaterThan(1);

      // In the car the pedals and the health bar need room too.
      await page.evaluate(({ x, z }) => {
        const { __teleport: teleport } = window as unknown as {
          __teleport: (who: "car", x: number, z: number, heading: number) => void;
        };
        teleport("car", x + 2.5, z, 0);
      }, after.player);
      await page.getByRole("button", { name: "Get in the car" }).tap();
      // The bar shows for a damaged car alone (REQ-079).
      await page.locator("#car-health").evaluate((bar) => {
        bar.classList.remove("whole");
        bar.style.setProperty("display", "flex", "important");
      });
      await expect(page.locator("#car-health")).toBeVisible();
      await controlsFollow();
      await expectMapBesideText(page);
      const withMap = await coveredControls(page);
      await page.screenshot({ path: test.info().outputPath(`minimap-${name}-car.png`) });

      await button.tap();
      await expect(map).toBeHidden();
      await controlsFollow();
      // The map pushes no button under another one.
      const without = await coveredControls(page);
      console.log(`Covered in the car: ${JSON.stringify({ withMap, without })}`);
      expect(without.count).toBeGreaterThan(9);
      expect(without.pairs).toEqual([]);
      expect(withMap).toEqual(without);
      expect(errors).toEqual([]);
    });
  });
}
