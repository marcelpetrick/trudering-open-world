// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: the picture and the sound of a break.
import { Matrix4, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { collideCar, createCarCollisionGrid, type CollisionRing } from "../../../src/car/collision";
import { redHatchback, tank } from "../../../src/car/spec";
import { createBreakables } from "../../../src/street/breakables";
import { createBreakScene } from "../../../src/street/breakScene";
import { emptyStreetLife, type OrientedSite } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";
import type { Knock } from "../../../src/street/shoved";
import type { Wreck } from "../../../src/npc/pileup";

function setup() {
  const trees = [{ x: 0, z: 0, height: 12 }];
  const parkedCars: OrientedSite[] = [[80, 0, Math.PI / 2]];
  const houses = [60, 78].map((x): CollisionRing => [
    [x, x === 60 ? 0 : 6],
    [x + 10, x === 60 ? 0 : 6],
    [x + 10, 9],
    [x, 9],
  ]);
  const breakables = createBreakables({
    grid: withParkedCars(
      createCarCollisionGrid(houses, [{ x: 0, z: 0, radius: 0.25 }]),
      parkedCars,
    ),
    street: {
      ...emptyStreetLife(),
      hedges: [
        {
          p: [
            [20, 0],
            [30, 0],
          ],
          h: 1.2,
        },
      ],
      bins: [[40, 0]],
      parkedCars,
    },
    onStreet: () => true,
    trees,
    groundAt: () => 2,
  });
  const calls = {
    setBarrier: vi.fn(),
    setThingPose: vi.fn<(name: string, pose: Matrix4) => void>(),
    setTreePose: vi.fn<(tree: number, pose: Matrix4) => void>(),
    removeTrunk: vi.fn(),
    dust: vi.fn(),
    sound: vi.fn(),
    refreshShadows: vi.fn(),
    showShoved: vi.fn<(cars: readonly Wreck[]) => void>(),
    dentShoved: vi.fn<(knock: Knock) => void>(),
    canSee: vi.fn(() => true),
  };
  const pieces = { burst: vi.fn(), step: vi.fn() };
  const scene = createBreakScene({ breakables, pieces, heightAt: () => 2, ...calls });
  /** Drives square at (x, 0) and returns what the car keeps, or undefined. */
  const hit = (x: number, kmh: number, spec = redHatchback) => {
    const from = { x, z: -4, heading: 0, speed: kmh / 3.6, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(breakables.grid, from, { ...from, z: 4 });
    if (!contact) throw new Error("Nothing there");
    return scene.breaks(obstacle, contact, { ...car, speed: from.speed }, 1, spec);
  };
  const settle = () => {
    for (let i = 0; i < 300; i++) scene.step(1 / 60);
  };
  return { ...calls, pieces, hit, settle, scene };
}

const poseOf = (calls: ReturnType<typeof setup>["setTreePose"]) =>
  calls.mock.calls.at(-1)?.[1] as Matrix4;

it("tears a hedge: leaves fly along the opening, it rustles, and the drawn hedge opens", () => {
  const { hit, pieces, sound, setBarrier, dust, removeTrunk } = setup();
  expect(hit(25, 50)?.keep).toBeCloseTo(0.93, 12);
  const [kind, source] = pieces.burst.mock.calls[0] as [string, { from: number[]; to: number[] }];
  expect(kind).toBe("hedge");
  expect([source.from[0], source.to[0]].map((x) => +(x ?? 0).toFixed(6))).toEqual([23.7, 26.3]);
  expect(sound.mock.calls).toEqual([["leaves", expect.closeTo(0.25 + 0.75 * 0.5, 9)]]);
  expect(setBarrier).toHaveBeenCalledWith(0, [
    [0, expect.closeTo(3.7, 9)],
    [expect.closeTo(6.3, 9), 10],
  ]);
  expect(dust).toHaveBeenCalledTimes(1);
  expect(removeTrunk).not.toHaveBeenCalled();
});

it("fells a tree: the walker may pass, it falls and lies, and the shadows follow", () => {
  const { hit, settle, sound, setTreePose, removeTrunk, refreshShadows, dust, setThingPose } =
    setup();
  hit(0, 80);
  expect(removeTrunk).toHaveBeenCalledWith(0, 0);
  expect(refreshShadows).not.toHaveBeenCalled();
  settle();
  const pose = setTreePose.mock.calls.at(-1)?.[1] as Matrix4;
  const top = new Vector3(0, 14, 0).applyMatrix4(pose);
  // The top lies ahead and to the left of the car, held up a little by the branches.
  expect(top.z).toBeGreaterThan(7.5);
  expect(top.x).toBeGreaterThan(9);
  expect(top.y).toBeGreaterThan(2.5);
  expect(top.y).toBeLessThan(4);
  expect(refreshShadows.mock.calls.length).toBeGreaterThan(0);
  expect(refreshShadows.mock.calls.length).toBeLessThan(6);
  expect(sound.mock.calls[0]?.[0]).toBe("wood");
  expect(sound.mock.calls[1]?.[0]).toBe("leaves");
  expect(dust.mock.calls.length).toBe(sound.mock.calls.length);
  expect(setThingPose).not.toHaveBeenCalled();
});

it("pushes a lying tree out of the way of the car, and draws the shadows once after it", () => {
  const { hit, settle, scene, setTreePose, refreshShadows } = setup();
  hit(0, 80);
  settle();
  const [poses, shadows] = [setTreePose.mock.calls.length, refreshShadows.mock.calls.length];
  const hull = { x: 4, z: 4, heading: 0, length: 4, width: 1.8 };
  scene.step(1 / 60, hull);
  expect(setTreePose).toHaveBeenCalledTimes(poses + 1);
  expect(refreshShadows).toHaveBeenCalledTimes(shadows);
  scene.step(1 / 60, hull);
  scene.step(1 / 60, hull);
  expect(setTreePose).toHaveBeenCalledTimes(poses + 1);
  expect(refreshShadows).toHaveBeenCalledTimes(shadows + 1);
});

it("clears a trunk off the street after 30 s, when nobody looks", () => {
  const { hit, settle, canSee, setTreePose, refreshShadows } = setup();
  hit(0, 80);
  for (let i = 0; i < 7; i++) settle();
  const poses = setTreePose.mock.calls.length;
  expect(new Vector3(0, 14, 0).applyMatrix4(poseOf(setTreePose)).x).toBeGreaterThan(5);
  canSee.mockReturnValue(false);
  const shadows = refreshShadows.mock.calls.length;
  settle();
  expect(setTreePose).toHaveBeenCalledTimes(poses + 1);
  // Nothing of it is drawn any more.
  expect(poseOf(setTreePose).determinant()).toBe(0);
  expect(refreshShadows).toHaveBeenCalledTimes(shadows + 1);
});

it("shoves a parked car: it is drawn on its way, dented by the car and by the wall", () => {
  const { hit, settle, showShoved, dentShoved, sound, pieces, refreshShadows, setTreePose } =
    setup();
  expect(hit(80, 80)?.keep).toBeCloseTo(0.35, 2);
  expect(pieces.burst.mock.calls[0]?.[0]).toBe("parkedCar");
  expect(sound.mock.calls).toEqual([["metal", expect.closeTo(0.25 + 0.75 * 0.8, 9)]]);
  // The new body is drawn before its dent, and the old shadow goes.
  expect(showShoved.mock.calls).toMatchObject([[[{ id: 0 }]]]);
  expect(dentShoved.mock.calls).toMatchObject([[{ index: 0, dent: [0, 0, 1] }]]);
  expect(showShoved.mock.invocationCallOrder[0]).toBeLessThan(
    dentShoved.mock.invocationCallOrder[0] as number,
  );
  expect(refreshShadows).toHaveBeenCalledTimes(1);
  settle();
  expect(showShoved.mock.calls.length).toBeGreaterThan(20);
  expect(showShoved.mock.calls.length).toBeLessThan(290);
  expect(dentShoved.mock.calls[1]).toMatchObject([
    { index: 0, dent: [expect.closeTo(0), 0, expect.closeTo(-1)] },
  ]);
  expect(sound.mock.calls[1]?.[0]).toBe("metal");
  expect(refreshShadows).toHaveBeenCalledTimes(2);
  expect(setTreePose).not.toHaveBeenCalled();
});

it("tows a shoved car off the street after 30 s, when nobody looks", () => {
  const { hit, settle, canSee, showShoved, refreshShadows } = setup();
  hit(80, 80);
  for (let i = 0; i < 7; i++) settle();
  expect(showShoved.mock.calls.at(-1)).toMatchObject([[{ id: 0 }]]);
  canSee.mockReturnValue(false);
  const [shown, shadows] = [showShoved.mock.calls.length, refreshShadows.mock.calls.length];
  settle();
  expect(showShoved).toHaveBeenCalledTimes(shown + 1);
  expect(showShoved.mock.calls.at(-1)).toEqual([[]]);
  expect(refreshShadows).toHaveBeenCalledTimes(shadows + 1);
});

it("knocks a bin over by the name of its instance; a gentle bounce makes no sound", () => {
  const { hit, settle, sound, setThingPose, setTreePose, refreshShadows } = setup();
  hit(40, 12);
  settle();
  expect(setThingPose.mock.calls.at(-1)?.[0]).toBe("bin:0");
  expect(setTreePose).not.toHaveBeenCalled();
  expect(refreshShadows).not.toHaveBeenCalled();
  expect(sound.mock.calls.map(([kind]) => kind as string)).toEqual(["metal", "ground"]);
});

it("judges by the mass and the width of the vehicle that hits (REQ-058)", () => {
  const { hit, setBarrier } = setup();
  expect(hit(0, 10, tank)?.keep).toBeGreaterThan(0.94);
  hit(25, 10, tank);
  expect(setBarrier).toHaveBeenCalledWith(0, [
    [0, expect.closeTo(5 - (tank.width + 0.8) / 2, 9)],
    [expect.closeTo(5 + (tank.width + 0.8) / 2, 9), 10],
  ]);
});

it("does nothing where the obstacle holds", () => {
  const { hit, pieces, sound } = setup();
  expect(hit(65, 200)).toBeUndefined();
  expect(hit(0, 49)).toBeUndefined();
  expect(pieces.burst).not.toHaveBeenCalled();
  expect(sound).not.toHaveBeenCalled();
});

it("REQ-067: a landing on a parked car dents its roof, and its shadow follows", () => {
  const { scene, showShoved, dentShoved, refreshShadows } = setup();
  scene.press(0, [80, 0], 5, redHatchback.mass);
  expect(showShoved.mock.calls[0]?.[0]).toMatchObject([{ id: 0 }]);
  expect(dentShoved.mock.calls).toEqual([
    [expect.objectContaining({ index: 0, x: 80, z: 0, speed: 5, dent: [0, -1, 0] })],
  ]);
  expect(refreshShadows).toHaveBeenCalledTimes(1);
});
