// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-074: whole journeys through the normal page, the same ones with the keyboard and by touch on
// a phone. Each step has tests with exact limits elsewhere; here the steps follow each other in one
// game. The waits count game ticks or wait for a state, never for a time on the clock.
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { ticks, ticksPassed } from "./helpers/simTime";

/** The page changes once per frame, and a loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

/** A straight, empty street. */
const STREET = { x: -221.66, z: -431.91, heading: 0.9887 };
/** A tree beside Turnerstraße; the car stands 12 m before it and faces it. */
const BEFORE_TREE = { x: -84.5, z: -109.28, heading: 0 };

/** What the player does, as a key and as the label of its touch button. */
const ACTIONS = {
  ahead: ["KeyW", undefined],
  picnic: ["KeyP", "Picnic"],
  pogo: ["KeyJ", "Pogo stick"],
  leavePogo: ["KeyJ", "Get off the pogo stick"],
  jump: ["Space", "Hold to charge a big jump"],
  getIn: ["KeyF", "Get in the car"],
  getOut: ["KeyF", "Get out of the car"],
  gas: ["KeyW", "Gas pedal"],
  handbrake: ["Space", "Handbrake"],
  repair: ["KeyR", "Hold to repair the car"],
  takeOff: ["KeyV", "Start the toy airplane"],
  land: ["KeyV", "Land the toy airplane"],
  accept: ["KeyE", "Accept the errand"],
} as const;
type Action = keyof typeof ACTIONS;

/** One way to play: with the keyboard, or with a thumb. */
interface Hands {
  press(action: Action): Promise<void>;
  /** Holds the control until the returned function is called. */
  hold(action: Action): Promise<() => Promise<void>>;
  open(menu: "Vehicles" | "Options"): Promise<void>;
  /** Chooses something in a menu. A mouse click would hide the touch controls. */
  choose(entry: Locator): Promise<void>;
  /** Closes the menu, and by touch also the settings panel that led to it. */
  close(menu: Locator): Promise<void>;
}

const keyboard = (page: Page): Hands => ({
  press: (action) => page.keyboard.press(ACTIONS[action][0]),
  async hold(action) {
    const [key] = ACTIONS[action];
    await page.keyboard.down(key);
    return () => page.keyboard.up(key);
  },
  open: (menu) => page.keyboard.press(menu === "Vehicles" ? "KeyG" : "KeyO"),
  choose: (entry) => entry.click(),
  close: (menu) => menu.getByRole("button", { name: "Close" }).click(),
});

async function thumb(page: Page): Promise<Hands> {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number, y?: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined || y === undefined ? [] : [{ id: 1, x, y }],
    });
  const button = (action: Action) =>
    page.getByRole("button", { name: ACTIONS[action][1] ?? "", exact: true });
  return {
    press: (action) => button(action).tap(),
    async hold(action) {
      if (action === "ahead") {
        const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
        await touch("touchStart", width * 0.15, height * 0.7);
        await touch("touchMove", width * 0.15, height * 0.7 - 80);
      } else {
        const box = await button(action).boundingBox();
        if (!box) throw new Error(`no button for ${action}`);
        await touch("touchStart", box.x + box.width / 2, box.y + box.height / 2);
      }
      return async () => {
        await touch("touchEnd");
      };
    },
    async open(menu) {
      const entry = page.locator(menu === "Vehicles" ? "[data-vehicles]" : "[data-options]");
      await page.locator(".touch-settings summary").tap();
      await entry.scrollIntoViewIfNeeded();
      await entry.tap();
    },
    choose: (entry) => entry.tap(),
    async close(menu) {
      await menu.getByRole("button", { name: "Close" }).tap();
      await expect(menu).toBeHidden();
      await page.locator(".touch-settings summary").tap();
      await expect(page.locator("[data-options]")).toBeHidden();
    },
  };
}

const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });

async function load(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./?teleport&volume=0");
  await ready(page);
  return errors;
}

/** The game at one moment. */
const now = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game?.police || !game.missions) throw new Error("window.__game is not set");
    const { mode, player, car, picnic, pogo, plane, police, missions, options } = game;
    return {
      ...{ mode, player: { ...player }, picnic: picnic.state, pogo: pogo && { ...pogo } },
      car: { x: car.x, z: car.z, speed: car.speed, health: car.health, vehicle: car.vehicle },
      ...{ plane: plane && { ...plane }, police: { ...police }, missions, options: { ...options } },
    };
  });
type Now = Awaited<ReturnType<typeof now>>;

/** Waits until the game shows this value. */
const until = <T>(page: Page, read: (state: Now) => T) =>
  expect.poll(async () => read(await now(page)));

/** Puts the walker or the car somewhere, as if it had walked or driven there. */
const put = (
  page: Page,
  who: "walker" | "car",
  { x, z, heading = 0 }: { x: number; z: number; heading?: number },
) =>
  page.evaluate(
    ([who, x, z, heading]) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: string, x: number, z: number, heading: number) => void;
      };
      __teleport(who, x, z, heading);
    },
    [who, x, z, heading] as const,
  );

const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

/** Holds a control for some game time. */
async function holdFor(page: Page, hands: Hands, action: Action, seconds: number) {
  const release = await hands.hold(action);
  await ticksPassed(page, await ticks(page), seconds * 60);
  await release();
}

/** Stops the car with the handbrake. */
async function halt(page: Page, hands: Hands) {
  const release = await hands.hold("handbrake");
  await until(page, ({ car }) => Math.abs(car.speed)).toBeLessThan(0.05);
  await release();
}

/** Gets into the car from beside it. */
async function getIn(page: Page, hands: Hands) {
  const { car } = await now(page);
  await put(page, "walker", { x: car.x + 2.5, z: car.z });
  await hands.press("getIn");
  await until(page, ({ mode }) => mode).toBe("car");
}

/** Changes the vehicle in the menu and drives it some metres down the empty street. */
async function driveA(page: Page, hands: Hands, name: "Buggy" | "Tank") {
  await put(page, "car", STREET);
  await hands.open("Vehicles");
  const menu = page.getByRole("dialog", { name: "Vehicles" });
  await hands.choose(menu.getByText(name, { exact: true }));
  await until(page, ({ car }) => car.vehicle).toBe(name.toLowerCase());
  await hands.close(menu);
  await expect(menu).toBeHidden();
  const release = await hands.hold("gas");
  await until(page, ({ car }) => apart(car, STREET)).toBeGreaterThan(4);
  await release();
  await expect(page.locator("#mode")).toContainText(name);
  await halt(page, hands);
}

/** On foot, a picnic, the pogo stick, a crash, a repair, all vehicles, and options that stay. */
async function outAndAbout(page: Page, hands: Hands) {
  const errors = await load(page);
  expect(await now(page)).toMatchObject({ mode: "walk", car: { vehicle: "hatchback" } });
  await put(page, "walker", STREET);
  const start = await now(page);
  const stop = await hands.hold("ahead");
  await until(page, ({ player }) => apart(player, start.player)).toBeGreaterThan(3);
  await stop();

  await hands.press("picnic");
  await until(page, ({ picnic }) => picnic).toBe("sitting");
  await hands.press("picnic");
  await until(page, ({ picnic }) => picnic).toBe("idle");

  await hands.press("pogo");
  await until(page, ({ pogo }) => pogo?.bounces ?? 0).toBeGreaterThan(0);
  const letGo = await hands.hold("jump");
  await until(page, ({ pogo }) => pogo?.lastJump).toBe(2.5);
  await letGo();
  await hands.press("leavePogo");
  await until(page, ({ pogo }) => pogo).toBeUndefined();

  // A crash into a tree costs health; holding the repair control brings it back.
  await getIn(page, hands);
  await put(page, "car", BEFORE_TREE);
  const brake = await hands.hold("gas");
  await until(page, ({ car }) => car.health).toBeLessThan(100);
  await brake();
  await halt(page, hands);
  const release = await hands.hold("repair");
  await until(page, ({ car }) => car.health).toBe(100);
  await release();

  await driveA(page, hands, "Buggy");
  await driveA(page, hands, "Tank");

  await hands.open("Options");
  const options = page.getByRole("dialog", { name: "Options" });
  await hands.choose(options.getByText("Car damage", { exact: true }));
  await until(page, ({ options }) => options.carDamage).toBe(false);
  await hands.close(options);
  await hands.press("getOut");
  await until(page, ({ mode }) => mode).toBe("walk");

  await page.reload();
  await ready(page);
  expect(await now(page)).toMatchObject({
    mode: "walk",
    car: { vehicle: "tank", health: 100 },
    options: { carDamage: false, policeChases: true },
  });
  expect(errors).toEqual([]);
}

/** An errand from the offer to the result, a police chase up to the arrest, and a flight. */
async function errandChaseFlight(page: Page, hands: Hands) {
  const errors = await load(page);
  await until(page, ({ missions }) => missions.phase).toBe("offered");
  await hands.press("accept");
  await until(page, ({ missions }) => missions.phase).toBe("running");
  const checkpoints = (await now(page)).missions.errand?.checkpoints ?? [];
  expect(checkpoints.length).toBeGreaterThan(0);
  // Only metres on foot give a target time, and with it points.
  await put(page, "walker", STREET);
  const stop = await hands.hold("ahead");
  await until(page, ({ player }) => apart(player, STREET)).toBeGreaterThan(8);
  await stop();
  for (const [index, spot] of checkpoints.entries()) {
    expect((await now(page)).missions).toMatchObject({ phase: "running", reached: index });
    await put(page, "walker", spot);
    // The last one ends the errand.
    await until(
      page,
      ({ missions }) => missions.reached > index || missions.phase !== "running",
    ).toBe(true);
  }
  await until(page, ({ missions }) => missions.scores.length).toBe(1);

  await getIn(page, hands);
  // Four crashes with traffic cars, as the traffic reports them.
  await page.evaluate(() => {
    for (const id of [101, 102, 103, 104]) {
      const { x, z, heading } = window.__game?.car ?? { x: NaN, z: NaN, heading: NaN };
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      window.dispatchEvent(
        new CustomEvent("traffic-crash", {
          detail: {
            ...{ kind: "car", point: [x + 2.05 * sin, z + 2.05 * cos], normal: [-sin, -cos] },
            ...{ impactSpeed: 6 / 3.6, id },
          },
        }),
      );
    }
  });
  await until(page, ({ police }) => police.phase).toBe("chasing");
  await page.waitForFunction(() => window.__game?.police?.phase === "caught", null, {
    timeout: 180_000,
  });
  // After the arrest the player stands beside the car, is free again, and the car obeys.
  await page.waitForFunction(() => window.__game?.police?.phase !== "caught", null, {
    timeout: 120_000,
  });
  await until(page, ({ mode }) => mode).toBe("walk");
  await getIn(page, hands);
  const { car } = await now(page);
  const release = await hands.hold("gas");
  await until(page, (state) => apart(state.car, car)).toBeGreaterThan(1);
  await release();
  await halt(page, hands);
  await hands.press("getOut");
  await until(page, ({ mode }) => mode).toBe("walk");

  const ground = await now(page);
  await hands.press("takeOff");
  await until(page, ({ plane }) => (plane ? plane.y - plane.groundY : 0)).toBeGreaterThan(8);
  await holdFor(page, hands, "ahead", 2);
  await until(page, ({ plane }) => (plane ? apart(plane, ground.player) : 0)).toBeGreaterThan(5);
  await hands.press("land");
  await until(page, ({ mode, plane }) => [mode, plane]).toEqual(["walk", undefined]);
  expect(errors).toEqual([]);
}

test("REQ-074 with the keyboard: on foot, picnic, pogo stick, crash and repair, buggy and tank, options after a reload", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await outAndAbout(page, keyboard(page));
});

test("REQ-074 with the keyboard: an errand from start to end, a police chase and arrest, the airplane", async ({
  page,
}) => {
  test.setTimeout(420_000);
  await errandChaseFlight(page, keyboard(page));
});

test.describe("a phone", () => {
  test.use({
    ...{ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 },
    ...{ hasTouch: true, isMobile: true },
  });

  test("REQ-074 by touch: on foot, picnic, pogo stick, crash and repair, buggy and tank, options after a reload", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await outAndAbout(page, await thumb(page));
  });

  test("REQ-074 by touch: an errand from start to end, a police chase and arrest, the airplane", async ({
    page,
  }) => {
    test.setTimeout(420_000);
    await errandChaseFlight(page, await thumb(page));
  });
});
