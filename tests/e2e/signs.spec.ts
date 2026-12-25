// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-016: street-name signs stand at the junctions and the HUD shows the street name.
import { readFileSync } from "node:fs";
import { expect, test, type Page, type TestInfo } from "./helpers/test";
import { worldAddress } from "./helpers/worldRoute";
import { createStreetLookup } from "../../src/signs/streetLookup";

type Point = readonly [number, number];

interface SignsFile {
  signs: { x: number; z: number; plates: { name: string; heading: number }[] }[];
  streets: { name: string; points: Point[] }[];
}

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const world = readJson("../../web/public/world/turnerschule/signs.json") as SignsFile;
const manifest = readJson("../../web/public/world/turnerschule/manifest.json") as {
  spawn: { player: number[] };
};
const [spawnX = NaN, , spawnZ = NaN] = manifest.spawn.player;
const nearest = createStreetLookup(world.streets);

/** Metres from (x, z) to the nearest street line of signs.json. */
function streetDistance(x: number, z: number): number {
  let best = Infinity;
  for (const { points } of world.streets) {
    points.forEach(([bx, bz], i) => {
      const [ax, az] = points[i - 1] ?? [bx, bz];
      const [dx, dz] = [bx - ax, bz - az];
      const length = dx * dx + dz * dz;
      const t =
        length === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / length));
      best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
    });
  }
  return best;
}

const linesOf = (name: string) => world.streets.filter((street) => street.name === name);
const along = ([x, z]: Point, [tx, tz]: Point, metres: number): Point => {
  const length = Math.hypot(tx - x, tz - z);
  return [x + ((tx - x) / length) * metres, z + ((tz - z) / length) * metres];
};
/** Walker heading toward a point: 0 faces +z, the direction is (sin, cos). */
const headingTo = ([x, z]: Point, [tx, tz]: Point) => Math.atan2(tx - x, tz - z);

/** The vertex shared by Turnerstraße and Reiherweg next to the spawn, and the next points. */
function spawnJunction() {
  for (const reiherweg of linesOf("Reiherweg")) {
    for (const [i, point] of reiherweg.points.entries()) {
      for (const turner of linesOf("Turnerstraße")) {
        const j = turner.points.findIndex(([x, z]) => x === point[0] && z === point[1]);
        if (j < 0 || Math.hypot(point[0] - spawnX, point[1] - spawnZ) > 15) continue;
        const onReiherweg = reiherweg.points[i + 1] ?? reiherweg.points[i - 1];
        const onTurner = turner.points[j + 1] ?? turner.points[j - 1];
        if (onReiherweg && onTurner) return { junction: point, onReiherweg, onTurner };
      }
    }
  }
  throw new Error("signs.json has no Turnerstraße/Reiherweg junction near the spawn.");
}

/** The grid point nearest the spawn that lies more than 40 m from every street line. */
function farFromStreets(): Point {
  const candidates: Point[] = [];
  for (let x = -600; x <= 600; x += 10) {
    for (let z = -600; z <= 600; z += 10) {
      if (streetDistance(x, z) > 40) candidates.push([x, z]);
    }
  }
  const distance = ([x, z]: Point) => Math.hypot(x - spawnX, z - spawnZ);
  const [best] = candidates.sort((a, b) => distance(a) - distance(b));
  if (!best) throw new Error("No point of the slice is 40 m from every street.");
  return best;
}

interface StreetSigns {
  posts: number;
  drawn: { posts: number; plates: number };
  plateFrames: number;
}

/** (window as unknown as SignsWindow).__streetSigns, declared in src/signs/wire.ts for the page. */
interface SignsWindow {
  __streetSigns?: StreetSigns & {
    screenPoint(x: number, z: number, height: number): { x: number; y: number; inView: boolean };
  };
}

const streetSigns = (page: Page) =>
  page.evaluate(() => {
    const signs = (window as unknown as SignsWindow).__streetSigns;
    return signs && { posts: signs.posts, drawn: signs.drawn, plateFrames: signs.plateFrames };
  }) as Promise<StreetSigns | undefined>;

/** Opens the page and waits for the first frame. failedLoads: a test that breaks a file on purpose. */
async function start(page: Page, path = "./", failedLoads = false) {
  const errors: string[] = [];
  const warnings: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // A failed request logs "Failed to load resource"; only the tests that cause it allow it.
    const failedLoad = message.text().startsWith("Failed to load resource");
    if (message.type() === "error" && !(failedLoads && failedLoad)) errors.push(message.text());
    if (message.type() === "warning") warnings.push(message.text());
  });
  await page.goto(path);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return { errors, warnings };
}

type Who = "walker" | "car";
const teleport = (page: Page, who: Who, [x, z]: Point, heading: number) =>
  page.evaluate(
    ({ who, x, z, heading }) =>
      (
        window as unknown as { __teleport: (w: Who, x: number, z: number, h: number) => void }
      ).__teleport(who, x, z, heading),
    { who, x, z, heading },
  );

/** Saves the screenshot with the test results, and in E2E_SCREENSHOT_DIR when that is set. */
async function shoot(page: Page, testInfo: TestInfo, name: string) {
  const screenshot = await page.screenshot({ path: testInfo.outputPath(name) });
  await testInfo.attach(name, { body: screenshot, contentType: "image/png" });
  const folder = process.env.E2E_SCREENSHOT_DIR;
  if (folder) await page.screenshot({ path: `${folder}/${name}` });
  return screenshot;
}

/** Pixels in a square of 2 * reach + 1 around (x, y) whose colour is the dark plate blue. */
async function plateBluePixels(page: Page, png: Buffer, x: number, y: number, reach: number) {
  return page.evaluate(
    async ({ data, x, y, reach }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) return -1;
      context.drawImage(image, 0, 0);
      const size = 2 * reach + 1;
      const { data: rgba } = context.getImageData(
        Math.round(x) - reach,
        Math.round(y) - reach,
        size,
        size,
      );
      let count = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const [r = 0, g = 0, b = 0] = rgba.subarray(i, i + 3);
        if (b > r + 30 && b > g + 20 && r < 110) count += 1;
      }
      return count;
    },
    { data: png.toString("base64"), x, y, reach },
  );
}

test("the post at the spawn junction is drawn and the HUD names Turnerstraße (step a)", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000); // Load the spawn view and the fixed view of the post; slow on CI.
  // The post is found by its street names near the spawn, not by exact coordinates.
  const posts = world.signs.filter(
    ({ x, z, plates }) =>
      Math.hypot(x - spawnX, z - spawnZ) < 10 &&
      plates
        .map(({ name }) => name)
        .sort()
        .join() === "Reiherweg,Turnerstraße",
  );
  expect(posts).toHaveLength(1);
  const [post] = posts;

  const { errors } = await start(page);
  expect((await streetSigns(page))?.posts).toBe(world.signs.length);
  expect(world.signs.length).toBeGreaterThan(100);
  // The plates reach the renderer: three.js reports each frame that drew them.
  await expect.poll(async () => (await streetSigns(page))?.plateFrames).toBeGreaterThan(0);
  const drawn = (await streetSigns(page))?.drawn;
  expect(drawn?.posts).toBeGreaterThanOrEqual(1);
  // Two plates per street, one on each side of the pole.
  expect(drawn?.plates).toBeGreaterThanOrEqual(4);

  // Step (a): at the spawn point on Turnerstraße the HUD shows its name.
  await expect(page.locator("#street")).toHaveText("Turnerstraße");
  // Look back at the post from Turnerstraße, 15 m away and clear of the junction trees.
  const sign: Point = [post?.x ?? NaN, post?.z ?? NaN];
  const [eyeX, eyeZ] = along(sign, [-93, -83], 15);
  await page.goto(`./?view=${[eyeX, 18, eyeZ, sign[0], 16.4, sign[1]].join(",")}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const screenshot = await shoot(page, testInfo, "signs-hud.png");

  // The known post shows on screen: its upper plate is dark blue where the camera sees it.
  const spot = await page.evaluate(
    ([x, z]) => (window as unknown as SignsWindow).__streetSigns?.screenPoint(x, z, 2.66),
    sign,
  );
  expect(spot?.inView).toBe(true);
  expect(
    await plateBluePixels(page, screenshot, spot?.x ?? NaN, spot?.y ?? NaN, 12),
  ).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test("the HUD follows a walk onto Reiherweg and is empty far from every street (steps b, c)", async ({
  page,
}) => {
  const { junction, onReiherweg, onTurner } = spawnJunction();
  const start3m = along(junction, onTurner, 3);
  const target = along(junction, onReiherweg, 15);
  expect(nearest(...start3m)).toBe("Turnerstraße");
  expect(nearest(...target)).toBe("Reiherweg");

  const { errors } = await start(page, "./?teleport");
  await teleport(page, "walker", start3m, headingTo(start3m, target));
  await expect(page.locator("#street")).toHaveText("Turnerstraße");

  // Step (b): walk toward Reiherweg until the HUD changes, then check where the walker is.
  await page.keyboard.down("KeyW");
  await expect(page.locator("#street")).toHaveText("Reiherweg", { timeout: 20_000 });
  await page.keyboard.up("KeyW");
  const walked = await page.evaluate(() => ({ ...window.__game?.player }));
  const at: Point = [walked.x ?? NaN, walked.z ?? NaN];
  expect(Math.hypot(at[0] - start3m[0], at[1] - start3m[1])).toBeGreaterThan(1);
  expect(nearest(...at)).toBe("Reiherweg");

  // Step (c): more than 25 m from every named street the HUD shows no name.
  const far = farFromStreets();
  expect(streetDistance(...far)).toBeGreaterThan(25);
  await teleport(page, "walker", far, 0);
  await expect(page.locator("#street")).toHaveText("");
  expect(errors).toEqual([]);
});

test("while driving, the HUD names the street of the car, not of the walker (step d)", async ({
  page,
}) => {
  const { junction, onReiherweg } = spawnJunction();
  const road = along(junction, onReiherweg, 15);
  const { errors } = await start(page, "./?teleport");
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await expect(page.locator("#street")).toHaveText("Turnerstraße");

  // The walker stays parked on Turnerstraße; the car moves to Reiherweg and drives on.
  const heading = Math.atan2(onReiherweg[0] - junction[0], onReiherweg[1] - junction[1]);
  await teleport(page, "car", road, heading);
  await page.keyboard.down("KeyW");
  await expect(page.locator("#street")).toHaveText("Reiherweg", { timeout: 20_000 });
  await page.keyboard.up("KeyW");
  const car = await page.evaluate(() => ({ ...window.__game?.car }));
  expect(nearest(car.x ?? NaN, car.z ?? NaN)).toBe("Reiherweg");
  const walker = await page.evaluate(() => ({ ...window.__game?.player }));
  expect(nearest(walker.x ?? NaN, walker.z ?? NaN)).toBe("Turnerstraße");
  expect(errors).toEqual([]);
});

test("the game starts without signs when signs.json cannot be loaded", async ({
  page,
  missing,
}) => {
  missing.push("signs.json");
  await page.route(worldAddress("signs.json"), (route) =>
    route.fulfill({ status: 500, body: "down" }),
  );
  const { errors, warnings } = await start(page, "./", true);
  expect((await streetSigns(page))?.posts).toBe(0);
  await expect(page.locator("#street")).toHaveText("");
  expect(warnings).toContainEqual(expect.stringMatching(/^Street signs are off: .*HTTP 500/));
  expect(errors).toEqual([]);
});

test("the game starts without signs when the manifest lists no signs.json", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await page.route("**/manifest.json", async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as { files: Record<string, string> };
    delete json.files.signs;
    await route.fulfill({ response, json });
  });
  const { errors, warnings } = await start(page);
  expect((await streetSigns(page))?.posts).toBe(0);
  expect(requests.filter((path) => /signs\.json$|undefined$/.test(path))).toEqual([]);
  expect(warnings.filter((text) => text.startsWith("Street signs"))).toEqual([]);
  expect(errors).toEqual([]);
});
