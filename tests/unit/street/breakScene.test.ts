// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: the picture and the sound of a break. REQ-076: those of a tree that is hurt.
import { Matrix4, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { collideCar, createCarCollisionGrid, type CollisionRing } from "../../../src/car/collision";
import { redHatchback, tank } from "../../../src/car/spec";
import { createBreakables } from "../../../src/street/breakables";
import { createBreakScene } from "../../../src/street/breakScene";
import type { HurtTree } from "../../../src/street/breakTrees";
import type { Pieces } from "../../../src/street/pieces";
import { emptyStreetLife, type OrientedSite } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";
import type { Knock } from "../../../src/street/shoved";
import type { Wreck } from "../../../src/cars/pileup";
import type { Renewal } from "../../../src/shadows";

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
      // The gate at x = 140 is open: its one leaf stands across the way.
      fences: [
        {
          p: [
            [139, -5],
            [139, 5],
          ],
          h: 1.2,
          gates: [[5, 2, 1]],
        },
      ],
      bins: [[40, 0]],
      play: [[120, 0, 0, "matBlue"]],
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
    setTreeWounds: vi.fn<(tree: HurtTree) => void>(),
    removeTrunk: vi.fn(),
    dust: vi.fn(),
    sound: vi.fn(),
    refreshShadows: vi.fn<(what?: Renewal) => void>(),
    showShoved: vi.fn<(cars: readonly Wreck[]) => void>(),
    dentShoved: vi.fn<(knock: Knock) => void>(),
    canSee: vi.fn(() => true),
  };
  const pieces = {
    burst: vi.fn<Pieces["burst"]>(),
    tear: vi.fn<Pieces["tear"]>(),
    step: vi.fn(),
  };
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
  expect(hit(25, 50)?.keep).toBeCloseTo(0.97, 12);
  const [kind, source, of] = pieces.burst.mock.calls[0] ?? [];
  // The row of the piece tells the green of the leaves.
  expect([kind, of]).toEqual(["hedge", 0]);
  expect([source?.from[0], source?.to[0]].map((x) => +(x ?? 0).toFixed(6))).toEqual([23.7, 26.3]);
  expect(sound.mock.calls).toEqual([["leaves", expect.closeTo(0.25 + 0.75 * 0.5, 9)]]);
  expect(setBarrier).toHaveBeenCalledWith(0, [
    [0, expect.closeTo(3.7, 9)],
    [expect.closeTo(6.3, 9), 10],
  ]);
  expect(dust).toHaveBeenCalledTimes(1);
  expect(removeTrunk).not.toHaveBeenCalled();
});

it.each([
  ["hedge", 25],
  // A leaf of an open gate is a piece of its fence (barriers.ts).
  ["leaf of a gate", 140],
])("a broken %s asks for a new map of the thin shadows at once, and only once", (_, x) => {
  const { hit, settle, refreshShadows, setBarrier } = setup();
  expect(hit(x, 50)).toBeDefined();
  expect(refreshShadows.mock.calls).toEqual([["thin"]]);
  // The map is drawn from what stands now.
  expect(setBarrier.mock.invocationCallOrder[0]).toBeLessThan(
    refreshShadows.mock.invocationCallOrder[0] as number,
  );
  settle();
  expect(refreshShadows).toHaveBeenCalledTimes(1);
});

it("fells a tree: the walker may pass, it falls and lies, and the shadows follow", () => {
  const {
    hit,
    settle,
    sound,
    setTreePose,
    removeTrunk,
    refreshShadows,
    dust,
    setThingPose,
    pieces,
  } = setup();
  hit(0, 80);
  expect(removeTrunk).toHaveBeenCalledWith(0, 0);
  expect(pieces.burst).toHaveBeenCalledWith("bigTree", expect.anything(), 0);
  settle();
  const pose = setTreePose.mock.calls.at(-1)?.[1] as Matrix4;
  const top = new Vector3(0, 14, 0).applyMatrix4(pose);
  // The top lies ahead and to the left of the car, held up a little by the branches.
  expect(top.z).toBeGreaterThan(7.5);
  expect(top.x).toBeGreaterThan(9);
  expect(top.y).toBeGreaterThan(2.5);
  expect(top.y).toBeLessThan(4);
  const drawn = refreshShadows.mock.calls.filter(([what]) => what === undefined);
  expect(drawn.length).toBeGreaterThan(0);
  expect(drawn.length).toBeLessThan(6);
  expect(sound.mock.calls[0]?.[0]).toBe("wood");
  expect(sound.mock.calls[1]?.[0]).toBe("leaves");
  expect(dust.mock.calls.length).toBe(sound.mock.calls.length);
  expect(setThingPose).not.toHaveBeenCalled();
});

it("REQ-079 the shadow of a felled tree follows its fall, with few new maps", () => {
  const { hit, scene, setTreePose, refreshShadows } = setup();
  hit(0, 80);
  const top = () => new Vector3(0, 14, 0).applyMatrix4(poseOf(setTreePose));
  let [shown, steps] = [new Vector3(), 0];
  /** How far the top of the shadow is from that of the tree (m), at most. */
  let behind = 0;
  for (; steps < 300; steps++) {
    const [asked, poses] = [refreshShadows.mock.calls.length, setTreePose.mock.calls.length];
    scene.step(1 / 60);
    if (setTreePose.mock.calls.length === poses) break;
    // The first step takes the tree out of the place where it stood.
    if (steps === 0) expect(refreshShadows.mock.calls).toEqual([["near"]]);
    if (refreshShadows.mock.calls.length > asked) shown = top();
    behind = Math.max(behind, shown.distanceTo(top()));
  }
  expect(steps).toBeGreaterThan(100);
  expect(behind).toBeLessThan(1.4);
  const near = refreshShadows.mock.calls.filter(([what]) => what === "near");
  expect(near.length).toBeGreaterThan(10);
  expect(near.length).toBeLessThanOrEqual(20);
  // When it lies, all maps are drawn.
  expect(refreshShadows.mock.calls.at(-1)).toEqual([]);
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

it("REQ-104 pushes a lying tree out of the way of the second of two vehicles too", () => {
  const { hit, settle, scene, setTreePose } = setup();
  hit(0, 80);
  settle();
  const poses = setTreePose.mock.calls.length;
  const hull = { x: 4, z: 4, heading: 0, length: 4, width: 1.8 };
  scene.step(1 / 60, { ...hull, x: 90 }, hull);
  expect(setTreePose).toHaveBeenCalledTimes(poses + 1);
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

describe("a mat of the high jump that breaks (REQ-059)", () => {
  /** The blue mat is 9 m long and lies across the way; the car hits its side. */
  function drive(kmh: number, spec = redHatchback) {
    const { hit, scene, setThingPose } = setup();
    const kept = hit(120, kmh, spec)?.keep ?? NaN;
    const corner = new Vector3();
    /** The height of its top, and how far the front of the car is behind its side. */
    const steps: { height: number; depth: number }[] = [];
    let front = 0;
    for (let step = 0; step < 120; step++) {
      scene.step(1 / 60);
      front += ((kept * kmh) / 3.6) * (1 / 60);
      const pose = setThingPose.mock.calls.at(-1)?.[1] as Matrix4;
      corner.set(120, 2.6, -3.5).applyMatrix4(pose);
      steps.push({ height: corner.y - 2, depth: front - (corner.z + 3.5) });
    }
    return { steps, setThingPose };
  }

  it.each([11, 30, 60, 100])("is flat before the car stands in it, at %d km/h", (kmh) => {
    const { steps } = drive(kmh);
    // The nose of a car goes over what is lower than its bumper.
    const inside = steps.filter(({ depth }) => depth > 0.5);
    expect(inside.length).toBeGreaterThan(20);
    expect(Math.max(...inside.map(({ height }) => height))).toBeLessThan(0.2);
    // It lies there as a thin cover; the ground below the two mats is up to 7 cm uneven.
    expect(steps.at(-1)?.height).toBeCloseTo(0.08, 9);
  });

  it("goes down and never up again, and keeps its length and its width", () => {
    const { steps, setThingPose } = drive(30, tank);
    const heights = steps.map(({ height }) => height);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    const pose = setThingPose.mock.calls.at(-1)?.[1] as Matrix4;
    const size = new Vector3().setFromMatrixScale(pose);
    expect([size.x, size.z]).toEqual([expect.closeTo(1, 9), expect.closeTo(1, 9)]);
  });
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
  const { hit, pieces, sound, setTreeWounds } = setup();
  expect(hit(65, 200)).toBeUndefined();
  expect(hit(25, 1.9)).toBeUndefined();
  // A slow touch leaves no mark at a tree (REQ-076).
  expect(hit(0, 9)).toBeUndefined();
  expect(pieces.burst).not.toHaveBeenCalled();
  expect(pieces.tear).not.toHaveBeenCalled();
  expect(setTreeWounds).not.toHaveBeenCalled();
  expect(sound).not.toHaveBeenCalled();
});

describe("REQ-076 a hit that a tree survives", () => {
  it("shows the wound, throws what comes off the tree, and cracks", () => {
    const { hit, pieces, sound, setTreeWounds, removeTrunk, setTreePose, dust } = setup();
    expect(hit(0, 30)).toBeUndefined();
    expect(setTreeWounds).toHaveBeenCalledTimes(1);
    const [hurt] = setTreeWounds.mock.calls[0] ?? [];
    expect(hurt).toMatchObject({ tree: 0, wounds: [{}] });
    expect(hurt?.damage).toBeCloseTo(0.36, 9);
    expect(sound.mock.calls).toEqual([["wood", expect.closeTo(0.25 + 0.75 * 0.3, 9)]]);
    expect(pieces.burst).not.toHaveBeenCalled();
    expect(pieces.tear).toHaveBeenCalledTimes(1);
    const [torn] = pieces.tear.mock.calls[0] ?? [];
    expect(torn).toMatchObject({ point: [0, expect.closeTo(-0.25, 4)], travel: [0, 1] });
    expect(torn?.burst).toBeCloseTo(0.36, 9);
    expect(torn?.height).toBeLessThan(1);
    expect(removeTrunk).not.toHaveBeenCalled();
    expect(setTreePose).not.toHaveBeenCalled();
    expect(dust).not.toHaveBeenCalled();
  });

  it("does not crack in every step while a push gets stronger; the wound grows all the same", () => {
    const { hit, scene, pieces, sound, setTreeWounds } = setup();
    for (let kmh = 20; kmh < 30; kmh += 0.25) {
      hit(0, kmh);
      scene.step(1 / 60);
    }
    expect(setTreeWounds).toHaveBeenCalledTimes(40);
    expect(sound).toHaveBeenCalledTimes(2);
    expect(pieces.tear).toHaveBeenCalledTimes(2);
  });

  it("leans slowly, and draws the shadows once when it rests", () => {
    const { hit, settle, scene, setTreePose, refreshShadows } = setup();
    hit(0, 45);
    expect(setTreePose).not.toHaveBeenCalled();
    scene.step(1 / 60);
    const lean = (matrix: Matrix4) => {
      const top = new Vector3(0, 14, 0).applyMatrix4(matrix);
      expect(top.x).toBeCloseTo(0, 9);
      return (Math.atan2(top.z, top.y - 2) * 180) / Math.PI;
    };
    expect(lean(poseOf(setTreePose))).toBeGreaterThan(0);
    expect(lean(poseOf(setTreePose))).toBeLessThan(0.5);
    expect(refreshShadows).not.toHaveBeenCalled();
    settle();
    expect(lean(poseOf(setTreePose))).toBeCloseTo(1.5 + (2.5 * 0.21) / 0.4, 6);
    // The foot stays where it is.
    expect(new Vector3(0, 2, 0).applyMatrix4(poseOf(setTreePose)).toArray()).toEqual([
      expect.closeTo(0, 9),
      expect.closeTo(2, 9),
      expect.closeTo(0, 9),
    ]);
    expect(refreshShadows).toHaveBeenCalledTimes(1);
  });

  it("falls on from its lean without a jump, and lies as every felled tree", () => {
    const { hit, settle, scene, setTreePose, setTreeWounds } = setup();
    hit(0, 45);
    settle();
    const top = () => new Vector3(0, 14, 0).applyMatrix4(poseOf(setTreePose));
    const leaning = top();
    expect(hit(0, 40)).toBeDefined();
    expect(setTreeWounds.mock.calls.at(-1)).toMatchObject([{ damage: 1 }]);
    scene.step(1 / 60);
    expect(top().distanceTo(leaning)).toBeLessThan(0.35);
    settle();
    const straight = setup();
    straight.hit(0, 40.0001 + 10);
    straight.settle();
    const other = new Vector3(0, 14, 0).applyMatrix4(poseOf(straight.setTreePose));
    expect(top().distanceTo(other)).toBeLessThan(1e-6);
  });

  it("shows the wound of a tree that one hit fells", () => {
    const { hit, setTreeWounds, pieces } = setup();
    hit(0, 80);
    expect(setTreeWounds.mock.calls).toMatchObject([[{ damage: 1 }]]);
    expect(pieces.burst).toHaveBeenCalledTimes(1);
    expect(pieces.tear).not.toHaveBeenCalled();
  });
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
