// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the faint cones in the air and the halos around lamps, in one draw call.
import { AdditiveBlending, type InstancedBufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { createGlow, MOST_GLOWS } from "../../../src/night/glow";

const numbers = (geometry: InstancedBufferGeometry, name: string, slot: number) =>
  [0, 1, 2, 3].map((k) => geometry.getAttribute(name).getComponent(slot, k));

describe("REQ-075 cones and halos", () => {
  it("add light, hide nothing, and are drawn with one mesh", () => {
    const { mesh } = createGlow();
    const material = mesh.material;
    expect(material.blending).toBe(AdditiveBlending);
    expect([material.transparent, material.depthWrite, material.depthTest]).toEqual([
      ...[true, false, true],
    ]);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.name).toBe("lamp glow");
  });

  it("writes a halo and a cone with their light", () => {
    const glow = createGlow();
    glow.begin();
    glow.halo({ x: 1, y: 2, z: 3 }, 0.5, [1, 0.5, 0.25], { x: 0, y: 0, z: 1 });
    glow.halo({ x: 7, y: 8, z: 9 }, 1.5, [1, 1, 1], { x: 0, y: -1, z: 0 }, true);
    glow.cone({ x: 4, y: 5, z: 6 }, { x: 0, y: -6, z: 0 }, 0.25, 3, [0.5, 0.5, 0.5]);
    glow.end();
    const { geometry } = glow.mesh;
    expect(geometry.instanceCount).toBe(3);
    // A street lamp is as bright from the side; the lamp of a car shines ahead.
    expect(numbers(geometry, "axis", 1)).toEqual([0, -1, 0, 1]);
    expect(numbers(geometry, "place", 0)).toEqual([1, 2, 3, 0.5]);
    expect(numbers(geometry, "axis", 0)).toEqual([0, 0, 1, 0]);
    expect(numbers(geometry, "tint", 0)).toEqual([1, 0.5, 0.25, 0]);
    expect(numbers(geometry, "place", 2)).toEqual([4, 5, 6, 0.25]);
    expect(numbers(geometry, "axis", 2)).toEqual([0, -6, 0, 3]);
    expect(numbers(geometry, "tint", 2)).toEqual([0.5, 0.5, 0.5, 1]);
  });

  it("costs no draw call without a lamp, and never writes behind its last place", () => {
    const glow = createGlow();
    glow.begin();
    glow.end();
    expect(glow.mesh.visible).toBe(false);
    for (let i = 0; i < MOST_GLOWS + 3; i++)
      glow.halo({ x: 0, y: 0, z: 0 }, 1, [1, 1, 1], { x: 0, y: 1, z: 0 });
    glow.end();
    expect(glow.mesh.visible).toBe(true);
    expect(glow.mesh.geometry.instanceCount).toBe(MOST_GLOWS);
  });
});
