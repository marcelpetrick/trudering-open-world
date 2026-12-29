// SPDX-License-Identifier: GPL-3.0-or-later
// The one points cloud for the smoke and the fire of the player's car and the steam of the others.
import { Group, type BufferAttribute, type ShaderMaterial } from "three";
import { describe, expect, it } from "vitest";
import { createCarEffects } from "../../../src/fx";
import { createParticlePool, emitParticle, type Particle } from "../../../src/fx/particles";
import { createParticlePoints, pixelsPerMetre } from "../../../src/fx/points";
import { createSteam } from "../../../src/npc/steam";

const puff: Particle = {
  ...{ x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, age: 0, life: 2, size0: 0.5, size1: 1 },
  ...{ r: 1, g: 0.5, b: 0.25, alpha0: 0.5, alpha1: 0, glow: false, rise: 0, drag: 0 },
};

describe("the points of the particles", () => {
  it("bring the live particles of the pool, and none again when they are gone", () => {
    const pool = createParticlePool(4);
    const { points, upload } = createParticlePoints("puffs", pool, { value: 1 }, 0.2);
    const { attributes, drawRange } = points.geometry;
    const [position, tint, size] = ["position", "tint", "size"].map(
      (name) => attributes[name] as BufferAttribute,
    ) as [BufferAttribute, BufferAttribute, BufferAttribute];
    expect([position.count, tint.count, size.count, drawRange.count]).toEqual([4, 4, 4, 0]);
    emitParticle(pool, puff);
    expect([upload(), drawRange.count]).toEqual([1, 1]);
    expect([...position.array.slice(0, 3)]).toEqual([1, 2, 3]);
    expect([...tint.array.slice(0, 4)]).toEqual([0.5, 0.25, 0.125, 0.5]);
    expect(size.array[0]).toBe(0.5);
    expect([position.version, tint.version, size.version]).toEqual([1, 1, 1]);
    pool.live = [];
    expect([upload(), drawRange.count]).toEqual([0, 0]);
  });

  it("keep the smoke of the car harder at its edge than the steam", () => {
    const [smoke] = createCarEffects().group.children as unknown as [{ material: ShaderMaterial }];
    const steam = createSteam(new Group()).points;
    expect(smoke.material.fragmentShader).toContain("1.0 - smoothstep(0.2, 0.5, ");
    expect(steam.material.fragmentShader).toContain("1.0 - smoothstep(0.1, 0.5, ");
    expect(smoke.material.vertexShader).toBe(steam.material.vertexShader);
  });
});

it("a metre at 1 m from the camera covers half the picture at 90 degrees", () => {
  expect(pixelsPerMetre(600, 90)).toBeCloseTo(300, 9);
  expect(pixelsPerMetre(600, 60)).toBeCloseTo(300 * Math.sqrt(3), 9);
});
