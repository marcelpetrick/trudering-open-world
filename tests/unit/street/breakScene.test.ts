// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: the picture and the sound of a break.
import { Matrix4, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { redHatchback } from "../../../src/car/spec";
import { createBreakables } from "../../../src/street/breakables";
import { createBreakScene } from "../../../src/street/breakScene";
import { emptyStreetLife } from "../../../src/street/furniture";

function setup() {
  const trees = [{ x: 0, z: 0, height: 12 }];
  const breakables = createBreakables({
    grid: createCarCollisionGrid(
      [
        [
          [60, 0],
          [70, 0],
          [70, 9],
          [60, 9],
        ],
      ],
      [{ x: 0, z: 0, radius: 0.25 }],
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
    },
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
  };
  const pieces = { burst: vi.fn(), step: vi.fn() };
  const vehicle = () => redHatchback;
  const scene = createBreakScene({ breakables, pieces, heightAt: () => 2, vehicle, ...calls });
  /** Drives square at (x, 0) and returns what the car keeps, or undefined. */
  const hit = (x: number, kmh: number) => {
    const from = { x, z: -4, heading: 0, speed: kmh / 3.6, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(breakables.grid, from, { ...from, z: 4 });
    if (!contact) throw new Error("Nothing there");
    return scene.breaks(obstacle, contact, { ...car, speed: from.speed }, 1);
  };
  const settle = () => {
    for (let i = 0; i < 300; i++) scene.step(1 / 60);
  };
  return { ...calls, pieces, hit, settle };
}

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
  // The top lies ahead of the car, held up a little by the branches.
  expect(top.z).toBeGreaterThan(11.5);
  expect(top.y).toBeGreaterThan(2.5);
  expect(top.y).toBeLessThan(4);
  expect(refreshShadows.mock.calls.length).toBeGreaterThan(0);
  expect(refreshShadows.mock.calls.length).toBeLessThan(6);
  expect(sound.mock.calls[0]?.[0]).toBe("wood");
  expect(sound.mock.calls[1]?.[0]).toBe("leaves");
  expect(dust.mock.calls.length).toBe(sound.mock.calls.length);
  expect(setThingPose).not.toHaveBeenCalled();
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

it("does nothing where the obstacle holds", () => {
  const { hit, pieces, sound } = setup();
  expect(hit(65, 200)).toBeUndefined();
  expect(hit(0, 59)).toBeUndefined();
  expect(pieces.burst).not.toHaveBeenCalled();
  expect(sound).not.toHaveBeenCalled();
});
