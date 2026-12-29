// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: at night the street lamps throw pools of light, and the headlamps light the street. A lamp
// that a car has hit and a car without its driver are dark. The scenes run on the manual clock.
import { expect, test, type Page } from "../helpers/test";
import { captureSceneFailure, openScene } from "../helpers/scene";

test.describe.configure({ timeout: 300_000 });
test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** A street lamp of the Reiherweg, and the way (length 1) along the street there. */
const LAMP = { x: -96.34, z: -84.86 };
const WAY = { x: -0.7888, z: 0.6147 };
const HEADING = Math.atan2(WAY.x, WAY.z);
/** The place so far (m) along the street from the lamp, and so far to its left. */
const spot = (along: number, left = 0) => ({
  x: LAMP.x + along * WAY.x + left * WAY.z,
  z: LAMP.z + along * WAY.z - left * WAY.x,
});
interface Place {
  readonly x: number;
  readonly z: number;
}

/** Everything that draws tells it to this hook of three.js, so the test finds the scene. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const tools = new EventTarget();
    const seen: unknown[] = [];
    Object.assign(window, { __THREE_DEVTOOLS__: tools, __seen: seen });
    tools.addEventListener("observe", (event) => seen.push((event as CustomEvent).detail));
  });

/** What the materials of the scene and the programs on the graphics card know of the lamps. */
const lampsInShaders = (page: Page) =>
  page.evaluate(() => {
    type Uniforms = Record<string, { value: ArrayLike<number> }>;
    interface Renderer {
      isWebGLRenderer?: true;
      getContext(): WebGL2RenderingContext;
      properties: { get(material: object): { uniforms?: Uniforms } };
      info: { programs: { program: WebGLProgram }[] };
    }
    interface Scene {
      isScene?: true;
      children: unknown[];
      traverse(visit: (object: { material?: object | object[] }) => void): void;
    }
    const seen = (window as unknown as { __seen: (Renderer & Scene)[] }).__seen;
    const renderer = seen.find((object) => object.isWebGLRenderer);
    const scene = seen.find((object) => object.isScene && object.children.length > 5);
    if (!renderer || !scene) throw new Error("three.js does not show its scene");
    const numbers = new Set<unknown>();
    const maps = new Set<unknown>();
    let materials = 0;
    scene.traverse(({ material }) => {
      for (const one of [material ?? []].flat()) {
        const { uniforms } = renderer.properties.get(one);
        if (!uniforms?.directionalLights) continue;
        materials++;
        numbers.add(uniforms.lampLight?.value);
        maps.add(uniforms.lampMaps?.value);
      }
    });
    const gl = renderer.getContext();
    // The strength in the last picture that each program drew.
    const strengths = renderer.info.programs.flatMap(({ program }) => {
      const place = gl.getUniformLocation(program, "lampLight[0]");
      return place ? [(gl.getUniform(program, place) as Float32Array)[0]] : [];
    });
    const [shared] = [...numbers] as ArrayLike<number>[];
    return {
      ...{ materials, numbers: numbers.size, maps: maps.size, strengths },
      now: Array.from(shared ?? []),
    };
  });

const play = (page: Page, spec: Omit<SceneSpec, "hz" | "seed" | "inputs">) =>
  page.evaluate(async (spec) => {
    const game = window.__game;
    if (!game?.runScene) throw new Error("Missing scene hook");
    const trace = await game.runScene({ ...spec, hz: 60, seed: 1, inputs: [] } as SceneSpec);
    return { posts: game.posts, car: game.car, ground: trace.at(-1)?.player.groundY ?? NaN };
  }, spec);

/** Gets out of the car, and waits until the door has shut. */
const getOut = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game?.capture) throw new Error("Missing capture hook");
    game.capture.tick([{ code: "KeyF", type: "down" }]);
    game.capture.tick([{ code: "KeyF", type: "up" }]);
    for (let i = 0; i < 90; i++) game.capture.tick([]);
    return game.mode;
  });

/** The mean red, green and blue of the middle of a picture that looks down at a place. */
async function lightAt(page: Page, { x, z }: Place, ground: number) {
  await page.evaluate(
    async (camera) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook");
      await game.capture.frame({ camera });
      if (game.graphics?.errors.length) throw new Error(game.graphics.errors.join());
    },
    { eye: { x: x + 3, y: ground + 5, z: z + 3 }, target: { x, y: ground, z } },
  );
  const png = await page.screenshot({
    style: "body > :not(canvas) { visibility: hidden !important; }",
  });
  const [red, green, blue] = await page.evaluate(async (base64) => {
    const answer = await fetch(`data:image/png;base64,${base64}`);
    const image = await createImageBitmap(await answer.blob(), 400, 210, 160, 120);
    const context = new OffscreenCanvas(1, 1).getContext("2d");
    if (!context) throw new Error("no 2D context");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data] as [number, number, number];
  }, png.toString("base64"));
  return { warmth: red / blue, bright: (red + green + blue) / 3 };
}

test("REQ-075 lamps light the street at night, but not a broken one and not a parked car", async ({
  page,
}) => {
  await watch(page);
  await openScene(page, "&quality=high&time=night");

  // The car stands beyond the pool of the lamp and shines down the street.
  const start = { ...spot(14, 3), heading: HEADING };
  const { ground } = await play(page, { mode: "car", car: start, ticks: 1 });
  const ahead = spot(24, 3);
  const lit = await lightAt(page, ahead, ground);
  const shaders = await lampsInShaders(page);
  expect(await getOut(page)).toBe("walk");
  const parked = await lightAt(page, ahead, ground);
  console.log("Ahead of the car:", lit, parked, "lamps in the shaders:", shaders);
  expect(lit.bright).toBeGreaterThan(1.5 * parked.bright);

  // Every material shares the numbers and the map, and after the picture their strength is 0.
  expect(shaders.materials).toBeGreaterThan(50);
  expect([shaders.numbers, shaders.maps]).toEqual([1, 1]);
  expect(shaders.now[0]).toBe(0);
  // Every program on the graphics card drew this picture with the light.
  expect(shaders.strengths.length).toBeGreaterThan(5);
  expect(new Set(shaders.strengths)).toEqual(new Set([1]));

  const pool = await lightAt(page, spot(0, 1), ground);
  await openScene(page, "&quality=high&time=night");
  const hit = await play(page, {
    ...{ mode: "car", ticks: 60 },
    car: { ...spot(-6), heading: HEADING, speedMps: 15 },
  });
  expect(hit.posts.knocked).toHaveLength(1);
  expect(hit.posts.knocked[0]).toMatchObject({ kind: "lamp", x: LAMP.x, z: LAMP.z });
  expect(await getOut(page)).toBe("walk");
  const broken = await lightAt(page, spot(0, 1), ground);
  console.log("Below the lamp:", pool, broken);
  expect(pool.bright).toBeGreaterThan(1.5 * broken.bright);
  expect(pool.warmth).toBeGreaterThan(1.1);
  // Only the blue light of the moon is left.
  expect(broken.warmth).toBeLessThan(1);
});

test("REQ-075 a car that the player has taken lights the street ahead until they get out", async ({
  page,
}) => {
  await openScene(page, "&quality=high&time=night&teleport");
  const start = { ...spot(14, 3), heading: HEADING };
  const { ground } = await play(page, { mode: "car", car: start, ticks: 1 });
  await page.evaluate(() => {
    const game = window.__game;
    if (!game?.takeCar || !game.capture) throw new Error("Missing hooks");
    // The delivery van: its lamps stand elsewhere than those of the red car.
    game.takeCar(6);
    for (let i = 0; i < 2; i++) game.capture.tick([]);
  });
  const ahead = spot(24, 3);
  const lit = await lightAt(page, ahead, ground);
  expect(await getOut(page)).toBe("walk");
  const parked = await lightAt(page, ahead, ground);
  console.log("Ahead of the van:", lit, parked);
  expect(lit.bright).toBeGreaterThan(1.5 * parked.bright);
});

test("REQ-075 low quality has the pools of light, too, and the day has none", async ({ page }) => {
  await openScene(page, "&quality=low&time=night");
  const player = { ...spot(6), heading: HEADING };
  const { ground } = await play(page, { mode: "walk", player, ticks: 1 });
  const [pool, beyond] = [
    await lightAt(page, spot(0, 1), ground),
    await lightAt(page, spot(17, 1), ground),
  ];
  console.log("Low quality:", pool, beyond);
  expect(pool.bright).toBeGreaterThan(1.5 * beyond.bright);
  expect(pool.warmth).toBeGreaterThan(1.2 * beyond.warmth);

  await watch(page);
  await openScene(page, "&quality=low");
  await play(page, { mode: "walk", player, ticks: 1 });
  await lightAt(page, spot(0, 1), ground);
  const { materials, numbers, now, strengths } = await lampsInShaders(page);
  expect(materials).toBeGreaterThan(50);
  expect([numbers, now[0]]).toEqual([1, 0]);
  expect(new Set(strengths)).toEqual(new Set([0]));
});
