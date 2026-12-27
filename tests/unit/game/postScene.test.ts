// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-041: a post that is hit in the game: how it stands, what flies, and what it is for the others.
import { Matrix4, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { createPostScene } from "../../../src/game/postScene";
import { createPostField, type Post } from "../../../src/street/posts";
import { GROUND, heightAt } from "./flatGame";

const POSTS: readonly Post[] = [
  { kind: "streetName", ref: 4, x: 0, z: 0, radius: 0.05, height: 2.8 },
  { kind: "sign", ref: 7, x: 0.1, z: 0, radius: 0.05, height: 2.4 },
  { kind: "signal", ref: 2, x: 20, z: 0, radius: 0.1, height: 3 },
];
/** A car that comes from the south and hits the rim of a post. */
const from = ({ x, z, radius }: Post, impactSpeed: number) => ({
  ...{ point: [x, z - radius] as const, normal: [0, -1] as const, impactSpeed },
});
const NORTH = [0, 1] as const;

function street({ life = true } = {}) {
  const field = createPostField(POSTS);
  const names = { setPostPose: vi.fn((_ref: number, pose: Matrix4) => pose.elements.slice()) };
  const streetLife = { setPostPose: vi.fn() };
  const junctions = { darken: vi.fn() };
  const breakables = { dropPost: vi.fn() };
  const [scrape, effects] = [{ burst: vi.fn() }, { dust: vi.fn() }];
  const scene = createPostScene({
    ...{ posts: field, heightAt, streets: names, breakables, scrape, effects },
    ...{ streetLife: life ? streetLife : undefined, junctions: life ? junctions : undefined },
  });
  return { field, names, streetLife, junctions, breakables, scrape, effects, scene };
}
const [NAME, SIGN, SIGNAL] = POSTS as [Post, Post, Post];

describe("REQ-041 a hit post", () => {
  it("bends with all that is on its pole, and stays in the way", () => {
    const { scene, field, names, streetLife, breakables, scrape } = street();
    expect(scene.knock([0, -0.05], [0, -1], 5, NORTH)).toBe("bent");
    expect([0, 1, 2].map(field.stage)).toEqual(["bent", "bent", "upright"]);
    expect(names.setPostPose).toHaveBeenCalledExactlyOnceWith(4, expect.any(Matrix4));
    expect(streetLife.setPostPose).toHaveBeenCalledExactlyOnceWith(
      ...["sign", 7, expect.any(Matrix4), true],
    );
    expect(breakables.dropPost).not.toHaveBeenCalled();
    // 12 sparks and 3 for each m/s, along the way of the car.
    expect(scrape.burst.mock.calls).toEqual([[{ x: 0, y: GROUND + 0.45, z: -0.05 }, 27, [0, 5]]]);
  });

  it("breaks at a high speed and leaves the grid of the cars", () => {
    const { scene, breakables } = street();
    expect(scene.knock([0, -0.05], [0, -1], 20, NORTH)).toBe("broken");
    expect(breakables.dropPost.mock.calls).toEqual([
      [0, 0],
      [0.1, 0],
    ]);
  });

  it("switches its junction off when it is a signal", () => {
    const { scene, junctions } = street();
    scene.knock([0, -0.05], [0, -1], 5, NORTH);
    expect(junctions.darken).not.toHaveBeenCalled();
    scene.knock([20, -0.1], [0, -1], 5, NORTH);
    expect(junctions.darken).toHaveBeenCalledExactlyOnceWith(2);
  });

  it("does not move at a touch, and nothing happens where no post stands", () => {
    const { scene, names, scrape } = street();
    expect(scene.knock([0, -0.05], [0, -1], 1, NORTH)).toBe("none");
    expect(scene.knock([8, 8], [0, -1], 20, NORTH)).toBe("none");
    expect(names.setPostPose).not.toHaveBeenCalled();
    expect(scrape.burst).not.toHaveBeenCalled();
  });

  it("falls also in a street without its other furniture", () => {
    const { scene, field } = street({ life: false });
    expect(scene.knock([20, -0.1], [0, -1], 20, NORTH)).toBe("broken");
    expect(field.stage(2)).toBe("broken");
  });
});

describe("REQ-051 what the police count of it", () => {
  it("is one object for the whole pole, and nothing for a touch or an empty place", () => {
    const { scene } = street();
    expect(scene.knockByCar(from(SIGN, 1), NORTH)).toBeUndefined();
    expect(scene.knockByCar(from(SIGN, 5), NORTH)).toEqual({ kind: "sign", id: 0 });
    expect(scene.knockByCar(from(SIGNAL, 20), NORTH)).toEqual({ kind: "signal", id: 2 });
    expect(scene.knockByCar({ ...from(SIGN, 20), point: [8, 8] }, NORTH)).toBeUndefined();
  });

  it("finds the post that stands right at a place", () => {
    const { scene } = street();
    expect(scene.at(20.005, 0)).toBe(SIGNAL);
    expect(scene.at(20.02, 0)).toBeUndefined();
  });
});

describe("REQ-041 a falling post", () => {
  it("lies at the end, with sparks and dust where its top touches the ground", () => {
    const { scene, field, names, scrape, effects } = street();
    scene.knock([0, -0.05], [0, -1], 20, NORTH);
    scrape.burst.mockClear();
    let steps = 0;
    while (scrape.burst.mock.calls.length === 0 && steps++ < 600) scene.step();
    const [at, sparks, push] = scrape.burst.mock.calls[0] as [
      ...[{ x: number; y: number; z: number }, number, [number, number]],
    ];
    expect(at.y).toBeCloseTo(GROUND + 0.05, 9);
    // It fell to the north, by its height.
    expect(at.z).toBeGreaterThan(NAME.height);
    expect(sparks).toBeGreaterThan(0);
    expect(sparks).toBeLessThanOrEqual(90);
    expect(push[0]).toBeCloseTo(0, 9);
    expect(push[1]).toBeGreaterThan(0);
    const [[top, dust], [middle, half]] = effects.dust.mock.calls as [
      ...[[{ z: number }, number], [{ z: number }, number]],
    ];
    expect(top.z).toBe(at.z);
    expect(middle.z).toBeCloseTo(at.z / 2, 9);
    expect(half).toBe(Math.round(dust / 2));
    for (let i = 0; i < 600; i++) scene.step();
    expect(field.state(0).resting).toBe(true);
    // Its top is as high as its foot in the last picture.
    const last = new Matrix4().fromArray(names.setPostPose.mock.results.at(-1)?.value as number[]);
    expect(new Vector3(0, 1, 0).transformDirection(last).y).toBeCloseTo(0, 6);
    const shown = names.setPostPose.mock.calls.length;
    scene.step();
    expect(names.setPostPose).toHaveBeenCalledTimes(shown);
  });
});
