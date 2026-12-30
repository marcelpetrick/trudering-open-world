// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the hooks of the scene tests and of the profiling run, on a game that only takes notes.
import {
  BoxGeometry,
  DirectionalLight,
  FogExp2,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type WebGLRenderer,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Moment } from "../../../src/game/frame";
import type { ModeState } from "../../../src/game/mode";
import { STEP } from "../../../src/game/walker";
import { createFrameProfile } from "../../../src/perf/frameProfile";
import { createContacts, createSceneHooks, type Stage } from "../../../src/perf/hooks";
import { createProfileHooks } from "../../../src/perf/profileHooks";
import { update as moveTrees } from "../../../src/trees";

vi.mock("../../../src/trees", () => ({ update: vi.fn() }));

const SPAWN = { x: 1, z: 2, heading: 0.5 };
const CAR_SPAWN = { x: 10, z: 20, heading: 1 };
const RENDERER = 0x1f01;
const UNMASKED = 0x9246;

/** What the hooks sent to the keyboard of the page. */
class Key extends Event {
  constructor(
    type: string,
    readonly init: { code: string; repeat: boolean; cancelable: boolean },
  ) {
    super(type, init);
  }
}

function stage() {
  const notes: string[] = [];
  const note =
    (name: string) =>
    (...values: unknown[]) =>
      void notes.push([name, ...values.map((value) => JSON.stringify(value))].join(" "));
  const now = { ticks: 0 } as { -readonly [K in keyof Moment]: Moment[K] };
  const errors = [0];
  const gl = {
    ...{ NO_ERROR: 0, RENDERER, finish: note("finish") },
    getError: () => errors.shift() ?? 0,
    getExtension: vi.fn((): object | null => ({ UNMASKED_RENDERER_WEBGL: UNMASKED })),
    getParameter: (name: number) => (name === UNMASKED ? "Card 5000" : "WebKit"),
  };
  const walker = { x: 3, y: 4, z: 5, heading: 0.25, speed: 1.5 };
  const game: Stage = {
    frame: {
      now,
      step(seconds, steps, rest) {
        now.ticks += steps;
        note("step")(seconds, steps, rest);
      },
      draw: note("draw"),
    },
    gl: gl as unknown as Stage["gl"],
    camera: new PerspectiveCamera(60, 1, 1, 900),
    lookAt: new Vector3(7, 8, 9),
    keys: new Set(["KeyA"]),
    carSpawn: CAR_SPAWN,
    walker: () => walker,
    setMode: note("mode"),
    leavePogo: note("leavePogo"),
    placeWalker: note("walker"),
    resetCar: note("car"),
    turn: note("turn"),
    placeCamera: note("camera"),
    async settle() {
      await Promise.resolve();
      note("settle")();
    },
    ready: note("ready"),
  };
  const take = () => notes.splice(0);
  return { game, gl, errors, notes, note, take, now, walker };
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (work: () => void) => {
    work();
    return 0;
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the contacts of a scene", () => {
  it("are those since the last clear, with who and what", () => {
    const contacts = createContacts();
    contacts.player("wall", 1.5);
    contacts.car("trunk", 8);
    const { now } = contacts;
    expect(now).toEqual([
      { actor: "player", obstacle: "wall", incomingSpeedMps: 1.5 },
      { actor: "car", obstacle: "trunk", incomingSpeedMps: 8 },
    ]);
    contacts.clear();
    contacts.car("blocked", 2);
    expect(contacts.now).toHaveLength(1);
    // A state that was given away does not change any more.
    expect(now).toHaveLength(2);
  });
});

describe("the hooks of the scene tests", () => {
  const SPEC = { mode: "walk", seed: 1, hz: 60, ticks: 3, inputs: [] } as const satisfies SceneSpec;

  function scenes() {
    const base = stage();
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    vi.stubGlobal("KeyboardEvent", Key);
    for (const type of ["keydown", "keyup"]) {
      page.addEventListener(type, (event) => {
        if (!(event instanceof Key)) throw new Error("not a key of the hooks");
        const { code, repeat } = event.init;
        base.note(type)(code, repeat);
      });
    }
    const contacts = createContacts();
    const fog = new FogExp2(0xffffff, 0.01);
    const state = {
      mode: "walk" as const,
      car: { x: 6, z: 7, heading: 2, speed: 9 },
      carY: 11,
      figure: new Vector3(3.5, 4.5, 5.5),
    };
    const hooks = createSceneHooks({
      ...base.game,
      ...{ contacts, fog, spawn: SPAWN },
      state: () => state,
      heightAt: (x, z) => x + z,
      async load() {
        await Promise.resolve();
        base.note("load")();
      },
      endPicnic: base.note("endPicnic"),
      changeVehicle: base.note("vehicle"),
      placeCar: base.note("placeCar"),
      show(look) {
        base.note("show")(look);
        return Promise.resolve();
      },
      second: base.note("second"),
    });
    return { ...base, hooks, contacts, fog };
  }

  it("show a vehicle with its paint and its decal (REQ-083)", async () => {
    const { hooks, take } = scenes();
    const look = { vehicle: "tank", colour: 0x2f7d46, decal: "hearts" } as const;
    await hooks.capture.show(look);
    expect(take()).toEqual([`show ${JSON.stringify(look)}`]);
  });

  it("open a second view and close it (REQ-104)", () => {
    const { hooks, take } = scenes();
    const look = { eye: { x: 1, y: 2, z: 3 }, target: { x: 4, y: 5, z: 6 } };
    hooks.capture.second(look);
    hooks.capture.second();
    expect(take()).toEqual([`second ${JSON.stringify(look)}`, "second "]);
  });

  it("play a scene from its start to its picture", async () => {
    const { hooks, take, contacts, game } = scenes();
    game.camera.position.set(1, 2, 3);
    const { step } = game.frame;
    vi.spyOn(game.frame, "step").mockImplementation((...now) => {
      step(...now);
      if (game.frame.now.ticks === 2) contacts.player("wall", 3);
    });
    const states = await hooks.runScene({
      ...SPEC,
      inputs: [
        { atTick: 0, type: "down", code: "KeyW" },
        { atTick: 1, type: "down", code: "KeyW" },
        { atTick: 2, type: "up", code: "KeyW" },
      ],
    });
    expect(game.keys.size).toBe(0);
    expect(vi.mocked(moveTrees).mock.lastCall).toEqual([0]);
    expect(take()).toEqual([
      ...["load", "endPicnic", "leavePogo", `walker ${JSON.stringify(SPAWN)} 0.5`],
      ...[`car ${JSON.stringify(CAR_SPAWN)} 0`, `car ${JSON.stringify(CAR_SPAWN)} 0`],
      ...["placeCar 0", 'turn {"yaw":0.5,"pitch":0.35,"distance":6}'],
      ...['mode {"ground":"walk","flying":false}', "step 0 0 0"],
      ...['keydown "KeyW" false', `step ${STEP} 1 0`],
      ...['keydown "KeyW" true', `step ${STEP} 1 0`],
      ...['keyup "KeyW" false', `step ${STEP} 1 0`],
      ...["settle", "draw", "finish", "ready"],
    ]);
    expect(states.map(({ tick }) => tick)).toEqual([0, 1, 2, 3]);
    expect(states.map(({ contacts }) => contacts.length)).toEqual([0, 0, 1, 0]);
    expect(states[0]).toEqual({
      ...{ tick: 0, mode: "walk", contacts: [] },
      player: { x: 3, y: 4, z: 5, heading: 0.25, speed: 1.5, groundY: 8 },
      car: { x: 6, y: 11, z: 7, heading: 2, speed: 9, groundY: 13 },
      drawnPlayer: { x: 3.5, y: 4.5, z: 5.5 },
      camera: { eye: { x: 1, y: 2, z: 3 }, target: { x: 7, y: 8, z: 9 } },
    });
  });

  it("start where the scene wants it: places, vehicle, speed, view, camera and rest", async () => {
    const { hooks, take } = scenes();
    const camera = { eye: { x: 0, y: 9, z: 0 }, target: { x: 1, y: 0, z: 1 } };
    const player = { x: 30, z: 40, heading: 3 };
    const car = { x: 50, z: 60, heading: 4, speedMps: 12 };
    await hooks.runScene({
      ...{ ...SPEC, ticks: 1, mode: "fly", returnTo: "car", camera, player, car },
      ...{ vehicle: "tank", walkPitch: 1, frameRest: 0.5, screenshotCamera: camera },
    });
    expect(take()).toEqual([
      ...["load", "endPicnic", "leavePogo", `walker ${JSON.stringify(player)} 3`],
      ...[`car ${JSON.stringify(car)} 0`, 'vehicle "tank"', `car ${JSON.stringify(car)} 12`],
      ...["placeCar 0", 'turn {"yaw":3,"pitch":1,"distance":6}'],
      ...['mode {"ground":"car","flying":true}', `camera ${JSON.stringify(camera)}`],
      ...[`step 0 0 ${STEP / 2}`, `step ${STEP} 1 ${STEP / 2}`],
      ...[`camera ${JSON.stringify(camera)}`, "settle", "draw", "finish", "ready"],
    ]);
  });

  it.each([
    ["another clock", { hz: 30 }, "1–300 ticks at 60 Hz"],
    ["half a tick", { ticks: 1.5 }, "1–300 ticks at 60 Hz"],
    ["no tick", { ticks: 0 }, "1–300 ticks at 60 Hz"],
    ["too many ticks", { ticks: 301 }, "1–300 ticks at 60 Hz"],
    ["a seed that is no whole number", { seed: 0.5 }, "integer seed"],
    ["a rest of a whole tick", { frameRest: 1 }, "frameRest is 0 to below 1"],
    ["a negative rest", { frameRest: -0.1 }, "frameRest is 0 to below 1"],
    [
      "a key after the end",
      { inputs: [{ atTick: 3, type: "down", code: "KeyW" }] },
      "outside the tick range",
    ],
  ])("refuse %s, and the page can still play a scene", async (_, wrong, message) => {
    const { hooks, take } = scenes();
    await expect(hooks.runScene({ ...SPEC, ...wrong } as SceneSpec)).rejects.toThrow(message);
    expect(take()).toEqual(["load"]);
    await expect(hooks.runScene(SPEC)).resolves.toHaveLength(4);
  });

  it("play one scene per page, and step on only after it", async () => {
    const { hooks, take } = scenes();
    expect(() => hooks.capture.tick([])).toThrow("Run a scene before stepping it.");
    await hooks.runScene({ ...SPEC, frameRest: 0.25 });
    await expect(hooks.runScene(SPEC)).rejects.toThrow("Open a fresh scene page for each spec.");
    take();
    expect(hooks.capture.tick([{ type: "down", code: "KeyD" }]).tick).toBe(4);
    expect(hooks.capture.tick([]).tick).toBe(5);
    expect(take()).toEqual([
      ...['keydown "KeyD" false', `step ${STEP} 1 ${STEP / 4}`, `step ${STEP} 1 ${STEP / 4}`],
    ]);
  });

  it("draw a frame from any camera, with its own fog and far plane", async () => {
    const { hooks, take, fog, game } = scenes();
    const camera = { eye: { x: 0, y: 1, z: 2 }, target: { x: 3, y: 4, z: 5 } };
    await hooks.capture.frame({ camera, fogDensity: 0.5, far: 50 });
    expect([fog.density, game.camera.far]).toEqual([0.5, 50]);
    expect(take()).toEqual([`camera ${JSON.stringify(camera)}`, "settle", "draw", "finish"]);
    await hooks.capture.frame({});
    expect([fog.density, game.camera.far]).toEqual([0.01, 900]);
    expect(take()).toEqual(["settle", "draw", "finish"]);
  });

  it("collect the errors of the graphics card and its name", async () => {
    const { hooks, errors, gl } = scenes();
    errors.splice(0, 1, 1280, 1282, 0);
    await hooks.capture.frame({});
    expect(hooks.graphics).toEqual({ errors: [1280, 1282], renderer: "Card 5000" });
    gl.getExtension.mockReturnValue(null);
    expect(hooks.graphics.renderer).toBe("WebKit");
  });
});

describe("the hooks of the profiling run", () => {
  function profiling() {
    const base = stage();
    let clock = 0;
    const profile = createFrameProfile(() => clock);
    const [sun, far] = [new DirectionalLight(), new DirectionalLight()];
    const movers = new DirectionalLight();
    movers.castShadow = true;
    const tree = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    const [trees, road] = [new Group().add(tree), new Group()];
    road.visible = false;
    const render = { calls: 0, triangles: 0 };
    const memory = { geometries: 3, textures: 4 };
    const renderer = {
      info: { render, memory, reset: () => Object.assign(render, { calls: 0, triangles: 0 }) },
      render() {
        render.calls += 1 + Number(trees.visible) + Number(movers.castShadow);
        render.calls += 10 * Number(sun.shadow.needsUpdate);
        render.calls += 100 * Number(far.shadow.needsUpdate);
        render.triangles += 12 * Number(trees.visible);
      },
    } as unknown as WebGLRenderer;
    const resume = vi.fn();
    const settleStart = vi.fn(() => Promise.resolve());
    const loop = vi.fn();
    const place = vi.fn();
    const scene = new Scene();
    const hooks = createProfileHooks({
      ...{ ...base.game, profile, renderer, scene, shadows: { sun, far, movers }, eyeHeight: 1.5 },
      ...{ groups: () => ({ trees: [trees], roads: [road] }), resume, settleStart, loop, place },
      exact: () => ({ random: clock }),
    });
    const pass = (ms: number) => (clock += ms);
    return {
      ...base,
      hooks,
      profile,
      renderer,
      trees,
      tree,
      road,
      movers,
      sun,
      far,
      pass,
      scene,
      place,
    };
  }

  it("give the sections and the counts, and forget them on a reset", () => {
    const { hooks, profile, pass } = profiling();
    profile.begin("draw");
    pass(4);
    profile.end("draw");
    profile.count("skipped");
    hooks.drawn(100);
    hooks.drawn(116);
    const { sections, counts, row, reset } = hooks.state();
    expect(sections.draw?.mean).toBe(4);
    expect(sections.interval).toMatchObject({ count: 1, mean: 16 });
    expect(counts).toEqual({ skipped: 1 });
    expect(row()).toEqual({ draw: 4 });
    reset();
    // The time since a picture before the reset is no interval.
    hooks.drawn(5000);
    expect(hooks.state()).toMatchObject({ sections: {}, counts: {} });
  });

  it("give what the benchmark plays with", () => {
    const { hooks, renderer, scene, movers, tree, place, game, pass } = profiling();
    const { view, memory, ...state } = hooks.state();
    expect(memory).toBe(renderer.info.memory);
    expect(view).toMatchObject({
      renderer,
      scene,
      camera: game.camera,
      movers: movers.shadow.camera,
    });
    expect(view.layerOf(tree)).toBe("trees");
    const target = view.target(8, 4);
    expect([target.width, target.height, target.stencilBuffer]).toEqual([8, 4, true]);
    const pose = { ...CAR_SPAWN, speed: 3 };
    state.place(pose);
    expect(place).toHaveBeenCalledExactlyOnceWith(pose);
    // The recorded run reads the state of the moment (REQ-104).
    expect(state.exact()).toEqual({ random: 0 });
    pass(7);
    expect(state.exact()).toEqual({ random: 7 });
  });

  const START = [
    ["start", 60, []],
    [
      "drive",
      60,
      ['mode {"ground":"car","flying":false}', `car ${JSON.stringify(CAR_SPAWN)} ${50 / 3.6}`],
    ],
    [
      "junction",
      360,
      ["leavePogo", `walker {"x":6,"z":-360} ${-Math.PI * 0.75}`, 'turn {"yaw":0.25}'],
    ],
    [
      "fly",
      60,
      [
        `mode ${JSON.stringify({ ground: "walk", flying: true } satisfies ModeState)}`,
        'camera {"eye":{"x":223,"y":245.5,"z":305},"target":{"x":3,"y":5.5,"z":5}}',
      ],
    ],
  ] as const;

  it.each(START)("prepare the view %s", async (pose, ticks, begin) => {
    const { hooks, take, game } = profiling();
    const step = `step ${STEP} 1 0`;
    const held: boolean[] = [];
    vi.spyOn(game.frame, "step").mockImplementation(() => {
      held.push(game.keys.has("KeyW"));
      Object.assign(game.frame.now, { ticks: game.frame.now.ticks + 1 });
    });
    const capture = await hooks.state().prepare(pose);
    expect(held).toEqual(Array.from({ length: ticks }, () => pose === "drive"));
    expect(take().filter((line) => line !== step)).toEqual([
      ...[...begin, "settle", "draw", "draw", "ready"],
    ]);
    expect(game.keys.size).toBe(0);
    expect(vi.mocked(moveTrees).mock.lastCall).toEqual([ticks * STEP]);
    expect(capture).toMatchObject({
      ...{ eye: [0, 0, 0], target: [7, 8, 9], fov: 60, renderer: "Card 5000", ticks },
    });
  });

  it("measure the view with one layer changed at a time, and put all of it back", async () => {
    const { hooks, trees, road, movers, sun, far } = profiling();
    const { layers, contents } = await hooks.state().prepare("start");
    expect(layers).toEqual([
      { name: "all", calls: 3, triangles: 12 },
      { name: "no trees", calls: 2, triangles: 0 },
      { name: "no roads", calls: 3, triangles: 12 },
      { name: "static shadow redraw", calls: 113, triangles: 12 },
      { name: "no mover shadow", calls: 2, triangles: 12 },
    ]);
    expect(contents).toEqual({
      trees: { meshes: 1, triangles: 12 },
      roads: { meshes: 0, triangles: 0 },
    });
    expect([trees.visible, road.visible, movers.castShadow]).toEqual([true, false, true]);
    expect([sun, far].map(({ shadow }) => shadow.needsUpdate)).toEqual([false, false]);
  });
});
