// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from "../helpers/test";
import { PerspectiveCamera, Vector3 } from "three";
import type { StreetLifeData } from "../../../src/street";
import { openScene } from "../helpers/scene";
import { pixelRatios } from "../helpers/scenePixels";
import { contactAt } from "../helpers/sceneWorld";
import { replaceWorldFiles } from "../helpers/worldRoute";

async function readStreetLife(page: Page) {
  const manifestResponse = await page.request.get("world/turnerschule/manifest.json");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as { files: { streetlife?: string } };
  expect(manifest.files.streetlife).toBe("streetlife.json");
  const response = await page.request.get(`world/turnerschule/${manifest.files.streetlife}`);
  expect(response.ok()).toBe(true);
  return (await response.json()) as StreetLifeData;
}

const scene = { hz: 60, seed: 1, inputs: [] } as const;

async function advanceScene(page: Page, ticks: number) {
  await page.evaluate((count) => {
    const capture = window.__game?.capture;
    if (!capture) throw new Error("Missing capture hook.");
    for (let tick = 0; tick < count; tick++) capture.tick([]);
  }, ticks);
}

function probe(view: SceneCamera, point: SceneVector, size: number) {
  const camera = new PerspectiveCamera(55, 960 / 540);
  camera.position.copy(view.eye);
  camera.lookAt(view.target.x, view.target.y, view.target.z);
  camera.updateMatrixWorld();
  const pixel = new Vector3(point.x, point.y, point.z).project(camera);
  return {
    left: Math.round((pixel.x + 1) * 480 - size / 2),
    top: Math.round((1 - pixel.y) * 270 - size / 2),
    width: size,
    height: size,
  };
}

test("REQ-021 the mapped traffic lights change and the road markings are visible", async ({
  page,
}, info) => {
  const data = await readStreetLife(page);
  const signal = data.signals.find(
    ({ x, z, kind }) => x === 118.84 && z === -269.24 && kind === "car",
  );
  if (!signal) throw new Error("Missing mapped signal head.");
  expect(data.signalNodes).toContain(7212785584);
  // The head serves the crossing road (group 1): red from 0 s to 24 s, green from 25 s to 37 s.
  expect(signal.group).toBe(1);
  const lamp = data.lamps.find(([x, z]) => x === 108.53 && z === -272.07);
  if (!lamp) throw new Error("Missing mapped street lamp.");
  const [x, z, heading] = lamp;
  const signalGround = contactAt(signal);
  const lens = {
    x: signal.x + 0.305 * Math.cos(signal.heading),
    z: signal.z + 0.305 * Math.sin(signal.heading),
  };
  const paint = { x: 116.89, z: -270.265 };
  const view = {
    eye: { x: 111.5, y: signalGround + 4.3, z: -261 },
    target: { x: 115.8, y: signalGround + 2.5, z: -272 },
  };
  await openScene(page);
  const red = await page.evaluate(
    async ({ spec, camera }) => {
      const game = window.__game;
      if (!game?.runScene) throw new Error("Missing scene hook.");
      await game.runScene({ ...spec, mode: "walk", ticks: 1, screenshotCamera: camera });
      return game.streetLife?.aspect;
    },
    { spec: scene, camera: view },
  );
  // Two phases: the main road drives while the crossing road stands.
  expect(red).toEqual(["green", "red"]);
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  const filename = "streetlife-junction.png";
  const path = process.env.STREETLIFE_SCREENSHOTS;
  const png = await page.screenshot({
    path: path ? `${path}/${filename}` : info.outputPath(filename),
  });
  await info.attach(filename, { body: png, contentType: "image/png" });
  const [redLens, paintPixels, lampPixels] = await pixelRatios(page, png, [
    { ...probe(view, { ...lens, y: signalGround + 3.62 }, 5), colour: "signalRed" },
    { ...probe(view, { ...paint, y: contactAt(paint) + 0.02 }, 5), colour: "paint" },
    {
      ...probe(
        view,
        {
          x: x + 1.35 * Math.cos(heading),
          y: contactAt({ x, z }) + 6.295,
          z: z + 1.35 * Math.sin(heading),
        },
        5,
      ),
      colour: "lamp",
    },
  ]);
  expect(redLens, "the rendered red lens").toBeGreaterThan(0.08);
  expect(paintPixels, "white stop line on the asphalt").toBeGreaterThan(0.35);
  expect(lampPixels, "the glowing lamp head").toBeGreaterThan(0.08);

  const { green, cycle } = await page.evaluate(async (camera) => {
    const game = window.__game;
    if (!game?.capture) throw new Error("Missing capture hook.");
    // 30 s: 5 s into the green phase of group 1.
    const cycle: string[] = [];
    for (let tick = 1; tick < 1800; tick++) {
      game.capture.tick([]);
      const pair = game.streetLife?.aspect.join(" ") ?? "";
      if (cycle.at(-1) !== pair) cycle.push(pair);
    }
    await game.capture.frame({ camera });
    return { green: game.streetLife?.aspect, cycle };
  }, view);
  // One road drives, then both stand, then the other road drives.
  expect(cycle).toEqual(["green red", "amber red", "red red", "red redAmber", "red green"]);
  expect(green).toEqual(["red", "green"]);
  const [greenLens] = await pixelRatios(page, await page.screenshot(), [
    {
      ...probe(view, { ...lens, y: signalGround + 2.88 }, 5),
      colour: "signalGreen",
    },
  ]);
  expect(greenLens, "the rendered green lens").toBeGreaterThan(0.08);
});

for (const kmh of [40, 80]) {
  test(`REQ-022 a Turnerstraße pass at ${kmh} km/h`, async ({ page }, info) => {
    const data = await readStreetLife(page);
    const trap = data.speedTraps.find((record) => record.street === "Turnerstraße");
    if (!trap) throw new Error("Missing Turnerstraße camera.");
    const { x, z, heading } = trap;
    await openScene(page);
    const car = {
      x: x - Math.cos(heading) * 0.6,
      z: z - Math.sin(heading) * 0.6,
      heading: Math.PI / 2 - heading,
      speedMps: kmh / 3.6,
    };
    const y = contactAt(trap);
    const screenshotCamera = {
      eye: { x: x + 7, y: y + 4, z: z - 7 },
      target: { x: x - 3, y: y + 1.3, z: z + 1 },
    };
    const crossed = await page.evaluate(
      async ({ spec, car, camera }) => {
        const run = window.__game?.runScene;
        if (!run) throw new Error("Missing scene hook.");
        const trace = await run({
          ...spec,
          car,
          mode: "car",
          ticks: 16,
          screenshotCamera: camera,
        });
        const last = trace.at(-1);
        if (!last) throw new Error("Missing final car pose.");
        return last.car;
      },
      { spec: scene, car, camera: screenshotCamera },
    );
    expect(
      (crossed.x - x) * Math.cos(heading) + (crossed.z - z) * Math.sin(heading),
    ).toBeGreaterThan(0);
    const notice = page.locator("#ticket");
    const flash = page.locator("#speed-trap-flash");
    if (kmh === 80) {
      await expect(notice).toHaveText("Ticket: 80 km/h, 50 allowed");
      expect(
        Number(await flash.evaluate((element) => getComputedStyle(element).opacity)),
      ).toBeGreaterThan(0);
      const filename = "streetlife-trap.png";
      const path = process.env.STREETLIFE_SCREENSHOTS;
      const png = await page.screenshot({
        path: path ? `${path}/${filename}` : info.outputPath(filename),
      });
      await info.attach(filename, { body: png, contentType: "image/png" });
      await advanceScene(page, 25);
      await expect(flash).toHaveCSS("opacity", "0");
      await expect(notice).toBeVisible();
      await advanceScene(page, 180);
      await expect(notice).toBeHidden();
    } else {
      await expect(notice).toBeHidden();
      await expect(notice).toBeEmpty();
      await expect(flash).toHaveCSS("opacity", "0");
    }
  });
}

test("REQ-021 a traffic car waits at the displayed red and passes on green", async ({ page }) => {
  // One short approach with a seeded traffic spawn and an unobstructed exit.
  const approach = {
    format: 1,
    unit: 1,
    nodes: { id: [7], xz: [100, 0] },
    lanes: [
      { p: [70, 0, 100, 0], v: 30, next: [1], to: 0 },
      { p: [100, 0, 135, 0], v: 30, next: [], j: 0 },
    ],
    walk: { xz: [], e: [] },
  };
  const signal = {
    signalNodes: [7],
    // Lane 0 drives along +x (heading 0) into node 7, controlled by group 1.
    signalApproaches: [[7, 0, 1]],
    signals: [{ x: 100, z: -2, heading: Math.PI, kind: "car", group: 1 }],
  };
  await replaceWorldFiles(page, {
    "roadgraph.json": (route) => route.fulfill({ json: approach }),
    "streetlife.json": (route) => route.fulfill({ json: signal }),
  });
  await page.goto("./?scene=1&npc=1");
  await page.waitForFunction(() => typeof window.__game?.runScene === "function");
  const { red, green, waiting, passing } = await page.evaluate(async (spec) => {
    const game = window.__game;
    const camera = { eye: { x: 0, y: 25, z: 0 }, target: { x: -1, y: 25, z: 0 } };
    if (!game?.runScene) throw new Error("Missing scene hook.");
    await game.runScene({ ...spec, mode: "fly", returnTo: "walk", camera, ticks: 300 });
    if (!game.capture) throw new Error("Missing capture hook.");
    for (let tick = 300; tick < 600; tick++) game.capture.tick([]);
    // Group 1 is red from 0 s to 24 s, so the car arrives at red and can stop.
    const readAspect = () => game.streetLife?.aspect[1];
    const red = readAspect();
    const waiting = game.npc?.states.cars[0];
    // 30 s: 5 s after group 1 turned green.
    for (let tick = 600; tick < 1800; tick++) game.capture.tick([]);
    return {
      red,
      green: readAspect(),
      waiting,
      passing: game.npc?.states.cars.find((car) => car.id === waiting?.id),
    };
  }, scene);
  expect(red).toBe("red");
  expect(waiting?.x).toBeGreaterThan(94);
  expect(waiting?.x).toBeLessThan(100);
  expect(waiting?.speed).toBeLessThan(0.1);
  expect(green).toBe("green");
  expect(passing?.x).toBeGreaterThan(100);
  expect(passing?.speed).toBeGreaterThan(0);
});
