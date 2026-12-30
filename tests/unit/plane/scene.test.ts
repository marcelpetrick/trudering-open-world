// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057, REQ-071: the airplane in the game: who may take off and from where, where the player gets
// out, and what hangs under the parachute.
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BodySources } from "../../../src/game/bodies";
import { currentMode, planeStart, START_MODE } from "../../../src/game/mode";
import type { PlayerMoment } from "../../../src/game/frame";
import type { Play } from "../../../src/game/play";
import { spawnWalker, STEP } from "../../../src/game/walker";
import { redHatchback } from "../../../src/car/spec";
import { newPlaneCamera, turnPlaneCamera } from "../../../src/plane/camera";
import { createFigurePose } from "../../../src/character/pose";
import { BESIDE, GROUND_EXIT_HEIGHT } from "../../../src/plane/chute";
import { createChuteModel } from "../../../src/plane/chuteModel";
import { newPlane } from "../../../src/plane/flight";
import {
  createPlaneScene,
  FLY_MARGIN,
  type PlaneOptions,
  type PlaneScene,
} from "../../../src/plane/scene";
import { LANDING } from "../../../src/plane/canopy";
import { hangingPose } from "../../../src/plane/landingPose";
import { mountPogo } from "../../../src/pogo/physics";
import { flatGame, GROUND, heightAt } from "../game/flatGame";
import { house, solidsOf } from "./fixtures";

const HOME = { x: 50, z: 60 };
const NO_KEYS = { forward: 0, strafe: 0, run: false };
const DRIVING: Play["mode"] = { ground: "car", flying: false };
const FLYING: Play["mode"] = { ground: "walk", flying: true };
/** The place of the flying airplane in most tests. */
const AT = { x: 5, z: 6, heading: 1 };

interface Setup {
  readonly start?: Partial<Play>;
  readonly canStand?: (x: number, z: number) => boolean;
  readonly houses?: Parameters<typeof house>[0][];
  /** The flight begins this high above the ground. */
  readonly height?: number;
  readonly options?: Partial<PlaneOptions>;
  readonly bodies?: Partial<BodySources>;
}

function setup({ start, canStand = () => true, houses = [], height, options, bodies }: Setup = {}) {
  const plane =
    height === undefined ? undefined : newPlane(AT.x, GROUND + height, AT.z, AT.heading);
  const flight = plane && { plane, pose: { ...plane.last }, view: newPlaneCamera(AT.heading) };
  const game = flatGame(
    { ...(bodies && { bodies }) },
    { ...(flight && { flight, mode: FLYING }), ...start },
  );
  const { play } = game;
  const clampFlyTarget = vi.fn((x: number, z: number, margin: number) => ({
    x: Math.min(100 + margin, x),
    z,
  }));
  const area = { contains: (x: number) => x < 100, clampFlyTarget };
  const warmUp = vi.fn();
  const solids = { ...solidsOf({ houses: houses.map(house), groundAt: heightAt }), warmUp };
  const model = { group: new Group(), update: vi.fn() };
  const canopy = createChuteModel();
  canopy.group.visible = false;
  const fallen = vi.spyOn(canopy, "fall");
  const parts = {
    mountPogo: vi.fn(() => {
      play.pogo = mountPogo(play.walker, game.walkerWorld);
    }),
    leavePogo: vi.fn(() => {
      play.pogo = undefined;
    }),
    ...{ stepErrands: vi.fn(), watch: vi.fn() },
  };
  const placeWalker = vi.fn((spot: { x: number; z: number }, heading: number, y?: number) => {
    play.walker = { ...spawnWalker(spot.x, spot.z, heading, game.walkerWorld), y: y ?? GROUND };
  });
  // The game shows the airplane by its mode.
  const setMode = vi.fn((mode: Play["mode"]) => {
    play.mode = mode;
    scene.show(currentMode(mode));
  });
  const scene: PlaneScene = createPlaneScene(
    { ...game, world: { heightAt, area }, solids, placeWalker, setMode, watch: parts.watch },
    {
      model,
      chute: canopy,
      canStand,
      canReach: () => canStand,
      home: HOME,
      refuses: () => false,
      ...parts,
      ...options,
    },
  );
  const spies = { clampFlyTarget, placeWalker, setMode, warmUp };
  return { ...game, ...parts, ...spies, scene, solids, model, canopy, fallen };
}

const moment = (more: Partial<PlayerMoment> = {}) =>
  ({ seconds: 2 * STEP, steps: 2, rest: STEP / 2, ...more }) as PlayerMoment;

/** Glides until the figure is out of the air; gives the steps. */
function comeDown({ scene, play }: ReturnType<typeof setup>, input = NO_KEYS) {
  let steps = 0;
  while (play.chute && steps < 6000) {
    scene.glide(1, input);
    steps++;
  }
  return steps;
}

describe("the take-off (REQ-057)", () => {
  it("is where the player stands, ahead of the view", () => {
    const { scene, play, setMode, model } = setup({
      start: { orbit: { yaw: 0.5, pitch: 0, distance: 6 } },
    });
    scene.toggle();
    expect(play.flight?.plane).toMatchObject({ x: 20, z: 0, heading: 0.5 });
    expect(play.flight?.pose).toMatchObject({ x: 20, z: 0, heading: 0.5 });
    expect(setMode).toHaveBeenCalledExactlyOnceWith(FLYING);
    expect(model.group.visible).toBe(true);
  });

  it("is where the pogo stick is, which the walker does not follow", () => {
    const all = setup();
    all.play.pogo = { ...mountPogo(all.play.walker, all.walkerWorld), x: 30, z: 3 };
    all.scene.toggle();
    expect(all.play.flight?.plane).toMatchObject({ x: 30, z: 3 });
  });

  it("is beside the vehicle for its driver, the way it looks", () => {
    const { scene, play } = setup({ start: { mode: DRIVING } });
    scene.toggle();
    const { x, z } = planeStart(play.car, redHatchback);
    expect(play.flight?.plane).toMatchObject({ x, z, heading: play.car.heading });
  });

  it("waits while the police or a door hold the player, and under the parachute", () => {
    const held = setup({ options: { refuses: () => true } });
    held.scene.toggle();
    expect(held.setMode).not.toHaveBeenCalled();
    const hanging = setup({ height: 30 });
    hanging.scene.toggle();
    hanging.setMode.mockClear();
    hanging.scene.toggle();
    expect(hanging.play.chute).toBeDefined();
    expect(hanging.setMode).not.toHaveBeenCalled();
  });
});

describe("the flight", () => {
  it("ends with V also when it is only a camera that stands still", () => {
    const { scene, setMode, placeWalker } = setup({ start: { mode: FLYING } });
    scene.toggle();
    expect(setMode).toHaveBeenCalledExactlyOnceWith(START_MODE);
    expect(placeWalker).not.toHaveBeenCalled();
  });

  it("does nothing without an airplane, as for a camera that stands still", () => {
    const { scene, model, watch } = setup({ start: { mode: FLYING } });
    scene.fly(moment(), NO_KEYS, 0);
    expect(model.update).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();
  });

  it("goes by the keys in fixed steps, and is drawn between two of them", () => {
    const { scene, play, model, watch, effects } = setup({ height: 30 });
    scene.fly(moment({ steps: 30, rest: STEP / 2 }), { forward: 1, strafe: 0, run: true }, 1);
    const { plane, pose, view } = play.flight as NonNullable<Play["flight"]>;
    expect(plane.y).toBeGreaterThan(GROUND + 30);
    expect(Math.hypot(plane.x - AT.x, plane.z - AT.z)).toBeGreaterThan(1);
    expect(pose.y).toBeCloseTo((plane.y + plane.last.y) / 2, 9);
    // REQ-104: only the picture of the pilot shakes.
    expect(effects.bump.mock.calls).toEqual(Array(30).fill([expect.any(Number), { id: 0 }]));
    expect(model.update).toHaveBeenCalledExactlyOnceWith(pose, plane.power, 2 * STEP);
    expect(watch).toHaveBeenCalledExactlyOnceWith(view);
  });

  it("turns with A and D", () => {
    const { scene, play } = setup({ height: 30 });
    scene.fly(moment({ steps: 30 }), { forward: 0, strafe: 1, run: false }, 0);
    expect(play.flight?.plane.heading).toBeLessThan(AT.heading);
  });

  it.each([
    ["ahead", { ...NO_KEYS, forward: 1 }, 0],
    ["a turn", { ...NO_KEYS, strafe: 1 }, 0],
    ["the climb", NO_KEYS, 1],
  ])("brings the camera back behind the airplane: %s", (_name, keys, rise) => {
    const turned = (input: typeof NO_KEYS, up: number) => {
      const { scene, play } = setup({ height: 30 });
      const { view } = play.flight as NonNullable<Play["flight"]>;
      turnPlaneCamera(view, 1, 0);
      scene.fly(moment({ steps: 0, seconds: 2 }), input, up);
      return view.look.yaw;
    };
    expect(turned(NO_KEYS, 0)).toBeCloseTo(1, 9);
    expect(turned(keys, rise)).toBeLessThan(0.1);
  });

  it("hides the airplane when the camera is inside of it", () => {
    const { scene, play, model } = setup({ height: 30 });
    scene.fly(moment(), NO_KEYS, 0);
    expect(model.group.visible).toBe(true);
    // A wall behind it pushes the camera into it.
    const view = play.flight?.view as { boom: number };
    view.boom = 0;
    scene.fly(moment({ steps: 0, seconds: 0 }), NO_KEYS, 0);
    expect(model.group.visible).toBe(false);
  });

  it("ends 150 m beyond the area", () => {
    const all = setup({ height: 30 });
    const { plane } = all.play.flight as NonNullable<Play["flight"]>;
    Object.assign(plane, { x: 99, heading: Math.PI / 2 });
    all.scene.fly(moment({ steps: 60 * 20 }), { forward: 1, strafe: 0, run: true }, 0);
    expect(FLY_MARGIN).toBe(150);
    expect(plane.x).toBeGreaterThan(200);
    expect(plane.x).toBeLessThanOrEqual(250);
  });

  it("has the houses ready around the player before it starts", () => {
    const { scene, warmUp, play } = setup();
    scene.warmUp({ view: "walk" });
    scene.warmUp({ view: "car" });
    scene.warmUp({ view: "fly" });
    expect(warmUp.mock.calls).toEqual([
      [play.walker.x, play.walker.z],
      [play.car.x, play.car.z],
    ]);
  });
});

describe("the way out near the ground (REQ-071)", () => {
  it("is beside the airplane, and the player looks where it looked", () => {
    const { scene, play, setMode, model, canopy } = setup({ height: GROUND_EXIT_HEIGHT - 0.1 });
    scene.toggle();
    const away = Math.hypot(play.walker.x - AT.x, play.walker.z - AT.z);
    expect(away).toBeGreaterThanOrEqual(BESIDE);
    expect(away).toBeLessThan(BESIDE + 1);
    expect([play.walker.heading, play.orbit.yaw]).toEqual([1, 1]);
    expect(setMode).toHaveBeenCalledExactlyOnceWith(START_MODE);
    expect([play.flight, play.chute]).toEqual([undefined, undefined]);
    expect([model.group.visible, canopy.group.visible]).toEqual([false, false]);
  });

  it("is at the start of the game when nothing is free, and never on somebody", () => {
    const { scene, play } = setup({ height: 1, canStand: () => false });
    scene.toggle();
    expect(play.walker).toMatchObject(HOME);
    // The own vehicle stands at 0, 0.
    const near = setup({ height: 1 });
    Object.assign((near.play.flight as NonNullable<Play["flight"]>).plane, { x: 1.5, z: 0 });
    near.scene.toggle();
    const { x, z } = near.play.walker;
    expect(Math.abs(x) > redHatchback.width / 2 || Math.abs(z) > redHatchback.length / 2).toBe(
      true,
    );
  });

  it("CR-09: is on this side of a fence beside the airplane", () => {
    // Behind the line at x = 6 the player can stand, but not get there from the airplane.
    const canReach = vi.fn(() => (x: number) => x < 6);
    const { scene, play } = setup({ height: 1, options: { canReach } });
    Object.assign((play.flight as NonNullable<Play["flight"]>).plane, { x: 5.5, z: 40 });
    scene.toggle();
    expect(canReach).toHaveBeenCalledWith({ x: 5.5, z: 40 });
    expect(play.walker.x).toBeLessThan(6);
  });

  it("is inside the area", () => {
    const { scene, play, clampFlyTarget } = setup({ height: 1 });
    Object.assign((play.flight as NonNullable<Play["flight"]>).plane, { x: 180, z: 7 });
    scene.toggle();
    expect(clampFlyTarget).toHaveBeenLastCalledWith(180, 7, 0);
    expect(Math.abs(play.walker.x - 100)).toBeLessThan(3);
  });

  it("puts the player back on the pogo stick that went up with them (REQ-047)", () => {
    const { scene, play, mountPogo: mount, leavePogo } = setup();
    mount();
    mount.mockClear();
    scene.toggle();
    (play.flight as NonNullable<Play["flight"]>).plane.y = GROUND + 1;
    scene.toggle();
    expect(leavePogo).toHaveBeenCalledOnce();
    expect(mount).toHaveBeenCalledOnce();
    expect(play.pogo).toMatchObject({ x: play.walker.x, z: play.walker.z });
    // Only once: the next flight goes without it.
    play.pogo = undefined;
    scene.toggle();
    (play.flight as NonNullable<Play["flight"]>).plane.y = GROUND + 1;
    scene.toggle();
    expect(mount).toHaveBeenCalledOnce();
  });
});

/** The steps until the figure walks again, and until the canopy is gone. */
const LANDED = Math.ceil(LANDING.walks / STEP);
const GONE = Math.ceil(LANDING.gone / STEP);

describe("the landing (REQ-071, CR-15)", () => {
  /** The figure has just touched the ground under its parachute. */
  function touched(more: Setup = {}, pogo = false) {
    const all = setup({ height: 10, ...more });
    all.play.pogo = pogo ? mountPogo(all.play.walker, all.walkerWorld) : undefined;
    all.scene.toggle();
    comeDown(all);
    all.stepErrands.mockClear();
    return all;
  }

  it("keeps the figure in place until it stands, while the errands go on", () => {
    const { scene, play, stepErrands } = touched();
    const { walker } = play;
    expect(scene.landing).toBe(true);
    expect(scene.glide(LANDED - 1, { ...NO_KEYS, forward: 1 })).toBe(true);
    expect(stepErrands).toHaveBeenCalledTimes(LANDED - 1);
    expect(play.walker).toBe(walker);
    // Then the walk goes on.
    expect(scene.glide(1, NO_KEYS)).toBe(false);
    expect(scene.landing).toBe(false);
    expect(stepErrands).toHaveBeenCalledTimes(LANDED - 1);
  });

  it("lets the canopy fall where the figure stands, until it is gone", () => {
    const { scene, canopy, fallen, play } = touched();
    expect(canopy.group.visible).toBe(true);
    scene.glide(6, NO_KEYS);
    expect(fallen).toHaveBeenCalledExactlyOnceWith(6 * STEP, { side: 1, size: 1, rise: 0 });
    const { x, z } = play.walker;
    expect([canopy.group.position.x, canopy.group.position.z]).toEqual([x, z]);
    scene.glide(GONE - 7, NO_KEYS);
    expect(canopy.group.visible).toBe(true);
    scene.glide(1, NO_KEYS);
    expect(canopy.group.visible).toBe(false);
    scene.glide(1, NO_KEYS);
    expect(fallen).toHaveBeenCalledTimes(3);
  });

  it("lets it fall to the free side, onto the ground there", () => {
    // The figure looks south, so its left is +x.
    const land = (canStand: PlaneOptions["canStand"]) => {
      const all = setup({ height: 10, options: { canStand } });
      all.scene.toggle();
      Object.assign(all.play, {
        orbit: { ...all.play.orbit, yaw: 0 },
        chute: { ...all.play.chute, x: 5, z: 6, heading: 0 },
      });
      comeDown(all, { ...NO_KEYS, forward: -1 });
      all.scene.glide(1, NO_KEYS);
      return all.fallen.mock.calls[0];
    };
    expect(land(() => true)).toEqual([STEP, { side: 1, size: 1, rise: 0 }]);
    expect(land((x) => x < 6)).toEqual([STEP, { side: -1, size: 1, rise: 0 }]);
    // The whole cloth needs room, 1.6 m around its middle, and not only the middle.
    expect(land((x) => x < 8)).toEqual([STEP, { side: -1, size: 1, rise: 0 }]);
    // Between two walls it falls small, and nearer to the figure.
    expect(land((x) => x > 2 && x < 8)).toEqual([STEP, { side: 1, size: 0.7, rise: 0 }]);
    expect(land((x) => x > 2.8 && x < 6.2)).toEqual([STEP, { side: -1, size: 0.45, rise: 0 }]);
    expect(land((x) => x > 4.5 && x < 5.5)).toEqual([STEP, { side: 1, size: 0.45, rise: 0 }]);
    // With too little room on both sides, at least its middle lies in no wall.
    expect(land((x) => x > 3.9 && x < 5.5)).toEqual([STEP, { side: -1, size: 0.45, rise: 0 }]);
  });

  it("bends the knees of the figure, once", async () => {
    const { scene } = touched();
    await scene.loadPoses();
    const base = createFigurePose();
    const hips = () => scene.pose(base)?.pelvis.y ?? base.pelvis.y;
    scene.glide(Math.round(LANDING.bent / STEP), NO_KEYS);
    expect(base.pelvis.y - hips()).toBeGreaterThan(0.2);
    scene.glide(LANDED, NO_KEYS);
    expect(scene.pose(base)).toBeUndefined();
  });

  it("shows the figure at the lines in the air, as soon as its poses are there", async () => {
    const { scene, play } = setup({ height: 30 });
    const base = createFigurePose();
    expect(scene.pose(base)).toBeUndefined();
    scene.toggle();
    expect(scene.pose(base)).toBeUndefined();
    await scene.loadPoses();
    play.chute = { ...(play.chute as NonNullable<Play["chute"]>), lean: 0.2 };
    expect(scene.pose(base)).toEqual(hangingPose(base, 0.2, 30, createFigurePose()));
  });

  it("ends at once when the player does something else, and the canopy goes on falling", () => {
    const { scene, play, mountPogo: mount, canopy } = touched({}, true);
    scene.glide(3, NO_KEYS);
    expect(play.pogo).toBeUndefined();
    scene.stand();
    expect(scene.landing).toBe(false);
    expect(mount).toHaveBeenCalledOnce();
    expect(scene.glide(3, NO_KEYS)).toBe(false);
    expect(canopy.group.visible).toBe(true);
    scene.stand();
    scene.glide(GONE, NO_KEYS);
    expect(mount).toHaveBeenCalledOnce();
  });

  it("ends with V: the next flight begins there, without the canopy", () => {
    const { scene, play, canopy, mountPogo: mount, fallen } = touched({}, true);
    scene.glide(3, NO_KEYS);
    scene.toggle();
    expect(mount).toHaveBeenCalledOnce();
    expect(play.flight?.plane).toMatchObject({ x: play.walker.x, z: play.walker.z });
    expect(canopy.group.visible).toBe(false);
    fallen.mockClear();
    scene.glide(1, NO_KEYS);
    expect(fallen).not.toHaveBeenCalled();
  });
});

describe("REQ-073 the search for a free place under the parachute", () => {
  /** Nobody can stand nearer than 25 m. */
  const closed = {
    height: 12,
    houses: [{ x0: -40, x1: 40, z0: -10, z1: 10, top: GROUND + 6 }],
    canStand: (_x: number, z: number) => Math.abs(z) > 25,
  };

  // Each look at the clock is 0.01 ms later than the last, so 2 ms are 200 tests on any machine.
  beforeEach(() => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 0.01));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("takes at most 2 ms of a picture, and then one test in each other step", () => {
    const all = setup(closed);
    const touch = vi.spyOn(all.solids, "touch");
    all.scene.toggle();
    touch.mockClear();
    all.scene.glide(30, NO_KEYS);
    expect(touch.mock.calls.length).toBeLessThanOrEqual(200 + 30);
    expect(touch.mock.calls.length).toBeGreaterThan(200 + 30 - 5);
    expect(all.play.chute).toMatchObject({ x: AT.x, y: GROUND + 12, z: AT.z, target: undefined });
    let pictures = 1;
    while (!all.play.chute?.target && pictures < 50) {
      all.scene.glide(1, NO_KEYS);
      pictures++;
    }
    expect(pictures).toBeGreaterThan(2);
    expect(Math.abs(all.play.chute?.target?.z ?? 0)).toBeGreaterThan(25);
  });

  it("asks where people are now, not where they were when it began", () => {
    let shut = true;
    const crowd = { x: 0, z: 0, heading: 0, halfLength: 200, halfWidth: 200, speed: 0 };
    const all = setup({ ...closed, bodies: { traffic: () => (shut ? [crowd] : []) } });
    all.scene.toggle();
    all.scene.glide(1, NO_KEYS);
    shut = false;
    for (let i = 0; i < 50 && !all.play.chute?.target; i++) all.scene.glide(1, NO_KEYS);
    expect(all.play.chute?.target).toBeDefined();
  });

  it("begins anew with the next jump", () => {
    const { scene, play } = setup(closed);
    scene.toggle();
    scene.glide(1, NO_KEYS);
    // Somewhere else, as after a teleport.
    play.chute = undefined;
    scene.toggle();
    Object.assign(play.flight?.plane ?? {}, { x: -20, y: GROUND + 12, z: AT.z });
    scene.toggle();
    const target = () => play.chute?.target;
    for (let i = 0; i < 50 && !target(); i++) scene.glide(1, NO_KEYS);
    // It leads to the nearest side, straight ahead of the figure there and not of the first one.
    const { x, heading } = play.chute as unknown as NonNullable<Play["chute"]>;
    expect(x).toBeLessThan(-10);
    expect(Math.abs((target()?.x ?? NaN) + 20)).toBeLessThan(25 * Math.abs(Math.tan(heading)) + 20);
    expect(target()?.x).toBeLessThan(0);
  });
});

describe("the parachute (REQ-071)", () => {
  it("opens where the airplane was, with the figure and the view the same way", () => {
    const { scene, play, canopy, setMode } = setup({ height: 30 });
    scene.toggle();
    expect(play.chute).toMatchObject({ ...AT, y: GROUND + 30 });
    expect(play.walker).toMatchObject({ ...AT, y: GROUND + 30 });
    expect(play.orbit.yaw).toBe(1);
    expect(canopy.group.visible).toBe(true);
    expect(canopy.group.position.toArray()).toEqual([AT.x, GROUND + 30, AT.z]);
    expect(canopy.group.rotation.y).toBe(1);
    expect(setMode).toHaveBeenCalledExactlyOnceWith(START_MODE);
  });

  it("leaves everything to the walk when nobody hangs under it", () => {
    const { scene, stepErrands } = setup();
    expect(scene.glide(3, NO_KEYS)).toBe(false);
    expect(stepErrands).not.toHaveBeenCalled();
  });

  it("takes the figure, the canopy and the errands along in each step", () => {
    const { scene, play, canopy, stepErrands } = setup({ height: 30 });
    scene.toggle();
    expect(scene.glide(3, NO_KEYS)).toBe(true);
    expect(stepErrands).toHaveBeenCalledTimes(3);
    const { x, y, z } = play.chute as NonNullable<Play["chute"]>;
    expect(y).toBeLessThan(GROUND + 30);
    expect(play.walker).toMatchObject({ x, y, z });
    expect(canopy.group.position.toArray()).toEqual([x, y, z]);
  });

  it("comes down on the ground, with the view where the player turned it", () => {
    const all = setup({ height: 10 });
    const { scene, play } = all;
    scene.toggle();
    play.orbit = { ...play.orbit, yaw: 2 };
    comeDown(all);
    scene.glide(LANDED, NO_KEYS);
    expect([play.chute, play.orbit.yaw]).toEqual([undefined, 2]);
    expect(play.walker.y).toBe(GROUND);
  });

  it("glides ahead of the view, and leans into a turn with its canopy (CR-15)", () => {
    const all = setup({ height: 30 });
    const { scene, play, canopy } = all;
    scene.toggle();
    play.orbit = { ...play.orbit, yaw: AT.heading };
    scene.glide(60, NO_KEYS);
    const { x, z } = play.chute as NonNullable<Play["chute"]>;
    expect((x - AT.x) / Math.sin(1)).toBeCloseTo(2.5, 6);
    expect((z - AT.z) / Math.cos(1)).toBeCloseTo(2.5, 6);
    scene.glide(30, { ...NO_KEYS, strafe: 1 });
    const { lean } = play.chute as NonNullable<Play["chute"]>;
    expect(lean).toBeGreaterThan(0.1);
    expect(canopy.group.rotation.z).toBeCloseTo(lean, 9);
  });

  it("does not go on after the landing in the middle of a picture", () => {
    const { scene, play, stepErrands } = setup({ height: 3.2 });
    scene.toggle();
    expect(scene.glide(1000, NO_KEYS)).toBe(true);
    expect(play.chute).toBeUndefined();
    expect(stepErrands.mock.calls.length).toBeLessThan(60);
  });

  it("gives the pogo stick back on the ground, not in the air", () => {
    const all = setup();
    const { scene, play, mountPogo: mount } = all;
    mount();
    mount.mockClear();
    scene.toggle();
    (play.flight as NonNullable<Play["flight"]>).plane.y = GROUND + 10;
    scene.toggle();
    expect(play.pogo).toBeUndefined();
    comeDown(all);
    expect(mount).not.toHaveBeenCalled();
    scene.glide(LANDED, NO_KEYS);
    expect(mount).toHaveBeenCalledOnce();
  });

  it("goes where the player steers, seen from their view", () => {
    const ways = [-1, 1].map((strafe) => {
      const all = setup({ height: 20 });
      all.scene.toggle();
      all.play.orbit = { ...all.play.orbit, yaw: 0 };
      comeDown(all, { ...NO_KEYS, strafe });
      return all.play.walker.x;
    });
    // South is ahead, so the left is +x.
    expect(ways[0]).toBeGreaterThan(AT.x + 3);
    expect(ways[1]).toBeLessThan(AT.x - 3);
  });

  it("comes down beside a house, not on its roof", () => {
    const roof = { x0: 0, x1: 12, z0: 0, z1: 12, top: GROUND + 6 };
    const inside = (x: number, z: number) => x > -0.4 && x < 12.4 && z > -0.4 && z < 12.4;
    const all = setup({ height: 12, houses: [roof], canStand: (x, z) => !inside(x, z) });
    all.scene.toggle();
    comeDown(all);
    const { x, y, z } = all.play.walker;
    expect(inside(x, z)).toBe(false);
    expect(y).toBe(GROUND);
  });
});
