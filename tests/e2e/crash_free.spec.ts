// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the game does not crash: an error in one part, files that are missing or broken, blocked
// storage, blocked sound, a long rest in the background and a window without a size. The lost
// graphics context is in context_lost.spec.ts.
import { expect, test, type Page } from "./helpers/test";
import { goesOn, moves, open, player, playFast, SLOW, watchDraws } from "./helpers/guard";
import { place, toDoor } from "./helpers/house";
import { withoutPicture } from "./helpers/layout";
import { carShows, drive, police, startChase, teleport } from "./helpers/police";
import { allLoaded } from "./helpers/simTime";

test.describe.configure({ timeout: 600_000 });

const caught = (page: Page, part: string) =>
  page.evaluate(
    (part) => window.__guard?.caught.find((one) => one.part === part)?.count ?? 0,
    part,
  );

/** The next piece of work of the part throws; waits until the guard has caught it. */
async function breaks(page: Page, part: string) {
  const before = await caught(page, part);
  await page.evaluate((part) => window.__guard?.breakNext?.(part), part);
  await expect.poll(() => caught(page, part), { timeout: 120_000 }).toBe(before + 1);
}

const FRAME_PARTS = ["sound", "effects", "people", "police", "errands", "maps", "speedometer"];

test("REQ-080 each part breaks, and the player still walks and drives", async ({
  page,
  allowed,
}) => {
  allowed.push(...FRAME_PARTS, "cats", "houses", "subtitles", "race");
  await withoutPicture(page);
  await watchDraws(page);
  await playFast(page, 4);
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor() {
        super();
        Object.assign(window, { __sound: this });
      }
    };
  });
  await open(page, "?teleport&volume=0&mute=0&npc=1");
  const start = await player(page);
  const parked = await page.evaluate(() => {
    const { x = NaN, z = NaN, heading = NaN } = window.__game?.car ?? {};
    return { x, z, heading };
  });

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
    const projection = await page.evaluate(() => window.__game?.camera.projection);
    expect(projection).toHaveLength(16);
    // The field of view alone does not see a broken aspect: that is in the first number.
    expect(projection?.every(Number.isFinite), String(projection)).toBe(true);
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

    // An error in the middle of a picture: the next pictures go to the page again.
    await toDoor(page);
    await expect(page.locator("#door-hint")).toHaveText(/^Press E to go in/, SLOW);
    await page.keyboard.press("KeyE");
    await expect.poll(phase, SLOW).toBe("inside");
    const watched = (change: object = {}) =>
      page.evaluate((change) => {
        const { __watched } = window as unknown as { __watched: { toPage: number } };
        return Object.assign(__watched, change).toPage;
      }, change);
    await watched({ breakShadow: true });
    await expect.poll(phase, SLOW).toBe("outside");
    expect(await caught(page, "houses")).toBe(2);
    await goesOn(page, 2);
    const drawn = await watched();
    await goesOn(page, 2);
    expect(await watched()).toBeGreaterThan(drawn);
  });

  await test.step("each part of the frame once", async () => {
    await expect(page.locator("#minimap")).toHaveCount(1);
    const muted = await page.evaluate(() => window.__game?.audio.muted);
    /** The geometries on the graphics card, once no new ones come. */
    const shapes = async () => {
      const now = () => page.evaluate(() => window.__game?.memory.geometries ?? NaN);
      for (let before = NaN, count = await now(); ; before = count, count = await now()) {
        if (count === before) return count;
        await goesOn(page, 10);
      }
    };
    const before = await shapes();
    for (const part of [...FRAME_PARTS, "cats", "people"]) {
      await breaks(page, part);
      await goesOn(page, 1);
    }
    // The people and the errands are new, and the old ones are off the graphics card.
    expect(await shapes()).toBeLessThanOrEqual(before + 3);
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
    // Back to the start, on the street, where the police find the car.
    await teleport(page, parked);
    await place(page, start.x, start.z, 0);
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await player(page)).mode, SLOW).toBe("car");
    await moves(page, 3);
  });

  await test.step("the police break in the arrest scene, and the engine sounds again", async () => {
    const audio = () => page.evaluate(() => window.__game?.audio.probe?.engineLevel ?? NaN);
    await startChase(page);
    const before = await caught(page, "police");
    // The scene is short, so the page itself breaks it, in a picture with the engine off. The engine
    // fades in real time, so the scene goes at its real pace.
    await page.waitForFunction(
      () => {
        const { police, audio } = window.__game ?? {};
        Object.assign(window, { __pace: police?.arrest ? 1 : 4 });
        if (police?.arrest?.act !== "beat" || !(Number(audio?.probe?.engineLevel) < 0.1))
          return false;
        window.__guard?.breakNext?.("police");
        return true;
      },
      null,
      SLOW,
    );
    await page.evaluate(() => Object.assign(window, { __pace: 4 }));
    await expect.poll(() => caught(page, "police"), SLOW).toBe(before + 1);
    expect((await player(page)).mode).toBe("car");
    await page.keyboard.down("KeyW");
    await expect.poll(audio, { timeout: 20_000 }).toBeGreaterThan(0.5);
    await page.keyboard.up("KeyW");
  });

  await test.step("the sound goes off for good, also when the tab shows again", async () => {
    const state = () =>
      page.evaluate(() => (window as unknown as { __sound: AudioContext }).__sound.state);
    await breaks(page, "sound");
    expect(await state()).toBe("running");
    await breaks(page, "sound");
    await expect.poll(state, SLOW).toBe("suspended");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(500);
    expect(await state()).toBe("suspended");
  });

  await test.step("a part that breaks in every frame goes off for good", async () => {
    // The touch buttons are there on every page; the first touch only shows their box.
    const button = page.getByLabel("Accept the errand");
    await place(page, start.x, start.z, 0);
    await expect
      .poll(async () => {
        await page.keyboard.press("KeyF");
        return (await player(page)).mode;
      }, SLOW)
      .toBe("walk");
    await place(page, start.x, start.z, 0);
    await expect
      .poll(() => page.evaluate(() => window.__game?.missions?.phase), SLOW)
      .toBe("offered");
    await expect(button).toHaveJSProperty("hidden", false);
    await breaks(page, "errands");
    expect(await page.evaluate(() => window.__game?.missions !== undefined)).toBe(true);
    // The errands ask in every frame whether the touch buttons show; so do the hint at the doors, the
    // subtitles and the races.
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
    await expect(button).toHaveJSProperty("hidden", true);
  });
});

/** Parts that came with the night, the grass and the late features, but for the question. */
const LATE_PARTS = [
  ...["race", "bicycles to borrow", "edge of the map", "taking cars"],
  ...["meadow", "lamps of the night"],
];
/** The field in the east, far from all houses: here the grass grows. */
const FIELD = { x: 276, z: -318, heading: 0.6 };

test("REQ-080 each late part breaks, and the player still walks and drives", async ({
  page,
  allowed,
}) => {
  allowed.push(...LATE_PARTS, "question");
  await withoutPicture(page);
  await playFast(page, 4);
  // The grass needs the high quality, the lamps need the night, and the question its first numbers.
  await page.addInitScript(() => {
    localStorage.setItem("trudering-open-world.arrest-scene", "0");
  });
  await open(page, "?teleport&volume=0&quality=high&time=night&quiz=6x7");
  await allLoaded(page);
  const parts = () =>
    page.evaluate(() => {
      const { race, edge, bikes, grass = 0 } = window.__game ?? {};
      return {
        ...{ race: race?.ready, edge: edge?.posts !== undefined },
        ...{ bikes: (bikes?.places.length ?? 0) > 0, grass: grass > 0 },
      };
    });
  const all = { race: true, edge: true, bikes: true, grass: true };

  await test.step("each of them once, on foot", async () => {
    await place(page, FIELD.x, FIELD.z, FIELD.heading);
    await expect.poll(parts, SLOW).toEqual(all);
    for (const part of LATE_PARTS) {
      await breaks(page, part);
      await goesOn(page, 1);
    }
    // These start again; the bicycles, the grass and the lamps stay away.
    expect(await parts()).toMatchObject({ race: true, edge: true });
    await moves(page, 1);
  });

  await test.step("the question, after a catch in the car", async () => {
    const question = page.getByRole("dialog", { name: "The police have a question" });
    const { car } = await page.evaluate(() => {
      const { x = NaN, z = NaN } = window.__game?.car ?? {};
      return { car: { x, z } };
    });
    await place(page, car.x + 3, car.z, 0);
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await player(page)).mode, SLOW).toBe("car");
    await startChase(page);
    await expect(question).toBeVisible(SLOW);
    const before = await caught(page, "question");
    await page.evaluate(() => window.__guard?.breakNext?.("question"));
    await page.keyboard.press("Digit4");
    await expect.poll(() => caught(page, "question"), SLOW).toBe(before + 1);
    await expect(question).toBeHidden();
    expect((await player(page)).mode).toBe("car");
    await moves(page, 3);
  });
  for (const part of [...LATE_PARTS, "question"]) expect(await caught(page, part), part).toBe(1);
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
  missing,
}) => {
  missing.push(
    ...[
      "The lanes of the streets",
      "Missions are off",
      "The trees did not load",
      "The colours of the houses",
    ],
    ...["Tree atlas conifer", "Tree atlas broadleaf", "The detail of the ground"],
    ...["The photo of the ground", "The picture of the asphalt", "The picture of the paving"],
    ...["The picture of the concrete", "The street life", "Street signs are off"],
    // The grass needs the map of the lawns.
    ...["The sports ground did not load", "A late part (meadow) does not load"],
    "The courts of sports.bin",
  );
  await withoutPicture(page);
  const files = [
    ...["roadgraph.json", "shops.json", "textures/roads/", "ground.", "textures/trees/"],
    ...["building-appearance", "signs.json", "streetlife.json", "tree-landclass"],
    // Only the high quality loads this one, the map of grass and forest.
    "landclass.png",
  ];
  const asked = await without(page, files);
  const sports: string[] = [];
  await page.route(
    (url) => url.pathname.endsWith("/sports.bin"),
    (route) => {
      sports.push(route.request().url());
      return route.fulfill({ status: 200, body: "<!doctype html>" });
    },
  );
  await open(page, "?teleport&volume=0&quality=high");
  await allLoaded(page);
  await moves(page, 1);
  expect([...asked].sort()).toEqual([...files].sort());
  // The maps need the lanes for their way to the goal; an empty box would be no map.
  await expect(page.locator("#minimap, #minimap-button")).toHaveCount(0);

  await test.step("a broken sports ground leaves the photo of the ground", async () => {
    const before = await caught(page, "files");
    // The grass of the high quality has asked where the courts are; the ground itself has not loaded.
    expect(sports).toHaveLength(1);
    // It loads when the player comes near.
    await place(page, -2160, -378, 0);
    await expect.poll(() => sports.length, SLOW).toBe(2);
    await expect.poll(() => caught(page, "files"), SLOW).toBeGreaterThan(before);
    await moves(page, 1);
  });
});

test("REQ-080 the game runs without roads, trees, rooms and crows, with blocked storage and sound", async ({
  page,
  missing,
}) => {
  missing.push("roads.bin.gz", "trees.bin", "/assets/open-");
  await withoutPicture(page);
  const start = ["roads.bin.gz", "trees.bin"];
  const asked = await without(page, start);
  const modules = new Set<string>();
  const sports: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/sports.bin")) sports.push(request.url());
  });
  await page.route(
    (url) => /\/assets\/open-.*\.js$/.test(url.pathname),
    (route) => {
      modules.add(route.request().url());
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
  await open(page, "?teleport&volume=0&quality=low");
  await allLoaded(page);
  expect([...asked].sort()).toEqual(start);
  // Without them there are no races, no red line at the edge of the map and no tank garage.
  expect(modules.size).toBe(3);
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
    expect(modules.size).toBe(4);
  });

  await test.step("the sports ground has no crows", async () => {
    const before = await caught(page, "files");
    // Low quality, as on a phone, has no grass, so nothing has asked for the ground until now.
    expect(sports).toEqual([]);
    // They load when the player comes near. A player near the door may ask for the rooms again, so
    // the module files count, not the problems.
    await place(page, -2160, -378, 0);
    await expect.poll(() => modules.size, SLOW).toBe(5);
    await expect.poll(() => sports.length, SLOW).toBe(1);
    await expect.poll(() => caught(page, "files"), SLOW).toBeGreaterThan(before);
    await moves(page, 1);
  });
});

test("REQ-080 without the model of the picnic and the way of a called car, both go on", async ({
  page,
  missing,
}) => {
  missing.push("The picnic did not load", "The search for a free place does not load");
  await withoutPicture(page);
  // The picnic, and the search for a free place with the drive of a called car.
  const files = ["/assets/model-", "/assets/places-"];
  const asked = await without(page, files);
  await open(page);
  expect([...asked].sort()).toEqual(files);

  await test.step("the player and the cats sit in the grass, and get up again", async () => {
    const state = () => page.evaluate(() => window.__game?.picnic.state);
    await page.keyboard.press("KeyP");
    await expect.poll(state, SLOW).toBe("sitting");
    await page.keyboard.press("KeyP");
    await expect.poll(state, SLOW).toBe("idle");
  });

  await test.step("a call says why no car comes, and the next one loads the file again", async () => {
    const car = () => page.evaluate(() => ({ ...window.__game?.car }));
    const hint = page.locator("#call-hint");
    /** One short tap, at once, so that a slow machine does not hold it. */
    const tapS = () =>
      page.evaluate(() => {
        for (const type of ["keydown", "keyup"])
          window.dispatchEvent(new KeyboardEvent(type, { code: "KeyS", cancelable: true }));
      });
    // A street far from the car.
    await place(page, -1059.66, 787.38, -2.7095);
    await moves(page, 0.1);
    const before = await car();
    await tapS();
    await expect(hint).toHaveText(/^Your car cannot find its way: a file did not load\./, SLOW);
    expect(await car()).toMatchObject({ x: before.x, z: before.z });
    await page.unrouteAll();
    await tapS();
    await expect.poll(async () => (await car()).x === before.x, SLOW).toBe(false);
  });
});

test("REQ-080, REQ-073 without the driving of the police cars a chase waits for them, and they come", async ({
  page,
  missing,
}) => {
  missing.push("The police cars do not load");
  await withoutPicture(page);
  const files = ["/assets/squad-"];
  const asked = await without(page, files);
  await open(page);
  expect([...asked]).toEqual(files);
  const atStart = await caught(page, "files");
  // The late parts bring shaders of their own.
  await allLoaded(page);
  await drive(page);
  const programs = await page.evaluate(() => window.__game?.shaderPrograms);
  // The chase asks for the file and does not get it: nobody comes, and the player drives on.
  await startChase(page);
  await expect.poll(() => caught(page, "files"), SLOW).toBeGreaterThan(atStart);
  await moves(page, 1);
  expect(await police(page)).toMatchObject({ phase: "chasing", cars: [] });
  // It asks again after a while.
  await page.unrouteAll();
  await carShows(page);
  expect((await police(page)).phase).toBe("chasing");
  // The model was in the scene from the start.
  expect(await page.evaluate(() => window.__game?.shaderPrograms)).toBe(programs);
});

for (const [name, file, answer] of [
  ["a missing manifest", "manifest.json", { status: 404, body: "" }],
  ["a page in place of the manifest", "manifest.json", { status: 200, body: "<!doctype html>" }],
  ["a cut terrain", "terrain.bin.gz", { status: 200, body: "\u001f" }],
  ["missing houses", "buildings.glb.gz", { status: 404, body: "" }],
  ["empty walls", "collision.bin.gz", { status: 200, body: "" }],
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
