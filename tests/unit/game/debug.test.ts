// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045: what the browser tests read of the game, and the hook that puts the player somewhere.
import { Object3D, PerspectiveCamera } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newCarSession } from "../../../src/car/session";
import { redHatchback } from "../../../src/car/spec";
import { BUS, paintOf, POLICE_VARIANT } from "../../../src/cars/carShapes";
import {
  createTestView,
  installSendCar,
  installTakeCar,
  installTeleport,
  type Teleport,
  type GameView,
  type LiveSources,
  type TestView,
  type ViewSources,
} from "../../../src/game/debug";
import { DEFAULT_OPTIONS } from "../../../src/game/options";
import { createPlay, type Play } from "../../../src/game/play";
import { IDLE_PICNIC } from "../../../src/picnic/state";

/** Every value that a browser test may ask for. Add here what a feature adds to the view of today. */
const KEYS = (
  "mode player inside cats crows picnic pogo chute plane fps figure render memory shaderPrograms " +
  "startRender shadow staticShadowUpdates car jumps missions options police ticks drawn orbit " +
  "touch npc profile audio streetLife posts broken hull effects camera runScene graphics capture"
).split(" ");

/** Only what the view reads: the rest of the game is not here. */
type Loose<T> = { readonly [K in keyof T]?: unknown };

const at = (name: string, x: number, y: number, z: number) => {
  const thing = new Object3D();
  thing.name = name;
  thing.position.set(x, y, z);
  return thing;
};

function vehicle() {
  const root = at("car", 0, 100, 0);
  return {
    spec: redHatchback,
    root,
    motion: { body: { pitch: 0.02 } },
    wear: { originals: new Map([["door", 1]]), looks: [] as unknown[], decals: { shown: "none" } },
  };
}
function playNow(more: Loose<Play> = {}) {
  const feet = [{ planted: true }, { planted: false }];
  return createPlay({
    session: newCarSession({ x: 5, z: 6, heading: 0.5 }),
    ...{ vehicle: vehicle(), walker: { x: 1, z: 2, stride: { feet } } },
    ...{ picnic: IDLE_PICNIC, mode: { ground: "walk", flying: false } },
    orbit: { yaw: 1, pitch: 0.35, distance: 6 },
    ...more,
  } as unknown as Play);
}

/** A game that stands still. `live` is what the game may change while it runs. */
function game(more: Loose<ViewSources> = {}, live: Loose<LiveSources> = {}) {
  const now: Record<string, unknown> = {
    audio: {
      ...{ muted: false, started: true, probe: () => ({ state: "running" }) },
      stats: {
        crowCalls: 3,
        crowLevel: 0.4,
        propellerLevel: 0.6,
        squealLevel: 0.7,
        sirenLevel: 0.8,
      },
    },
    ...{ policeDrawn: [], staticShadowUpdates: 2, figureRaise: 0.25, explosions: 1, respawns: 4 },
    ...live,
  };
  const play = playNow();
  const picnicModel = {
    group: new Object3D(),
    ...{ blanket: at("blanket", 1, 0, 1), basket: at("basket", 2, 0, 1) },
    ...{ teapot: at("teapot", 3, 0, 1), cups: [at("cup", 4, 0, 1), at("cup", 5, 0, 1)] },
  };
  const { group, blanket, basket, teapot, cups } = picnicModel;
  group.position.set(100, 10, 0);
  group.add(blanket, basket, teapot, ...cups);
  const sources = {
    ...{ manual: false, play, now: () => now, picnicModel },
    frame: { now: { ticks: 7 }, drawn: { frames: 3, ticks: 6 } },
    world: { heightAt: (x: number) => x / 10 },
    camera: new PerspectiveCamera(50, 2, 0.1, 100),
    renderer: {
      info: {
        render: { calls: 9, triangles: 99, frame: 1 },
        memory: { geometries: 4, textures: 5 },
      },
      getDrawingBufferSize: () => ({ x: 640, y: 360 }),
    },
    effects: { particleCount: 11, glowCount: 12, pointScale: 13 },
    gameOptions: { current: DEFAULT_OPTIONS },
    touch: { stick: { x: 0.1, y: 0.2 }, held: new Set(["ShiftLeft", "KeyR"]) },
    cats: { state: () => [{ x: 1, z: 1 }, undefined], picnicState: () => [undefined, undefined] },
    planeModel: { group: { visible: true } },
    character: { rig: { pelvis: at("pelvis", 0, 1, 0), arms: [{ fore: at("fore", 0, 0, 0) }] } },
    ...{ panelDebris: { count: 1, shards: 2, pieces: [] }, scrape: { sparks: 3, marks: 4 } },
    ...{ ramps: [], jumpNotice: { longest: { length: 12, seconds: 1 } } },
    arrest: { act: undefined, seconds: 0, officers: [] },
    posts: { counts: () => ({ total: 2, bent: 0, broken: 0 }), knocked: () => [] },
    pieces: { count: 6 },
    breakables: { hurtTrees: [], breaks: [], shoved: () => [] },
    ...more,
  } as unknown as ViewSources;
  const page = {} as { readonly __game: GameView; readonly __speedometer: unknown };
  const view = createTestView(page, sources);
  return { page, view, now, play: sources.play, sources, read: page.__game };
}

const classes = { contains: vi.fn((name: string) => name === "touch-active") };
beforeEach(() => vi.stubGlobal("document", { body: { classList: classes } }));
afterEach(() => vi.unstubAllGlobals());

describe("REQ-045 the view of the game", () => {
  it("has the values that the browser tests know, and no others", () => {
    const { read } = game();
    expect(Object.keys(read).sort()).toEqual([...KEYS].sort());
  });

  it("is on the page for good", () => {
    const { page, read } = game();
    expect(() => Object.assign(page, { __game: {} })).toThrow(TypeError);
    expect(() => Object.assign(read, { mode: "fly" })).toThrow(TypeError);
  });

  it("answers with what is true now, not at the start", () => {
    const { page, read, now, play } = game();
    expect([read.fps, read.shadow, read.startRender, read.npc]).toEqual(Array(4).fill(undefined));
    expect(page.__speedometer).toBeUndefined();
    const stats = { cars: 3 };
    Object.assign(now, { fps: { fps: 60, ms: 16 }, npc: { stats }, speedometer: { kmh: 50 } });
    Object.assign(now, { shadow: { x: 1 }, startRender: { calls: 8 }, staticShadowUpdates: 5 });
    expect(read.fps).toEqual({ fps: 60, ms: 16 });
    expect(read.shadow).toEqual({ x: 1 });
    expect(read.startRender).toEqual({ calls: 8 });
    expect(read.staticShadowUpdates).toBe(5);
    expect(read.npc).toBe(stats);
    expect(page.__speedometer).toEqual({ kmh: 50 });
    play.mode = { ground: "car", flying: false };
    expect(read.mode).toBe("car");
  });

  it("gives the small values of the page, the frame and the picture", () => {
    const { read } = game();
    expect(read.mode).toBe("walk");
    expect(read.player).toEqual({ x: 1, z: 2 });
    expect(read.cats).toEqual([{ x: 1, z: 1 }, undefined]);
    expect([read.ticks, read.drawn]).toEqual([7, { frames: 3, ticks: 6 }]);
    expect(read.orbit).toEqual({ yaw: 1, pitch: 0.35, distance: 6 });
    expect(read.options).toBe(DEFAULT_OPTIONS);
    const stick = { x: 0.1, y: 0.2 };
    expect(read.touch).toEqual({ shown: true, stick, held: ["KeyR", "ShiftLeft"] });
    expect(read.render).toEqual({ calls: 9, triangles: 99 });
    expect(read.memory).toEqual({ geometries: 4, textures: 5, programs: 0 });
    expect(read.shaderPrograms).toBe(0);
    expect(read.effects).toEqual({ particles: 11, glow: 12 });
    expect(read.audio).toMatchObject({ muted: false, started: true, crowCalls: 3 });
    expect(read.audio.probe).toEqual({ state: "running" });
  });

  it("counts the shaders once the renderer has some", () => {
    const { read, sources } = game();
    Object.assign(sources.renderer.info, { programs: [1, 2, 3] });
    expect([read.memory.programs, read.shaderPrograms]).toEqual([3, 3]);
  });

  it("reads the field of view from the projection that is drawn", () => {
    const { read, sources } = game();
    // Without an update of the projection, the setting is not in the picture.
    sources.camera.fov = 80;
    expect(read.camera.fov).toBeCloseTo(50, 9);
    expect(read.camera).toMatchObject({ height: 360, pointScale: 13 });
    expect(read.camera.projection).toHaveLength(16);
    sources.camera.position.set(1, 2, 3);
    expect(read.camera.eye).toEqual({ x: 1, y: 2, z: 3 });
  });

  it("gives the bones above the smoothed ground of the gait", () => {
    const { read, sources } = game();
    sources.character.rig.arms[0].fore.rotation.x = -0.5;
    expect(read.figure).toEqual({ pelvis: 0.75, elbow: 0.5, planted: [true, false] });
  });

  it("has no value for the parts that are not there", () => {
    const { read } = game();
    const names = ["inside", "crows", "pogo", "chute", "plane", "missions", "police"] as const;
    expect(names.map((name) => read[name])).toEqual(names.map(() => undefined));
    const others = ["profile", "streetLife", "runScene", "graphics", "capture"] as const;
    expect(others.map((name) => read[name])).toEqual(others.map(() => undefined));
  });

  it("has the hooks of the scenes, the profile and the lights where they are", () => {
    const aspect = vi.fn();
    const sceneHook = { runScene: vi.fn(), graphics: { errors: [] }, capture: { tick: vi.fn() } };
    const more = { streetLife: { aspect, group: 1 }, profiling: { state: () => "profile" } };
    const { read } = game(more, { sceneHook, missions: { state: "errand" } });
    expect(read.runScene).toBe(sceneHook.runScene);
    expect(read.graphics).toBe(sceneHook.graphics);
    expect(read.capture).toBe(sceneHook.capture);
    expect(read.streetLife).toEqual({ aspect });
    expect(read.profile).toBe("profile");
    expect(read.missions).toBe("errand");
  });

  it("tells the door, and the house once the player is in it", () => {
    const porch = { phase: "in", side: "in", stats: { entered: 1 }, house: undefined as unknown };
    const { read } = game({ porch });
    expect(read.inside).toEqual({ phase: "in", side: "in", stats: { entered: 1 } });
    porch.house = { state: () => ({ level: 1 }) };
    expect(read.inside?.house).toEqual({ level: 1 });
  });

  it("tells the crows once they have loaded", () => {
    const bird = { x: 1, y: 2, z: 3, mode: "fly", act: "caw" };
    const yard = { crows: undefined as unknown, feeds: true, throws: 2 };
    const { read } = game({}, { yard });
    expect(read.crows).toBeUndefined();
    const flock = { stats: { fed: 1 }, trust: 0.5, followers: 2, peanuts: [1, 2, 3] };
    yard.crows = { group: { visible: true }, flock: { ...flock, crows: [{ ...bird, secret: 1 }] } };
    expect(read.crows).toEqual({
      ...{ shown: true, feeds: true, throws: 2, fed: 1, trust: 0.5, followers: 2, peanuts: 3 },
      ...{ birds: [bird], calls: 3, level: 0.4 },
    });
  });

  it("tells where the visible things of the picnic are in the world", () => {
    const { read, sources, play } = game();
    const { group, teapot, cups } = sources.picnicModel;
    teapot.visible = false;
    (cups[0] as Object3D).visible = false;
    expect(read.picnic).toEqual({
      ...{ state: "idle", walkerSeated: false },
      ...{ blanket: { x: 101, y: 10, z: 1 }, basket: { x: 102, y: 10, z: 1 }, teapot: undefined },
      ...{ cups: [{ x: 105, y: 10, z: 1 }], cats: [undefined, undefined] },
    });
    group.visible = false;
    play.picnic = { phase: "sitting" } as Play["picnic"];
    expect(read.picnic).toMatchObject({ walkerSeated: true, blanket: undefined, cups: [] });
  });

  it("gives heights above the ground on the pogo stick, under the parachute and in the airplane", () => {
    const { read, play } = game();
    const pogo = { x: 20, y: 3, z: 0, airborne: true, charge: 0.5, bounces: 2, lastJump: 1.5 };
    play.pogo = pogo as Play["pogo"];
    expect(read.pogo).toEqual({
      ...{ airborne: true, height: 1, charge: 0.5, bounces: 2, lastJump: 1.5, spring: 0 },
    });
    play.chute = { x: 30, y: 9, z: 1 } as Play["chute"];
    expect(read.chute).toEqual({ x: 30, y: 9, z: 1, groundY: 3 });
    const pose = { x: 40, y: 50, z: 1, heading: 1, pitch: 0.1, bank: 0.2 };
    play.flight = { plane: { ...pose, vx: 2, vy: 3, vz: 6 } } as Play["flight"];
    expect(read.plane).toEqual({ ...pose, speed: 7, groundY: 4, visible: true, level: 0.6 });
  });

  it("tells the state of the vehicle", () => {
    const { read, play } = game();
    expect(read.car).toMatchObject({
      ...{ x: 5, z: 6, heading: 0.5, speed: 0, vehicle: "hatchback", driver: undefined, gear: "1" },
      ...{ rpm: 0, health: 100, wreck: false, panelDebris: 1, glassShards: 2, dentedParts: 1 },
      ...{ debris: [], sparks: 3, scrapeMarks: 4, explosions: 1, respawns: 4, surface: undefined },
      ...{ colour: undefined, decal: "none", scratchCount: 0 },
    });
    expect(read.car).not.toHaveProperty("slipAngle");
    play.vehicle.root.add(at("driver", 0, 0, 0));
    const paint = { material: { color: { getHex: () => 0xff0000 } } };
    Object.assign(play.vehicle.wear, { looks: [paint] });
    const car = { ...play.car, drive: { gear: -1, rpm: 900 } };
    play.session = { ...play.session, car, wreck: { seconds: 1 } } as unknown as Play["session"];
    const reverse = { driver: true, colour: 0xff0000, gear: "R", rpm: 900, wreck: true };
    expect(read.car).toMatchObject(reverse);
  });

  it("tells the road, and the slip of the tyres only in the scenes", () => {
    const surfaceAt = vi.fn(() => "carriageway");
    const world = { heightAt: () => 0, roads: { surfaceAt } };
    const { read, play } = game({ manual: true, world });
    expect(read.car).toMatchObject({ slipAngle: 0, bodyPitch: 0.02, surface: "carriageway" });
    expect(surfaceAt).toHaveBeenCalledWith(5, 6);
    const car = { ...play.car, tyres: { slipAngle: 0.3 } };
    play.session = { ...play.session, car } as unknown as Play["session"];
    expect(read.car).toHaveProperty("slipAngle", 0.3);
  });

  it("tells the jumps, and how soft the ground is while the wheels are on it", () => {
    const { read, now, play, sources } = game();
    const jumps = { ramps: [], longest: { length: 12, seconds: 1 }, tyreMarks: 0, tracks: 0 };
    expect(read.jumps).toEqual({ ...jumps, flight: undefined, softGround: undefined, squeal: 0.7 });
    now.softAt = (x: number, z: number) => x + z;
    expect(read.jumps.softGround).toBe(11);
    const flight = { above: 1, length: 2, seconds: 0.3 };
    play.session = { ...play.session, car: { ...play.car, flight } } as unknown as Play["session"];
    expect(read.jumps).toMatchObject({ flight, softGround: undefined });
    const { read: marked } = game({ ...sources, stunts: { marks: 8, tracks: 9 } });
    expect(marked.jumps).toMatchObject({ tyreMarks: 8, tracks: 9 });
  });

  it("tells the chase, and the arrest while its figure is drawn", () => {
    const patrol = { phase: "chase", hits: 2, gap: 1.5 };
    const officer = { x: 1, z: 2, shown: true };
    const arrest = { act: "cuff", seconds: 3, officers: [{ ...officer, secret: 1 }] };
    const policeDrawn = [{ x: 7, z: 8, heading: 1, siren: true }];
    const { read, now } = game({ arrest }, { patrol, policeDrawn });
    const car = { x: 7, z: 8, heading: 1 };
    const chase = { ...patrol, car, cars: [car], siren: 0.8 };
    expect(read.police).toEqual({ ...chase, arrest: undefined });
    const figure = { x: 1, y: 2, z: 3, shown: true };
    now.arrested = { ...figure, heading: 1 };
    const scene = { act: "cuff", seconds: 3, figure, officers: [officer] };
    expect(read.police).toEqual({ ...chase, arrest: scene });
  });

  it("tells the posts that are knocked over", () => {
    const post = { kind: "lamp", ref: 4, x: 1, z: 2, radius: 0.1 };
    const posts = {
      ...{ counts: () => ({ total: 2, bent: 1, broken: 0 }), knocked: () => [1] },
      ...{ posts: [undefined, post], state: () => ({ stage: "bent", tilt: 0.3, landed: false }) },
    };
    const breakables = { hasPost: (x: number, z: number) => x === 1 && z === 2 };
    const { read } = game({ posts, breakables });
    const lamp = { kind: "lamp", ref: 4, x: 1, z: 2, stage: "bent", tilt: 0.3, landed: false };
    const knocked = [{ ...lamp, obstacle: true }];
    expect(read.posts).toEqual({ total: 2, bent: 1, broken: 0, knocked });
  });

  it("tells what is broken: fences, trees and parked cars", () => {
    const one = { point: [1, 2], speed: 10 };
    const state = { tilt: 1.5, landed: true, toward: [0, 1] };
    const box = { x: 9, z: 9 };
    const breakables = {
      hurtTrees: ["tree"],
      breaks: [
        { ...one, kind: "fence", barrier: { from: [0, 0], to: [1, 1], ref: 3 } },
        { ...one, kind: "tree", fallen: { x: 5, z: 6, shift: [1, 2], state } },
        { ...one, kind: "bin", fallen: { x: 5, z: 6, state } },
        { ...one, kind: "parkedCar", parked: 0 },
      ],
      parkedCars: () => [box],
      shoved: () => [{ id: 3, body: { x: 1, z: 2, face: "roof", halfHeight: 0.7 } }],
    };
    const { read } = game({ breakables });
    const hit = { x: 1, z: 2, kmh: 36 };
    expect(read.broken).toEqual({
      ...{ pieces: 6, trees: ["tree"], parked: [{ id: 3, x: 1, z: 2, height: 1.4 }] },
      things: [
        { ...hit, kind: "fence", from: [0, 0], to: [1, 1] },
        { ...hit, kind: "tree", tilt: 1.5, landed: true, foot: [6, 8], toward: [0, 1] },
        { ...hit, kind: "bin", tilt: 1.5, landed: true },
        { ...hit, kind: "parkedCar", car: box },
      ],
    });
  });

  it("gives the height and the nose of the hull, also of a model without a body", () => {
    const { read, play } = game();
    expect(read.hull).toEqual({ y: 100, pitch: 0 });
    const body = at("body", 0, 0.5, 0);
    body.rotation.x = 0.25;
    play.vehicle.root.add(body);
    expect(read.hull).toEqual({ y: 100.5, pitch: -0.25 });
  });
});

describe("REQ-045 the values that a feature adds", () => {
  /** The keys of features that are not in the types yet. */
  const add = (view: TestView, values: object) => {
    view.add(values);
  };

  it("are there beside the others, and stay live", () => {
    const { read, view } = game();
    let animals = 1;
    const values = {
      get wildlife() {
        return { animals };
      },
    };
    add(view, values);
    add(view, { cheers: 2 });
    expect(read).toHaveProperty("cheers", 2);
    expect(read).toHaveProperty("wildlife", { animals: 1 });
    animals = 2;
    expect(read).toHaveProperty("wildlife", { animals: 2 });
    expect(Object.keys(read)).toHaveLength(KEYS.length + 2);
    expect(read.mode).toBe("walk");
  });

  it("join a value that is there already, both live", () => {
    const patrol = { phase: "chase", hits: 2, gap: 1.5 };
    const { read, view } = game({}, { patrol });
    let wanted = 1;
    const police = {
      get wanted() {
        return wanted;
      },
    };
    add(view, { police });
    add(view, { police: { checks: { seed: 5 } } });
    expect(read.police).toMatchObject({ hits: 2, wanted: 1, checks: { seed: 5 } });
    [patrol.hits, wanted] = [3, 4];
    expect(read.police).toMatchObject({ hits: 3, wanted: 4, checks: { seed: 5 } });
  });

  it("wait while the value that they join is not there", () => {
    const { read, view, now } = game();
    add(view, { npc: { street: null } });
    expect(read.npc).toBeUndefined();
    now.npc = { stats: { cars: 3 } };
    expect(read.npc).toEqual({ cars: 3, street: null });
  });
});

describe("REQ-016 the hook that puts the player somewhere", () => {
  function hook(search: string, more: object = {}) {
    const page = {} as { readonly __teleport?: Teleport };
    const play = playNow({ picnic: { phase: "sitting" } });
    const calls = { resetCar: vi.fn(), placeWalker: vi.fn(), leavePogo: vi.fn() };
    const custody = { busy: false, breakOff: vi.fn() };
    const sources = { play, porch: undefined, custody: () => custody, ...calls, ...more };
    installTeleport(page, search, sources);
    return { page, play, custody, ...calls };
  }

  it("is only there when the address asks for it", () => {
    expect(hook("?npc=1").page).not.toHaveProperty("__teleport");
    expect(hook("?teleport&npc=1").page.__teleport).toBeTypeOf("function");
  });

  it("puts the car down, still or rolling, and leaves the player where they are", () => {
    const { page, play, resetCar, placeWalker } = hook("?teleport");
    page.__teleport?.("car", 1, 2, 0.5);
    page.__teleport?.("car", 1, 2, 0.5, 9);
    const pose = { x: 1, z: 2, heading: 0.5 };
    expect(resetCar.mock.calls).toEqual([
      [pose, 0],
      [pose, 9],
    ]);
    expect(placeWalker).not.toHaveBeenCalled();
    expect(play.picnic.phase).toBe("sitting");
  });

  it("puts the walker down with the camera behind, off the picnic and the pogo stick", () => {
    const { page, play, placeWalker, leavePogo, resetCar } = hook("?teleport");
    page.__teleport?.("walker", 1, 2, 0.5);
    expect(placeWalker.mock.calls).toEqual([[{ x: 1, z: 2 }, 0.5]]);
    expect(leavePogo).toHaveBeenCalledOnce();
    expect(play.picnic).toBe(IDLE_PICNIC);
    expect(play.orbit).toEqual({ yaw: 0.5, pitch: 0.35, distance: 6 });
    expect(resetCar).not.toHaveBeenCalled();
  });

  it("puts the walker on a storey of the house that they are in", () => {
    const house = { place: vi.fn(), facts: { heading: 2 } };
    const { page, play, placeWalker } = hook("?teleport", { porch: { house } });
    page.__teleport?.("walker", 1, 2, 0.5);
    page.__teleport?.("walker", 1, 2, 0.5, 1);
    expect(house.place.mock.calls).toEqual([
      [1, 2, 0.5, 0],
      [1, 2, 0.5, 1],
    ]);
    expect(play.orbit.yaw).toBe(2.5);
    expect(placeWalker).not.toHaveBeenCalled();
  });

  it("ends an arrest first, but only one that runs", () => {
    const { page, custody } = hook("?teleport");
    page.__teleport?.("walker", 1, 2, 0);
    expect(custody.breakOff).not.toHaveBeenCalled();
    custody.busy = true;
    page.__teleport?.("walker", 1, 2, 0);
    expect(custody.breakOff).toHaveBeenCalledOnce();
    const without = hook("?teleport", { custody: () => undefined });
    without.page.__teleport?.("walker", 1, 2, 0);
    expect(without.placeWalker).toHaveBeenCalledOnce();
  });
});

describe("REQ-098 the hook that puts the player into a car of the street", () => {
  function hook(search: string) {
    const [add, take] = [vi.fn<TestView["add"]>(), vi.fn()];
    installTakeCar({ add }, search, take);
    const [parts] = add.mock.lastCall ?? [];
    return { take, takeCar: (parts as GameView | undefined)?.takeCar };
  }

  it("is only there with ?teleport", () => {
    expect(hook("?volume=0").takeCar).toBeUndefined();
    expect(hook("?teleport").takeCar).toBeDefined();
  });

  it("gives a whole car in the paint of the traffic, or the one that the test asks for", () => {
    const { take, takeCar } = hook("?teleport");
    takeCar?.("police");
    takeCar?.(3, { colour: 0x123456, plate: 9, health: 40 });
    expect(take.mock.calls).toEqual([
      [{ type: "police", colour: paintOf(POLICE_VARIANT, 0), plate: 0, health: 100 }],
      [{ type: 3, colour: 0x123456, plate: 9, health: 40 }],
    ]);
  });
});

it("sends a car into the traffic only with ?teleport (REQ-103)", () => {
  const [add, send] = [vi.fn<TestView["add"]>(), vi.fn(() => 12)];
  installSendCar({ add }, "?volume=0", send);
  expect(add).not.toHaveBeenCalled();
  installSendCar({ add }, "?teleport", send);
  const { sendCar } = add.mock.lastCall?.[0] as GameView;
  expect(sendCar?.(BUS, 3, 4)).toBe(12);
  expect(send).toHaveBeenCalledExactlyOnceWith(BUS, 3, 4);
});
