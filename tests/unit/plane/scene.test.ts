// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057, REQ-071: the airplane in the game: who may take off and from where, where the player gets
// out, and what hangs under the parachute.
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { currentMode, planeStart, START_MODE } from "../../../src/game/mode";
import type { Moment } from "../../../src/game/frame";
import type { Play } from "../../../src/game/play";
import { spawnWalker, STEP } from "../../../src/game/walker";
import { redHatchback } from "../../../src/car/spec";
import { newPlaneCamera, turnPlaneCamera } from "../../../src/plane/camera";
import { BESIDE, GROUND_EXIT_HEIGHT } from "../../../src/plane/chute";
import { newPlane } from "../../../src/plane/flight";
import {
  createPlaneScene,
  FLY_MARGIN,
  type PlaneOptions,
  type PlaneScene,
} from "../../../src/plane/scene";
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
}

function setup({ start, canStand = () => true, houses = [], height, options }: Setup = {}) {
  const plane =
    height === undefined ? undefined : newPlane(AT.x, GROUND + height, AT.z, AT.heading);
  const flight = plane && { plane, pose: { ...plane.last }, view: newPlaneCamera(AT.heading) };
  const game = flatGame({}, { ...(flight && { flight, mode: FLYING }), ...start });
  const { play } = game;
  const clampFlyTarget = vi.fn((x: number, z: number, margin: number) => ({
    x: Math.min(100 + margin, x),
    z,
  }));
  const area = { contains: (x: number) => x < 100, clampFlyTarget };
  const warmUp = vi.fn();
  const solids = { ...solidsOf({ houses: houses.map(house), groundAt: heightAt }), warmUp };
  const model = { group: new Group(), update: vi.fn() };
  const canopy = { group: new Group() };
  canopy.group.visible = false;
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
      home: HOME,
      refuses: () => false,
      ...parts,
      ...options,
    },
  );
  const spies = { clampFlyTarget, placeWalker, setMode, warmUp };
  return { ...game, ...parts, ...spies, scene, solids, model, canopy };
}

const moment = (more: Partial<Moment> = {}) =>
  ({ seconds: 2 * STEP, steps: 2, rest: STEP / 2, ...more }) as Moment;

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
    expect(effects.bump).toHaveBeenCalledTimes(30);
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
    const { scene, play, canopy } = all;
    scene.toggle();
    play.orbit = { ...play.orbit, yaw: 2 };
    comeDown(all);
    expect([play.chute, canopy.group.visible, play.orbit.yaw]).toEqual([undefined, false, 2]);
    expect(play.walker.y).toBe(GROUND);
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
