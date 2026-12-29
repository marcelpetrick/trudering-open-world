// SPDX-License-Identifier: GPL-3.0-or-later
import { NearestFilter, RedFormat, ShaderLib, Texture, type WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";
import {
  createGroundMaterial,
  prepareMask,
  type GroundDetail,
} from "../../../src/look/groundMaterial";

it("keeps one byte per place of the land-class mask, and no smaller copies (REQ-073)", () => {
  const mask = new Texture();
  prepareMask(mask);
  expect(mask.format).toBe(RedFormat);
  expect(mask.generateMipmaps).toBe(false);
  expect([mask.minFilter, mask.magFilter]).toEqual([NearestFilter, NearestFilter]);
});

const bounds = { xMin: -10, zMin: -20, xMax: 30, zMax: 40 };
const textures = () => ({
  mask: new Texture(),
  overview: new Texture(),
  grass: new Texture(),
  forestFloor: new Texture(),
  asphalt: new Texture(),
  pattern: new Texture(),
});

/** The shader that three.js would build, with the text of the standard material. */
function compiled(detail?: GroundDetail, vertexShader = ShaderLib.standard.vertexShader) {
  const material = createGroundMaterial(new Texture(), bounds, { detail });
  const { fragmentShader } = ShaderLib.standard;
  const shader = {
    vertexShader,
    fragmentShader,
    uniforms: {} as Record<string, { value: unknown }>,
  };
  type Shader = Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader as unknown as Shader, undefined as unknown as WebGLRenderer);
  return { ...shader, key: material.customProgramCacheKey() };
}

describe("shader of the ground (REQ-079)", () => {
  const detail = { ...textures(), bounds };
  const high = compiled(detail);
  const low = compiled();

  it("keeps the light of three.js, which all materials share", () => {
    for (const { fragmentShader } of [high, low]) {
      for (const chunk of [
        "lights_fragment_begin",
        "lights_fragment_maps",
        "lights_fragment_end",
      ]) {
        expect(fragmentShader).toContain(`#include <${chunk}>`);
      }
      expect(fragmentShader).not.toContain("#include <map_fragment>");
    }
  });

  it("gives each picture that the shader reads", () => {
    const read = [...high.fragmentShader.matchAll(/uniform \w+ (look\w+);/g)].map(
      ([, name]) => name,
    );
    expect(read).toHaveLength(8);
    for (const name of read) expect(high.uniforms).toHaveProperty(name as string);
    expect(high.uniforms.lookOverview?.value).toBe(detail.overview);
  });

  it("takes the pattern that is made while the game loads, and makes none itself", () => {
    expect(high.uniforms.lookPattern?.value).toBe(detail.pattern);
  });

  it("asks for the detail only where the size of a pixel on the ground is known", () => {
    const near = high.fragmentShader.split("if (fade > 0.0) {")[1]?.split("#include")[0];
    expect(near).toBeDefined();
    expect(near).not.toMatch(/texture2D\(|texture\(|dFdx|dFdy|fwidth/);
  });

  it("costs nothing more on low: the photo is all that it reads", () => {
    expect(Object.keys(low.uniforms)).toEqual(["lookOrthoRect"]);
    expect(
      low.fragmentShader.match(/texture2D\(|textureGrad\(|textureLod\(|texelFetch\(/g),
    ).toEqual(["texture2D("]);
    expect(low.key).not.toBe(high.key);
  });

  it("stops when three.js has moved a place that the shader changes", () => {
    const without = ShaderLib.standard.vertexShader.replace("#include <begin_vertex>", "");
    expect(() => compiled(undefined, without)).toThrow("#include <begin_vertex>");
  });
});
