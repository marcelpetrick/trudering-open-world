// SPDX-License-Identifier: GPL-3.0-or-later
// Owner 2026-12-15: smoke below 60 %, fire below 15 %, and at 0 % an explosion with a flash, a
// fireball, a smoke column, debris and camera shake, in at most 3 extra draw calls.
import { InstancedMesh, Mesh, Points, ShaderMaterial, Vector3 } from "three";
import type { BufferAttribute, Object3D } from "three";
import { describe, expect, test } from "vitest";
import { DEBRIS_COUNT } from "../../../src/fx/explosion";
import { PARTICLE_CAPACITY, createCarEffects } from "../../../src/fx/index";
import { createRandom } from "../../../src/fx/random";
import { tyreSmoke } from "../../../src/fx/tyreSmoke";
import {
  BLAST_REACH,
  CRASH_SHAKE_SECONDS,
  SHAKE_SECONDS,
  cameraShake,
  crashShake,
  emptyOf,
} from "../../../src/fx/shake";

const engine = { x: 10, y: 1, z: -4 };
const [red, blue] = [{ id: 0 }, { id: 1 }];
/** The engine of the vehicle of red, or of another one. */
const smokes = (
  health: number,
  more: { readonly of?: object; readonly wreck?: boolean; readonly x?: number } = {},
) => ({ ...engine, of: red, wreck: false, health, ...more });

function drawables(root: Object3D): Object3D[] {
  const found: Object3D[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh || object instanceof Points) found.push(object);
  });
  return found;
}

function points(effects: ReturnType<typeof createCarEffects>): Points {
  const found = drawables(effects.group).find((object) => object instanceof Points);
  if (!(found instanceof Points)) throw new Error("no particle points");
  return found as Points;
}

function debris(effects: ReturnType<typeof createCarEffects>): InstancedMesh {
  const found = drawables(effects.group).find((object) => object instanceof InstancedMesh);
  if (!(found instanceof InstancedMesh)) throw new Error("no debris mesh");
  return found as InstancedMesh;
}

describe("car effects", () => {
  test("draw in two calls: one points cloud and one instanced debris mesh", () => {
    const effects = createCarEffects(7);
    const parts = drawables(effects.group);
    expect(parts).toHaveLength(2);
    expect(points(effects).material).toBeInstanceOf(ShaderMaterial);
    expect(debris(effects).count).toBe(0);
    expect(points(effects).geometry.drawRange.count).toBe(0);
    expect(points(effects).frustumCulled).toBe(false);
    expect(debris(effects).frustumCulled).toBe(false);
  });

  test("a healthy car neither smokes nor burns", () => {
    const effects = createCarEffects(7);
    effects.update(1, smokes(100));
    effects.update(1, smokes(60));
    expect(effects.particleCount).toBe(0);
  });

  test("below 60 % the engine smokes, below 15 % it also burns", () => {
    const smoking = createCarEffects(7);
    smoking.update(1, smokes(40));
    expect(smoking.particleCount).toBe(25);
    expect(smoking.glowCount).toBe(0);
    const burning = createCarEffects(7);
    burning.update(1, smokes(10));
    expect(burning.particleCount - burning.glowCount).toBe(59);
    expect(burning.glowCount).toBeGreaterThan(0);
    expect(points(burning).geometry.drawRange.count).toBe(burning.particleCount);
  });

  test("the explosion adds a flash, a fireball, a smoke column, debris and a camera shake", () => {
    const effects = createCarEffects(7);
    expect(effects.shake()).toEqual({ x: 0, y: 0, z: 0 });
    effects.explode(engine);
    expect(effects.particleCount).toBe(1 + 48 + 40);
    expect(debris(effects).count).toBe(DEBRIS_COUNT);
    effects.update(0.1);
    const shake = effects.shake();
    expect(Math.hypot(shake.x, shake.y, shake.z)).toBeGreaterThan(0);
    // The debris flies up first.
    const matrix = debris(effects).instanceMatrix.array;
    expect(matrix[13]).toBeGreaterThan(engine.y);
  });

  test("after the shake has faded and the debris has landed, only smoke from the wreck is left", () => {
    const effects = createCarEffects(7);
    effects.explode(engine);
    for (let tick = 0; tick < 600; tick++) effects.update(1 / 60);
    expect(effects.shake()).toEqual({ x: 0, y: 0, z: 0 });
    expect(SHAKE_SECONDS).toBeLessThan(10);
    const matrix = debris(effects).instanceMatrix.array;
    for (let piece = 0; piece < DEBRIS_COUNT; piece++) {
      expect(matrix[piece * 16 + 13]).toBe(engine.y);
    }
    expect(effects.particleCount).toBe(0);
  });

  test("the debris settles on the ground it comes down on, on a slope too", () => {
    const effects = createCarEffects(7);
    const slope = (x: number, z: number) => engine.y + 0.2 * (x - engine.x) - 0.1 * (z - engine.z);
    effects.explode(engine, slope);
    for (let tick = 0; tick < 600; tick++) effects.update(1 / 60);
    const matrix = debris(effects).instanceMatrix.array;
    for (let piece = 0; piece < DEBRIS_COUNT; piece++) {
      const [x, y, z] = [12, 13, 14].map((offset) => matrix[piece * 16 + offset] ?? NaN);
      expect(Math.abs((x ?? 0) - engine.x)).toBeGreaterThan(0.1);
      expect(y).toBeCloseTo(slope(x ?? NaN, z ?? NaN), 5);
    }
  });

  test("the burning wreck smokes and burns until it is cleared, and clear removes the debris", () => {
    const effects = createCarEffects(7);
    effects.explode(engine);
    effects.update(1, smokes(0, { wreck: true }));
    expect(effects.glowCount).toBeGreaterThan(0);
    effects.clear();
    expect(effects.particleCount).toBe(0);
    expect(effects.shake()).toEqual({ x: 0, y: 0, z: 0 });
    expect(debris(effects).count).toBe(0);
    expect(points(effects).geometry.drawRange.count).toBe(0);
  });

  test("the pool never holds more than its capacity", () => {
    const effects = createCarEffects(7);
    for (let blast = 0; blast < 10; blast++) effects.explode(engine);
    expect(effects.particleCount).toBe(PARTICLE_CAPACITY);
  });

  test("the point size follows the viewport height and the field of view", () => {
    const effects = createCarEffects(7);
    effects.setViewport(1000, 90);
    const material = points(effects).material as ShaderMaterial;
    expect(material.uniforms.scale?.value).toBeCloseTo(500, 9);
    expect(effects.pointScale).toBe(material.uniforms.scale?.value);
  });
});

test("REQ-041 a fallen post raises a puff of dust in the same particle draw", () => {
  const effects = createCarEffects();
  effects.dust({ x: 1, y: 0, z: 2 }, 12);
  expect(effects.particleCount).toBe(12);
  expect(effects.glowCount).toBe(0);
  expect(points(effects).geometry.drawRange.count).toBe(12);
  for (let i = 0; i < 120; i++) effects.update(1 / 60);
  expect(effects.particleCount).toBe(0);
});

test("REQ-039 a bump adds a short crash shake to the blast shake, and clear stops it", () => {
  const effects = createCarEffects(7);
  effects.bump(0);
  expect(effects.shake()).toEqual({ x: 0, y: 0, z: 0 });
  effects.bump(0.5);
  effects.update(0.1);
  expect(effects.shake()).toEqual(crashShake(0.1, 0.5));
  // A weak bump does not cut a running shake short.
  effects.bump(0);
  expect(effects.shake()).toEqual(crashShake(0.1, 0.5));
  effects.update(CRASH_SHAKE_SECONDS);
  expect(effects.shake()).toEqual({ x: 0, y: 0, z: 0 });
  // Both shakes add up.
  effects.explode(engine);
  effects.bump(1);
  effects.update(0);
  effects.update(0.05);
  const blast = cameraShake(0.05, 1);
  const crash = crashShake(0.05, 1);
  expect(effects.shake()).toEqual({
    x: blast.x + crash.x,
    y: blast.y + crash.y,
    z: blast.z + crash.z,
  });
  effects.clear();
  expect(effects.shake()).toEqual({ x: 0, y: 0, z: 0 });
});

test("REQ-104 a shake for one player moves only their picture, one without a name all of them", () => {
  const effects = createCarEffects(7);
  const still = { x: 0, y: 0, z: 0 };
  effects.bump(0.5, red);
  effects.update(0.1);
  expect(effects.shake(red)).toEqual(crashShake(0.1, 0.5));
  expect([effects.shake(blue), effects.shake()]).toEqual([still, still]);
  effects.explode(engine, undefined, blue);
  effects.update(0);
  effects.update(0.05);
  expect(effects.shake(red)).toEqual(crashShake(0.1 + 0.05, 0.5));
  expect(effects.shake(blue)).toEqual(cameraShake(0.05, 1));
  effects.clear();
  expect([red, blue].map((whom) => effects.shake(whom))).toEqual([still, still]);
  effects.bump(1);
  effects.update(0.05);
  for (const whom of [red, blue, undefined])
    expect(effects.shake(whom)).toEqual(crashShake(0.05, 1));
});

test("REQ-104 a player is known by their number, also when another object names them", () => {
  const effects = createCarEffects(7);
  effects.bump(0.5, { id: 0 });
  effects.update(0.1);
  expect(effects.shake({ id: 0 })).toEqual(crashShake(0.1, 0.5));
});

test("REQ-104 a blast shakes whom it hits in full, and the others by their distance", () => {
  const effects = createCarEffects(7);
  const still = { x: 0, y: 0, z: 0 };
  const beside = (metres: number) => new Vector3(engine.x + metres, engine.y, engine.z);
  effects.explode(engine, undefined, red);
  // The crash of red is theirs alone, however near blue is.
  effects.bump(1, red);
  effects.update(0);
  effects.update(0.05);
  const [blast, crash] = [cameraShake(0.05, 1), crashShake(0.05, 1)];
  const both = { x: blast.x + crash.x, y: blast.y + crash.y, z: blast.z + crash.z };
  expect(effects.shake(red, beside(500))).toEqual(both);
  expect(effects.shake(blue, beside(0))).toEqual(blast);
  expect(effects.shake(blue, beside(BLAST_REACH / 4))).toEqual(cameraShake(0.05, 0.75));
  expect(effects.shake(blue, beside(BLAST_REACH))).toEqual(still);
});

test("REQ-104 the blast of an empty vehicle counts by distance for everybody, and its bump for nobody", () => {
  const effects = createCarEffects(7);
  const still = { x: 0, y: 0, z: 0 };
  const beside = (metres: number) => new Vector3(engine.x + metres, engine.y, engine.z);
  effects.explode(engine, undefined, emptyOf(red));
  effects.bump(1, emptyOf(red));
  effects.update(0);
  effects.update(0.05);
  for (const whom of [red, blue]) {
    expect(effects.shake(whom, beside(0))).toEqual(cameraShake(0.05, 1));
    expect(effects.shake(whom, beside(BLAST_REACH / 4))).toEqual(cameraShake(0.05, 0.75));
    expect(effects.shake(whom, beside(500))).toEqual(still);
  }
  // That of blue does not end it.
  effects.explode({ ...engine, x: 900 }, undefined, emptyOf(blue));
  effects.update(0);
  expect(effects.shake(red, beside(0))).toEqual(cameraShake(0.05, 1));
});

describe("REQ-104 two vehicles that burn", () => {
  const left = { ...engine, x: -500 };
  const near = (effects: ReturnType<typeof createCarEffects>, x: number) => {
    const { attributes, drawRange } = points(effects).geometry;
    const places = attributes.position as BufferAttribute;
    return Array.from({ length: drawRange.count }, (_, i) => places.getX(i)).filter(
      (at) => Math.abs(at - x) < 20,
    ).length;
  };

  test("smoke and burn at once, each by its own damage and at its own place", () => {
    const effects = createCarEffects(7);
    effects.update(1, smokes(100), smokes(40, { of: blue, x: left.x }));
    expect([near(effects, engine.x), near(effects, left.x)]).toEqual([0, 25]);
    effects.clear();
    effects.update(1, smokes(0, { wreck: true }), smokes(40, { of: blue, x: left.x }));
    expect([near(effects, engine.x), near(effects, left.x)]).toEqual([24 + 16, 25]);
  });

  test("keep the rest of a puff for themselves, so none smokes for the other one", () => {
    const [both, alone] = [createCarEffects(7), createCarEffects(7)];
    for (let picture = 0; picture < 60; picture++) {
      // 25 puffs a second are less than one in a picture.
      both.update(1 / 60, smokes(40), smokes(100, { of: blue, x: left.x }));
      alone.update(1 / 60, smokes(40));
    }
    expect(alone.particleCount).toBeGreaterThanOrEqual(24);
    expect([near(both, engine.x), near(both, left.x)]).toEqual([alone.particleCount, 0]);
  });

  test("age their particles once in a picture", () => {
    const effects = createCarEffects(7);
    effects.dust(engine, 12);
    const wrecks = [smokes(100), smokes(100, { of: blue }), smokes(100, { of: {} })];
    // Dust lives for one second at least, and three times 0.4 s would be more.
    effects.update(0.4, ...wrecks);
    effects.update(0.4, ...wrecks);
    expect(effects.particleCount).toBe(12);
  });
});

test("REQ-020 the first picture after an explosion shows its flash, however long it took", () => {
  const effects = createCarEffects(7);
  effects.explode(engine, undefined, blue);
  effects.update(2);
  expect([effects.particleCount, effects.shake(blue)]).toEqual([89, cameraShake(0, 1)]);
  effects.update(2);
  expect(effects.particleCount).toBeLessThan(89);
  // The new vehicle has no flash of the old one.
  effects.explode(engine);
  effects.clear();
  effects.dust(engine, 1);
  effects.update(60);
  expect(effects.particleCount).toBe(0);
});

test("REQ-104 the pieces of one explosion stay when the vehicle of the other player explodes", () => {
  const effects = createCarEffects(7);
  const at = (piece: number) => debris(effects).instanceMatrix.array[piece * 16 + 12] as number;
  effects.explode(engine);
  effects.explode({ ...engine, x: engine.x + 500 });
  expect(debris(effects).count).toBe(2 * DEBRIS_COUNT);
  expect([at(0) - engine.x, at(DEBRIS_COUNT) - engine.x - 500].map(Math.round)).toEqual([0, 0]);
  // There is room for two: the oldest pieces go.
  effects.explode({ ...engine, x: engine.x - 500 });
  expect(debris(effects).count).toBe(2 * DEBRIS_COUNT);
  expect(Math.round(at(0) - engine.x)).toBe(500);
});

test("REQ-104 a new vehicle ends the shake of its player only", () => {
  const effects = createCarEffects(7);
  effects.bump(1, red);
  effects.bump(0.5, blue);
  effects.update(0.1);
  effects.clear(red);
  expect(effects.shake(red)).toEqual({ x: 0, y: 0, z: 0 });
  expect(effects.shake(blue)).toEqual(crashShake(0.1, 0.5));
});

test("REQ-066 a single puff joins the same particle draw", () => {
  const effects = createCarEffects();
  effects.puff(tyreSmoke({ x: 1, y: 0, z: 2 }, [3, 0], false, createRandom(1)));
  expect(effects.particleCount).toBe(1);
  expect(effects.glowCount).toBe(0);
  effects.update(1 / 60);
  expect(points(effects).geometry.drawRange.count).toBe(1);
});

test("REQ-073 without an effect a picture uploads nothing, and the last one uploads once more", () => {
  const effects = createCarEffects(7);
  const { attributes, drawRange } = points(effects).geometry;
  const uploads = () => [
    (attributes.position as BufferAttribute).version,
    (attributes.tint as BufferAttribute).version,
    (attributes.size as BufferAttribute).version,
    debris(effects).instanceMatrix.version,
  ];
  effects.update(1 / 60, smokes(100));
  expect(uploads()).toEqual([0, 0, 0, 0]);
  // One particle, then none: the picture in which it goes still says so to the renderer.
  effects.dust(engine, 1);
  expect([uploads(), drawRange.count]).toEqual([[1, 1, 1, 1], 1]);
  effects.update(60);
  expect([uploads(), drawRange.count]).toEqual([[2, 2, 2, 2], 0]);
  effects.update(1 / 60);
  expect(uploads()).toEqual([2, 2, 2, 2]);
  // Debris lies on the ground without any particle and is drawn until the car is new.
  effects.explode(engine);
  effects.update(0);
  effects.update(60);
  expect([effects.particleCount, debris(effects).count]).toEqual([0, DEBRIS_COUNT]);
  effects.clear();
  expect([uploads(), debris(effects).count]).toEqual([[6, 6, 6, 6], 0]);
  effects.update(1 / 60);
  expect(uploads()).toEqual([6, 6, 6, 6]);
});
