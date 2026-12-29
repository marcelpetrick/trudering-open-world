// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: one light of the lamps for all materials: three.js must hand the same numbers and the same
// map to each of them, else a thing without the map disappears.
import { ShaderChunk, ShaderLib, Texture, UniformsUtils } from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
  installLampLight,
  lampLight,
  MAP_HEIGHT,
  patchLampLight,
} from "../../../src/look/lampLight";

const original = ShaderChunk.lights_fragment_begin;
const originalPars = ShaderChunk.lights_pars_begin;
const LIT = ["standard", "physical", "lambert", "phong", "toon"] as const;

afterEach(() => {
  ShaderChunk.lights_fragment_begin = original;
  ShaderChunk.lights_pars_begin = originalPars;
  lampLight.numbers.fill(0);
  lampLight.maps[0] = null;
});

describe("REQ-075 the light of the lamps in every material", () => {
  it("is one and the same object in the uniforms that three.js copies for each material", () => {
    installLampLight();
    for (const name of LIT) {
      const [one, two] = [0, 1].map(() => UniformsUtils.clone(ShaderLib[name]?.uniforms ?? {}));
      for (const copy of [one, two]) {
        expect(copy?.lampLight?.value, name).toBe(lampLight.numbers);
        expect(copy?.lampMaps?.value, name).toBe(lampLight.maps);
      }
    }
    // So what the night writes reaches a material that was made before.
    const { lampLight: numbers, lampMaps } = UniformsUtils.clone(ShaderLib.lambert.uniforms);
    const map = new Texture();
    lampLight.numbers[0] = 1;
    lampLight.maps[0] = map;
    expect((numbers?.value as Float32Array | undefined)?.[0]).toBe(1);
    expect((lampMaps?.value as { 0: Texture } | undefined)?.[0]).toBe(map);
  });

  it("leaves materials alone that no light falls on", () => {
    installLampLight();
    expect(ShaderLib.basic.uniforms).not.toHaveProperty("lampMaps");
    expect(ShaderLib.points.uniforms).not.toHaveProperty("lampMaps");
  });

  it("is off by day: no map, no strength, and the shader skips all of it", () => {
    installLampLight();
    expect([...lampLight.numbers]).toEqual(new Array(12).fill(0));
    expect({ ...lampLight.maps }).toEqual({ length: 1, 0: null });
    const chunk = ShaderChunk.lights_fragment_begin;
    const [before = "", after = ""] = chunk.split("if ( lampLight[ 0 ].x > 0.0 ) {");
    expect(after).not.toBe("");
    // Nothing of the lamps stands before the question.
    expect(before).not.toContain("lamp");
    expect(after.indexOf("lampsAt(")).toBeGreaterThan(0);
  });

  it("declares what it reads, and is installed once", () => {
    installLampLight();
    const { lights_fragment_begin: once, lights_pars_begin: pars } = ShaderChunk;
    expect(pars).toContain("uniform vec4 lampLight[ 3 ];");
    expect(pars).toContain("uniform sampler2D lampMaps[ 1 ];");
    installLampLight();
    expect(ShaderChunk.lights_fragment_begin).toBe(once);
    expect(ShaderChunk.lights_pars_begin).toBe(pars);
  });

  it("refuses a chunk that three.js has changed", () => {
    const refused = "lights_fragment_begin has changed: update the light of the lamps";
    expect(() => patchLampLight("void main() {}")).toThrow(refused);
    expect(() => patchLampLight(original + original)).toThrow(refused);
  });

  it("keeps heights from below the lowest street to above the highest one in the map", () => {
    const [low, range] = MAP_HEIGHT;
    expect(low).toBeLessThan(-20);
    expect(low + range).toBeGreaterThan(100);
  });
});
