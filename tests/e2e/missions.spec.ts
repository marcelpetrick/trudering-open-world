// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: timed errands on foot and by car, their points and high scores, the paint shop and the
// tasks of pedestrians, in the built game. The waits count game ticks, never wall-clock time.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { HIGH_SCORE_KEY, type HighScore } from "../../src/missions/score";
import { MAX_CALLS } from "./helpers/budget";
import { overlaps } from "./helpers/layout";
import { TICKS_PER_SECOND, drawnNow, holdFor, ticks, ticksPassed } from "./helpers/simTime";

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

/** Goes to each checkpoint in turn and checks the line, the marker and the announcement. */
async function visitAll(page: Page, who: "walker" | "car") {
  const { errand } = await missions(page);
  if (!errand) throw new Error("no errand");
  for (const [index, spot] of errand.checkpoints.entries()) {
    const before = await missions(page);
    expect(before).toMatchObject({ phase: "running", reached: index, target: spot });
    await expect(page.locator("#mission")).toContainText(`→ ${spot.name} · `);
    await expect.poll(async () => (await missions(page)).marker).toEqual({ x: spot.x, z: spot.z });
    await put(page, who, spot);
    if (index + 1 < errand.checkpoints.length) {
      await expect.poll(async () => (await missions(page)).reached).toBe(index + 1);
      await expect(page.locator("#mission-news")).toContainText(`${spot.name} reached.`);
    }
  }
  await phase(page, "finished");
}

test("REQ-050 an errand on foot: offer, checkpoints, points and a high score after a reload", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const problems = await load(page);
  await phase(page, "offered");
  const offer = await missions(page);
  expect(offer).toMatchObject({ from: "home", signs: 22, scores: [], marker: undefined });
  if (!offer.errand) throw new Error("no offer");
  const line = page.locator("#mission");
  await expect(line).toHaveText(`${offer.errand.text}Press E to accept`);
  await expect(page.locator("#mission-news")).toHaveText(
    `New errand: ${offer.errand.text} Press E to accept.`,
  );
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

  await visitAll(page, "walker");
  const passed = (await ticks(page)) - from;
  const { result, scores } = await missions(page);
  if (!result) throw new Error("no result");
  // The clock is game time. One frame holds at most 30 steps, and the waits add some frames.
  expect(result.seconds).toBeGreaterThan(7);
  expect(result.seconds * TICKS_PER_SECOND).toBeLessThanOrEqual(passed + 30);
  expect(result.targetSeconds).toBeGreaterThan(20 / 3);
  expect(result.points).toBeGreaterThan(0);
  expect(result.rank).toBe(1);
  expect(scores).toHaveLength(1);
  const box = page.getByRole("region", { name: "Errand result" });
  await expect(box).toContainText(`Points${result.points}`);
  await expect(box.getByRole("listitem")).toHaveText([new RegExp(`^${result.points} · `)]);
  await expect(page.locator("#mission-news")).toContainText(`${result.points} points.`);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  // The signs and the marker were compiled while the game loaded.
  expect((await game(page)).shaderPrograms).toBe(shaderPrograms);

  await page.reload();
  await ready(page);
  expect((await missions(page)).scores).toEqual(scores);
  expect(problems).toEqual([]);
});

test("REQ-050 an errand by car, and the result closes by itself", async ({ page }) => {
  test.setTimeout(240_000);
  const problems = await load(page);
  await accept(page);
  await drive(page);
  await put(page, "car", STREET, STREET.heading, 50 / 3.6);
  await holdFor(page, "KeyW", 4);
  const { car } = await game(page);
  expect(Math.hypot(car.x - STREET.x, car.z - STREET.z)).toBeGreaterThan(40);

  await visitAll(page, "car");
  const { result } = await missions(page);
  expect(result?.points).toBeGreaterThan(0);
  expect(result?.targetSeconds).toBeGreaterThan(0);
  await expect(page.getByRole("region", { name: "Errand result" })).toBeVisible();
  await expect.poll(async () => (await missions(page)).result, { timeout: 90_000 }).toBeUndefined();
  await expect(page.getByRole("region", { name: "Errand result" })).toBeHidden();
  expect((await game(page)).calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(problems).toEqual([]);
});

test("REQ-050 only a second press within 3 s stops an errand", async ({ page }) => {
  test.setTimeout(240_000);
  const problems = await load(page);
  await accept(page);
  const line = page.locator("#mission");
  await page.keyboard.press("KeyE");
  await expect(line).toContainText("Press E again to stop the errand");
  await ticksPassed(page, await ticks(page), 3 * TICKS_PER_SECOND + 1);
  expect(await missions(page)).toMatchObject({ phase: "running", confirming: false });
  await drawnNow(page);
  await expect(line).not.toContainText("again");
  await page.keyboard.press("KeyE");
  await page.keyboard.press("KeyE");
  const { phase: now, ended, scores } = await missions(page);
  expect(["idle", "offered"]).toContain(now);
  expect({ ended, scores }).toEqual({ ended: "aborted", scores: [] });
  await expect(page.locator("#mission-news")).not.toContainText("again");
  await expect.poll(async () => (await missions(page)).marker).toBeUndefined();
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

  // A tree at 180 km/h. The catch holds the car for 5 s first.
  await expect.poll(async () => (await game(page)).police?.phase).not.toBe("caught");
  await put(page, "car", { x: -84.5, z: -97.28 }, 0, 181 / 3.6);
  await expect.poll(async () => (await game(page)).car.wreck).toBe(true);
  const wrecked = await missions(page);
  expect(wrecked.phase).toBe("running");
  expect(wrecked.seconds).toBeGreaterThan(caught.seconds);
  expect(wrecked.errand).toEqual(caught.errand);
  expect(problems).toEqual([]);
});

test("REQ-050 a car repair shop paints the car, also for the next visit", async ({ page }) => {
  test.setTimeout(240_000);
  const problems = await load(page);
  const dialog = page.getByRole("dialog", { name: "Paint the car" });
  await drive(page);
  // Away from a workshop the key does nothing.
  await page.keyboard.press("KeyC");
  await expect(dialog).toBeHidden();
  expect((await game(page)).car.colour).toBe(RED);
  await put(page, "car", WORKSHOP, 1.6);
  await expect(page.locator("#mission")).toHaveText("Press C to paint the car", {
    timeout: 60_000,
  });
  await expect(page.locator("#mission-news")).toHaveText(
    "Sinan Medinelli can paint your car. Press C to choose a colour.",
  );
  await page.keyboard.press("KeyC");
  await expect(dialog.getByRole("radio", { name: "Red" })).toBeChecked();
  await expect(dialog.getByRole("radio")).toHaveCount(10);
  await dialog.getByText("Turquoise").click();
  await expect.poll(async () => (await game(page)).car.colour).toBe(TURQUOISE);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.reload();
  await ready(page);
  expect((await game(page)).car.colour).toBe(TURQUOISE);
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
  await expect
    .poll(
      async () => {
        if ((await missions(page)).from === "person") return "person";
        if ((await meet()) === undefined) return "nobody";
        await ticksPassed(page, await ticks(page), 15);
        return (await missions(page)).from;
      },
      { timeout: 150_000, intervals: [100] },
    )
    .toBe("person");
  const { errand } = await missions(page);
  expect(errand?.id).toBe("school");
  await page.keyboard.press("KeyE");
  await phase(page, "running");
  expect((await missions(page)).errand).toEqual(errand);
  expect(problems).toEqual([]);
});

for (const [what, broken] of [
  ["without shops.json", false],
  ["with a broken shops.json", true],
] as const) {
  test(`REQ-050 a world ${what} runs without missions and without an error`, async ({ page }) => {
    if (broken) {
      await page.route("**/shops.json", (route) => route.fulfill({ body: "{ not JSON" }));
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

/** No part of the HUD covers another one or a touch button, and each is on the screen. */
async function expectClear(page: Page, label: string) {
  const touch = await page.evaluate(() => document.body.classList.contains("touch-active"));
  // On a touch screen the errand, the result and the map stand in the HUD box.
  const parts = touch
    ? "header, footer, #police-banner, .touch-controls :is(button, summary)"
    : "header, footer, #police-banner, #minimap, #mission, #mission-result";
  const size = page.viewportSize();
  if (!size) throw new Error("no viewport");
  const boxes = await page.locator(parts).evaluateAll((elements) =>
    // The buttons in the closed settings have a box too.
    elements
      .filter((element) => element.checkVisibility())
      .map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const name = element.getAttribute("aria-label") ?? element.id;
        return { name: name || element.tagName.toLowerCase(), x, y, width, height };
      }),
  );
  const shown = boxes.filter(({ width, height }) => width > 0 && height > 0);
  const pairs = shown.flatMap((a, index) =>
    shown.slice(index + 1).flatMap((b) => (overlaps(a, b) ? [`${a.name} / ${b.name}`] : [])),
  );
  const outside = shown.filter(
    ({ x, y, width, height }) =>
      x < 0 || y < 0 || x + width > size.width || y + height > size.height,
  );
  expect({ pairs, outside: outside.map(({ name }) => name) }, label).toEqual({
    pairs: [],
    outside: [],
  });
  const names = shown.map(({ name }) => name);
  expect(names, label).toContain("police-banner");
}

/** The offer, the running errand at a workshop and the result, each with the police banner. */
async function throughAnErrand(
  page: Page,
  sizes: readonly (readonly [number, number])[],
  press: (what: "errand" | "car") => Promise<void>,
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
    banner.textContent = "Polizei: Bitte anhalten!";
  });
  const everySize = async (what: string) => {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await drawnNow(page);
      await drawnNow(page);
      await expectClear(page, `${what}, ${width} x ${height}`);
    }
  };
  await phase(page, "offered");
  await everySize("offer");
  await press("errand");
  await phase(page, "running");
  const { errand } = await missions(page);
  if (!errand) throw new Error("no errand");
  await press("car");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await put(page, "car", WORKSHOP, 1.6);
  await expect.poll(async () => (await missions(page)).workshop?.name).toBe("Sinan Medinelli");
  await everySize("running at a workshop");
  for (const spot of errand.checkpoints) {
    await put(page, "car", spot);
    await ticksPassed(page, await ticks(page), 2);
  }
  await phase(page, "finished");
  await expect(page.getByRole("region", { name: "Errand result" })).toBeVisible();
  await expect(page.locator("#mission-result li")).toHaveCount(FULL_LIST.length);
  await everySize("result");
  // It was open the whole time.
  await expect(page.getByRole("region", { name: "Errand result" })).toBeVisible();
  expect(problems).toEqual([]);
}

test("REQ-050 on a desktop the errand covers no other part of the HUD", async ({ page }) => {
  test.setTimeout(240_000);
  await throughAnErrand(page, [[1280, 720]], (what) =>
    page.keyboard.press(what === "errand" ? "KeyE" : "KeyF"),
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
    let mapOpen = false;
    await throughAnErrand(
      page,
      [
        [844, 390],
        [390, 844],
        [640, 320],
        [360, 640],
      ],
      async (what) => {
        const name = what === "errand" ? "Accept the errand" : "Get in the car";
        if (!mapOpen) await page.getByRole("button", { name: "Map", exact: true }).tap();
        mapOpen = true;
        await page.getByRole("button", { name }).tap();
      },
    );
  });
});
