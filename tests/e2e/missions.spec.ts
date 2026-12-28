// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: timed errands on foot and by car, their points and high scores, the paint shop and the
// tasks of pedestrians, in the built game. The waits count game ticks, never wall-clock time.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { PAINT_STORAGE_KEY } from "../../src/missions/paint";
import { HIGH_SCORE_KEY, type HighScore } from "../../src/missions/score";
import { taskText } from "../../src/ui/missionText";
import { MAX_CALLS } from "./helpers/budget";
import {
  outsideScreen,
  overlappingPairs,
  shownParts,
  withoutPicture,
  type Box,
} from "./helpers/layout";
import {
  TICKS_PER_SECOND,
  drawnNow,
  holdFor,
  ticks,
  ticksPassed,
  allLoaded,
} from "./helpers/simTime";
import { replaceWorldFiles } from "./helpers/worldRoute";

/** The page changes once per frame, and a loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

/** A straight, empty street to run or drive some metres: only moved metres give a target time. */
const STREET = { x: -221.66, z: -431.91, heading: 0.9887 };
/** The visit point of the car repair shop Sinan Medinelli. */
const WORKSHOP = { x: -29.39, z: -732.28 };
const TURQUOISE = 0x1f9e9a;
const RED = 0xb8142c;

async function load(page: Page, search = "") {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto(`./?teleport${search}`);
  await ready(page);
  return problems;
}

const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });

const missions = (page: Page) =>
  page.evaluate(() => {
    const state = window.__game?.missions;
    if (!state) throw new Error("no missions in the test hook");
    return state;
  });

const game = (page: Page) =>
  page.evaluate(() => {
    const state = window.__game;
    if (!state) throw new Error("window.__game is not set");
    const { mode, player, car, shaderPrograms, render, police } = state;
    return { mode, player, car, shaderPrograms, calls: render.calls, police };
  });

interface Spot {
  readonly x: number;
  readonly z: number;
}

const put = (page: Page, who: "walker" | "car", { x, z }: Spot, heading = 0, speed = 0) =>
  page.evaluate(
    ([who, x, z, heading, speed]) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: string, x: number, z: number, heading: number, speed: number) => void;
      };
      __teleport(who, x, z, heading, speed);
    },
    [who, x, z, heading, speed] as const,
  );

/** Waits until the state of the missions has this phase, at most 60 s. */
const phase = (page: Page, wanted: string) =>
  expect.poll(async () => (await missions(page)).phase, { message: wanted }).toBe(wanted);

async function accept(page: Page) {
  await phase(page, "offered");
  await page.keyboard.press("KeyE");
  await phase(page, "running");
}

async function drive(page: Page) {
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
}

/**
 * Waits for the result of an errand, and reads it with its box in the page itself: the box closes
 * after 12 s of game time, so it may be gone when the next call of a test arrives. `key` is a key
 * that is pressed at that moment.
 */
const nextResult = (page: Page, key?: string) =>
  page
    .waitForFunction(
      (key) => {
        const box = document.querySelector("#mission-result");
        const { result, scores } = window.__game?.missions ?? {};
        if (!result || !scores || !box?.checkVisibility()) return undefined;
        const shown = {
          result,
          scores,
          text: box.textContent,
          items: [...box.querySelectorAll("li")].map(({ textContent }) => textContent),
          news: document.querySelector("#mission-news")?.textContent,
        };
        if (key) window.dispatchEvent(new KeyboardEvent("keydown", { code: key }));
        return { ...shown, open: window.__game?.missions?.result !== undefined };
      },
      key,
      { timeout: 60_000 },
    )
    .then(async (handle) => {
      const shown = await handle.jsonValue();
      if (!shown) throw new Error("no result");
      return shown;
    });

/**
 * Goes to each checkpoint in turn and checks the line, the marker and the announcement. Returns
 * the result; `key` is pressed as soon as its box shows.
 */
async function visitAll(page: Page, who: "walker" | "car", key?: string) {
  const { errand } = await missions(page);
  if (!errand) throw new Error("no errand");
  const last = errand.checkpoints.length - 1;
  for (const [index, spot] of errand.checkpoints.entries()) {
    const before = await missions(page);
    expect(before).toMatchObject({ phase: "running", reached: index, target: spot });
    await expect(page.locator("#mission")).toContainText(`→ ${spot.name} · `);
    await expect.poll(async () => (await missions(page)).marker).toEqual({ x: spot.x, z: spot.z });
    if (index === last) break;
    await put(page, who, spot);
    await expect.poll(async () => (await missions(page)).reached).toBe(index + 1);
    await expect(page.locator("#mission-news")).toContainText(`${spot.name} reached.`);
  }
  const [result] = await Promise.all([
    nextResult(page, key),
    put(page, who, errand.checkpoints[last] as Spot),
  ]);
  return result;
}

test("REQ-050 an errand on foot and a car repair shop: points, high score and colour stay after a reload", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const problems = await load(page);
  await phase(page, "offered");
  const offer = await missions(page);
  expect(offer).toMatchObject({ from: "home", signs: 46, scores: [], marker: undefined });
  if (!offer.errand) throw new Error("no offer");
  const line = page.locator("#mission");
  await expect(line).toHaveText(`${taskText(offer.errand)}Press E to accept`);
  await expect(page.locator("#mission-news")).toHaveText(
    `New errand: ${taskText(offer.errand)} Press E to accept.`,
  );
  await allLoaded(page);
  const { shaderPrograms } = await game(page);

  await accept(page);
  const from = await ticks(page);
  // The way over the streets shows in the line and on the map.
  await expect(line).toHaveText(/ · \d+:\d\d · (\d+ m|\d\.\d km)$/);
  await expect.poll(() => page.evaluate(() => window.__minimap?.goal)).toBeDefined();
  expect((await missions(page)).route?.length).toBeGreaterThan(1);
  await put(page, "walker", STREET, STREET.heading);
  await page.keyboard.down("ShiftLeft");
  await holdFor(page, "KeyW", 7);
  await page.keyboard.up("ShiftLeft");
  const { player } = await game(page);
  expect(Math.hypot(player.x - STREET.x, player.z - STREET.z)).toBeGreaterThan(20);

  const { result, scores, text, items, news, open } = await visitAll(page, "walker", "Escape");
  const passed = (await ticks(page)) - from;
  // The clock is game time. One frame holds at most 30 steps, and the waits add some frames.
  expect(result.seconds).toBeGreaterThan(7);
  expect(result.seconds * TICKS_PER_SECOND).toBeLessThanOrEqual(passed + 30);
  expect(result.targetSeconds).toBeGreaterThan(20 / 3);
  expect(result.points).toBeGreaterThan(0);
  expect(result.rank).toBe(1);
  expect(scores).toHaveLength(1);
  expect(text).toContain(`Points${result.points}`);
  expect(items).toEqual([expect.stringMatching(new RegExp(`^${result.points} · `))]);
  expect(news).toContain(`${result.points} points.`);
  // Esc has closed the box.
  expect(open).toBe(false);
  await expect(page.locator("#mission-result")).toBeHidden();
  // The signs and the marker were compiled while the game loaded.
  expect((await game(page)).shaderPrograms).toBe(shaderPrograms);

  const dialog = page.getByRole("dialog", { name: "Paint the car" });
  await drive(page);
  // Away from a workshop the key does nothing.
  await page.keyboard.press("KeyC");
  await expect(dialog).toBeHidden();
  expect((await game(page)).car.colour).toBe(RED);
  await put(page, "car", WORKSHOP, 1.6);
  await expect(line).toHaveText("Press C to paint the car");
  await expect(page.locator("#mission-news")).toHaveText(
    "Sinan Medinelli can paint your car. Press C to choose a colour.",
  );
  await page.keyboard.press("KeyC");
  await expect(dialog.getByRole("radio", { name: "Red" })).toBeChecked();
  await expect(dialog.getByRole("group", { name: "Colour" }).getByRole("radio")).toHaveCount(10);
  await dialog.getByText("Turquoise").click();
  await expect.poll(async () => (await game(page)).car.colour).toBe(TURQUOISE);
  // The decals stand beside the colours (REQ-083).
  await dialog.getByText("Hearts").click();
  await expect.poll(async () => (await game(page)).car.decal).toBe("hearts");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.reload();
  await ready(page);
  expect((await missions(page)).scores).toEqual(scores);
  expect((await game(page)).car).toMatchObject({ colour: TURQUOISE, decal: "hearts" });
  expect(problems).toEqual([]);
});

/** The steps of the game and those of the errand clock, at one moment. */
const clocks = (page: Page) =>
  page.evaluate(() => {
    const { ticks, missions } = window.__game ?? {};
    if (ticks === undefined || !missions) throw new Error("no missions in the test hook");
    return { game: ticks, errand: Math.round(missions.seconds * 60) };
  });

/**
 * Presses E in the page and returns the text of the errand once it asks for the second press. The
 * question holds for 3 s of game time, and a busy GPU can draw no frame in that time. Then the
 * page presses E again: without an open question that only asks anew.
 */
const askToStop = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((done) => {
        const look = () => {
          const text = document.querySelector("#mission")?.textContent ?? "";
          if (text.includes("again")) {
            done(text);
            return;
          }
          if (!window.__game?.missions?.confirming) {
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          }
          requestAnimationFrame(look);
        };
        look();
      }),
  );

test("REQ-050 the clock runs on the pogo stick and in the fly view, two presses stop an errand, and one by car", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const problems = await load(page);
  const { player: start } = await game(page);
  await accept(page);
  const pogo = () => page.evaluate(() => window.__game?.pogo !== undefined);
  const flying = async () => (await game(page)).mode === "fly";
  for (const [what, key, on] of [
    ["on the pogo stick", "KeyJ", pogo],
    ["in the fly view", "KeyV", flying],
  ] as const) {
    await page.keyboard.press(key);
    await expect.poll(on, { message: what }).toBe(true);
    const before = await clocks(page);
    await ticksPassed(page, before.game, 30);
    const after = await clocks(page);
    // One step of the clock for each step of the game.
    expect(after.errand - before.errand, what).toBe(after.game - before.game);
    await page.keyboard.press(key);
    await expect.poll(on, { message: what }).toBe(false);
  }

  const line = page.locator("#mission");
  expect(await askToStop(page)).toContain("Press E again to stop the errand");
  await ticksPassed(page, await ticks(page), 3 * TICKS_PER_SECOND + 1);
  expect(await missions(page)).toMatchObject({ phase: "running", confirming: false });
  await drawnNow(page);
  await expect(line).not.toContainText("again");
  // Both presses at one moment, so they are less than 3 s apart on every machine.
  const presses = await page.evaluate(() =>
    [1, 2].map(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      const { confirming, ended, scores } = window.__game?.missions ?? {};
      return { confirming, ended, scores };
    }),
  );
  expect(presses).toEqual([
    { confirming: true, ended: undefined, scores: [] },
    { confirming: false, ended: "aborted", scores: [] },
  ]);
  await expect(page.locator("#mission-news")).not.toContainText("again");
  await expect.poll(async () => (await missions(page)).marker).toBeUndefined();

  // The parachute lands about 6 m from the start place, just where its offer ends.
  await put(page, "walker", start);
  await accept(page);
  await drive(page);
  await put(page, "car", STREET, STREET.heading, 50 / 3.6);
  await holdFor(page, "KeyW", 4);
  const { car } = await game(page);
  expect(Math.hypot(car.x - STREET.x, car.z - STREET.z)).toBeGreaterThan(40);
  const { result, open } = await visitAll(page, "car");
  expect(result.points).toBeGreaterThan(0);
  expect(result.targetSeconds).toBeGreaterThan(0);
  // The result closes by itself.
  expect(open).toBe(true);
  await expect.poll(async () => (await missions(page)).result, { timeout: 90_000 }).toBeUndefined();
  await expect(page.locator("#mission-result")).toBeHidden();
  expect((await game(page)).calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(problems).toEqual([]);
});

test("REQ-050 neither a police catch nor a wreck ends an errand", async ({ page }) => {
  test.setTimeout(240_000);
  const problems = await load(page);
  await accept(page);
  await drive(page);
  for (const id of [101, 102, 103, 104]) {
    await page.evaluate((id) => {
      const car = window.__game?.car;
      if (!car) throw new Error("no car");
      window.dispatchEvent(
        new CustomEvent("traffic-crash", {
          detail: {
            kind: "car",
            point: [car.x, car.z + 2.05],
            normal: [0, -1],
            impactSpeed: 1,
            id,
          },
        }),
      );
    }, id);
  }
  await page.waitForFunction(() => window.__game?.police?.car !== undefined, null, {
    timeout: 60_000,
  });
  // Stands beside the police car, again when it has driven on; a catch takes 1.5 s nearby.
  const meetPolice = () =>
    page.evaluate(() => {
      const { car, police } = window.__game ?? {};
      if (!car || !police?.car) throw new Error("no cars");
      const { x, z, heading } = police.car;
      if (police.phase === "chasing" && Math.hypot(car.x - x, car.z - z) > 5) {
        const { __teleport } = window as unknown as {
          __teleport: (who: string, x: number, z: number, heading: number) => void;
        };
        __teleport("car", x + 0.5 * Math.cos(heading), z - 0.5 * Math.sin(heading), 0);
      }
      return police.phase;
    });
  await expect.poll(meetPolice, { timeout: 60_000, intervals: [250] }).toBe("caught");
  const caught = await missions(page);
  expect(caught.phase).toBe("running");

  // A tree at 180 km/h. The arrest scene comes first; it ends with the player beside the car.
  await expect
    .poll(async () => (await game(page)).police?.phase, { timeout: 120_000 })
    .not.toBe("caught");
  expect((await missions(page)).phase).toBe("running");
  await drive(page);
  await put(page, "car", { x: -84.5, z: -97.28 }, 0, 181 / 3.6);
  await expect.poll(async () => (await game(page)).car.wreck).toBe(true);
  const wrecked = await missions(page);
  expect(wrecked.phase).toBe("running");
  expect(wrecked.seconds).toBeGreaterThan(caught.seconds);
  expect(wrecked.errand).toEqual(caught.errand);
  expect(problems).toEqual([]);
});

test("REQ-050 a pedestrian asks a player who stands near", async ({ page }) => {
  test.setTimeout(240_000);
  const problems = await load(page, "&npc=1");
  /** Steps in front of the pedestrian who is farthest from the start place. */
  const meet = () =>
    page.evaluate(() => {
      const state = window.__game;
      const people = state?.npc?.states.pedestrians ?? [];
      const calm = people.filter(({ state }) => state !== "flee");
      const far = ({ x, z }: { x: number; z: number }) => Math.hypot(x + 80, z + 91);
      const [person] = calm.toSorted((a, b) => far(b) - far(a));
      if (!person || far(person) < 20) return undefined;
      const { __teleport } = window as unknown as {
        __teleport: (who: string, x: number, z: number, heading: number) => void;
      };
      const [sin, cos] = [Math.sin(person.heading), Math.cos(person.heading)];
      __teleport("walker", person.x + 1.5 * sin, person.z + 1.5 * cos, person.heading + Math.PI);
      return person.id;
    });
  /** Accepts at the moment of the offer: the pedestrian walks on. */
  const acceptTask = () =>
    page.evaluate(() => {
      const { from, errand } = window.__game?.missions ?? {};
      if (from !== "person") return undefined;
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      return { offer: errand, phase: window.__game?.missions?.phase };
    });
  let accepted: Awaited<ReturnType<typeof acceptTask>>;
  await expect
    .poll(
      async () => {
        if ((await meet()) === undefined) return "nobody";
        await ticksPassed(page, await ticks(page), 15);
        accepted = await acceptTask();
        return accepted ? "person" : "no offer";
      },
      { timeout: 150_000, intervals: [100] },
    )
    .toBe("person");
  expect(accepted?.offer?.id).toBe("school");
  expect(accepted?.phase).toBe("running");
  expect((await missions(page)).errand).toEqual(accepted?.offer);
  expect(problems).toEqual([]);
});

for (const [what, broken] of [
  ["without shops.json", false],
  ["with a broken shops.json", true],
] as const) {
  test(`REQ-050 a world ${what} runs without missions and without an error`, async ({
    page,
    missing,
  }) => {
    if (broken) {
      missing.push("Missions are off");
      await replaceWorldFiles(page, {
        "shops.json": (route) => route.fulfill({ body: "{ not JSON" }),
      });
    } else {
      await page.route("**/turnerschule/manifest.json", async (route) => {
        const response = await route.fetch();
        const json = (await response.json()) as { files: Record<string, unknown> };
        expect(json.files.shops).toBeDefined();
        delete json.files.shops;
        await route.fulfill({ response, json });
      });
    }
    const problems = await load(page);
    expect(await page.evaluate(() => window.__game?.missions)).toBeUndefined();
    await page.keyboard.press("KeyE");
    await page.keyboard.press("KeyC");
    await ticksPassed(page, await ticks(page), 30);
    await expect(page.locator("#mission, #mission-result, #mission-news")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}

/** Five stored results with a long name, so the result box has its full size. */
const FULL_LIST: HighScore[] = [950, 900, 850, 800, 750].map((points) => ({
  errand: "medicine",
  place: "St.-Augustinus-Apotheke Trudering-Riem 🥨",
  points,
  seconds: 200,
  targetSeconds: 300,
}));

/** The parts of the HUD and the touch buttons. */
const HUD_PARTS =
  "header, footer, #fps, #police-banner, #minimap, #mission, #mission-result, .touch-controls :is(button, summary)";

/** What the HUD shows, what covers another part and what stands off the screen, at one moment. */
async function layoutNow(page: Page, touch: boolean) {
  const parts = await shownParts(page, HUD_PARTS);
  // On a touch screen the errand, the result and the map stand in the HUD box.
  const inBox = ["minimap", "mission", "mission-result"];
  const outer = touch ? parts.filter(({ name }) => !inBox.includes(name)) : parts;
  return {
    shown: parts.map(({ name }) => name),
    // On the smallest phones held sideways the frame rate is a line in the HUD box (REQ-072).
    pairs: overlappingPairs(outer).filter((pair) => !touch || pair !== "header / fps"),
    outside: outsideScreen(page, parts),
  };
}

/**
 * The offer, the running errand at a workshop and the result, each with the police banner. No part
 * of the HUD covers another one or a touch button, and each is on the screen.
 */
async function throughAnErrand(
  page: Page,
  sizes: readonly (readonly [number, number])[],
  {
    touch,
    press,
    running = () => Promise.resolve(),
    atWorkshop = () => Promise.resolve(),
  }: {
    touch: boolean;
    press: (what: "errand" | "car") => Promise<void>;
    running?: () => Promise<void>;
    atWorkshop?: () => Promise<void>;
  },
) {
  await page.addInitScript(([key, list]) => window.localStorage.setItem(key, list), [
    HIGH_SCORE_KEY,
    JSON.stringify(FULL_LIST),
  ] as const);
  const problems = await load(page, "&quality=low");
  // Only the place of the banner counts here, so it gets its text without a chase.
  await page.evaluate(() => {
    const banner = document.querySelector("#police-banner");
    if (!banner) throw new Error("no banner");
    banner.textContent = "Police: Please stop!";
  });
  /** `again` brings the part back when it has closed by itself. */
  const everySize = async (what: string, part: string, again?: () => Promise<void>) => {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await drawnNow(page);
      await drawnNow(page);
      let layout = await layoutNow(page, touch);
      while (again && !layout.shown.includes(part)) {
        await again();
        await drawnNow(page);
        layout = await layoutNow(page, touch);
      }
      const label = `${what}, ${width} x ${height}`;
      expect(layout.shown, label).toEqual(expect.arrayContaining(["police-banner", part]));
      expect(layout, label).toMatchObject({ pairs: [], outside: [] });
    }
  };
  const start = async () => {
    await phase(page, "offered");
    await press("errand");
    await phase(page, "running");
  };
  /** By car, without a metre driven: such a result does not enter the list. */
  const finish = async () => {
    const { errand } = await missions(page);
    if (!errand) throw new Error("no errand");
    for (const spot of errand.checkpoints) {
      await put(page, "car", spot);
      await ticksPassed(page, await ticks(page), 2);
    }
    await page.waitForFunction(() => window.__game?.missions?.phase !== "running", null, {
      timeout: 60_000,
    });
  };
  await phase(page, "offered");
  const home = (await missions(page)).errand?.start;
  if (!home) throw new Error("no errand");
  await everySize("offer", "mission");
  await start();
  await running();
  await press("car");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await put(page, "car", WORKSHOP, 1.6);
  await expect.poll(async () => (await missions(page)).workshop?.name).toBe("Sinan Medinelli");
  await everySize("running at a workshop", "mission");
  await atWorkshop();
  await finish();
  await everySize("result", "mission-result", async () => {
    await put(page, "car", home);
    await start();
    await finish();
  });
  expect((await missions(page)).scores).toEqual(FULL_LIST);
  expect(problems).toEqual([]);
}

test("REQ-050 on a desktop the errand covers no other part of the HUD", async ({ page }) => {
  test.setTimeout(240_000);
  await withoutPicture(page);
  await throughAnErrand(
    page,
    [
      [1280, 720],
      [900, 700],
    ],
    {
      touch: false,
      press: (what) => page.keyboard.press(what === "errand" ? "KeyE" : "KeyF"),
    },
  );
});

test.describe("a phone", () => {
  test.use({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });

  test("REQ-050 the errand covers no button, no banner and no map, and works by touch", async ({
    page,
  }) => {
    test.setTimeout(360_000);
    await withoutPicture(page);
    // What each tap clicks. The page can change under the finger before the click comes.
    await page.addInitScript(() => {
      const clicks: string[] = [];
      Object.assign(window, { clicks });
      window.addEventListener(
        "click",
        ({ target }) => {
          const control = (target as Element).closest("button, a, summary, label, input");
          if (control) clicks.push(control.getAttribute("aria-label") ?? control.textContent);
        },
        { capture: true },
      );
    });
    const tap = (name: string) => page.getByRole("button", { name, exact: true }).tap();
    let mapOpen = false;

    async function stopBox() {
      const box = await page.getByRole("button", { name: "Stop the errand" }).boundingBox();
      if (!box) throw new Error("no Stop button");
      return box;
    }
    /** The first tap on Stop asks; the button and the boxes of the HUD keep their places. */
    async function asksInPlace(width: number, height: number) {
      await page.setViewportSize({ width, height });
      await drawnNow(page);
      await drawnNow(page);
      // A pressed button shrinks a little around its centre.
      const centre = ({ x, y, width, height }: Box) =>
        [x + width / 2, y + height / 2].map((value) => Math.round(value * 10) / 10);
      const places = async () => ({
        stop: centre(await stopBox()),
        header: (await page.locator("header").boundingBox()) as Box,
        footer: await page.locator("footer").boundingBox(),
      });
      const before = await places();
      await tap("Stop the errand");
      const ask = page.locator("#mission .ask");
      await expect(ask).toHaveText("Tap Stop again to stop the errand");
      await drawnNow(page);
      expect(await places(), `${width} x ${height}`).toEqual(before);
      // The question stands inside the box of the HUD.
      const { y, height: tall } = (await ask.boundingBox()) as Box;
      const { header } = before;
      expect(y + tall, `${width} x ${height}`).toBeLessThanOrEqual(header.y + header.height);
      await expect(ask).toBeHidden();
    }

    /** Taps Stop on one spot until the errand ends, and returns what each touch did at once. */
    const stopByTouch = async () => {
      await page.evaluate(() => {
        const touches: object[] = [];
        Object.assign(window, { touches });
        window.addEventListener("pointerdown", () => {
          const { confirming, ended } = window.__game?.missions ?? {};
          touches.push({ confirming, ended });
        });
      });
      const ended = async () => (await missions(page)).ended === "aborted";
      const box = await stopBox();
      // On a slow machine two taps can be more than 3 s apart. Then the next one asks again. All taps
      // go to one spot: the button must not move away while the game asks.
      do {
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        // The button is gone after the end, and a further tap would go to what lies below it.
        await ticksPassed(page, await ticks(page), 1);
      } while (!(await ended()));
      return page.evaluate(() => (window as unknown as { touches: object[] }).touches);
    };

    /** One tap on Paint opens the dialog and chooses nothing. */
    const openPaintShop = async () => {
      const dialog = page.getByRole("dialog", { name: "Paint the car" });
      for (const [width, height] of [
        [360, 640],
        [640, 320],
      ] as const) {
        await page.setViewportSize({ width, height });
        await drawnNow(page);
        await drawnNow(page);
        await tap("Paint the car");
        await expect(dialog).toBeVisible();
        await drawnNow(page);
        const label = `${width} x ${height}`;
        expect((await game(page)).car.colour, label).toBe(RED);
        await expect(dialog.getByRole("radio", { name: "Red" }), label).toBeChecked();
        const stored = await page.evaluate((key) => localStorage.getItem(key), PAINT_STORAGE_KEY);
        expect(stored, label).toBeNull();
        await dialog.getByRole("button", { name: "Close" }).tap();
        await expect(dialog).toBeHidden();
        await expect(page.getByRole("button", { name: "Paint the car" }), label).toBeFocused();
      }
    };

    await throughAnErrand(
      page,
      [
        [844, 390],
        [390, 844],
        [640, 320],
        [360, 640],
      ],
      {
        touch: true,
        async press(what) {
          if (!mapOpen) await tap("Map");
          mapOpen = true;
          await tap(what === "errand" ? "Accept the errand" : "Get in the car");
        },
        async running() {
          await asksInPlace(844, 390);
          await asksInPlace(360, 640);
          const touches = await stopByTouch();
          expect(touches.length).toBeGreaterThanOrEqual(2);
          expect(touches[0]).toEqual({ confirming: true, ended: undefined });
          expect(touches.at(-1)).toEqual({ confirming: false, ended: "aborted" });
          await phase(page, "offered");
          await tap("Accept the errand");
          await phase(page, "running");
        },
        atWorkshop: openPaintShop,
      },
    );
    const clicks = await page.evaluate(() => (window as unknown as { clicks: string[] }).clicks);
    // Under the finger Accept turns into Stop, and the car button into the gas pedal. Both act on
    // the press alone, so the click of the same tap does nothing there.
    const tapped = [
      "Map",
      "Accept the errand",
      "Stop the errand",
      "Get in the car",
      "Gas pedal",
      "Paint the car",
      "Close",
    ];
    expect(clicks.filter((name) => !tapped.includes(name))).toEqual([]);
  });
});
