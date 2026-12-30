// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the material of the menu's vehicles in the traffic puts its code into the shader of three.js.
import {
  DoubleSide,
  ShaderLib,
  type MeshPhysicalMaterial,
  type Vector2,
  type Vector4,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback } from "../../../src/car/spec";
import { RED_CAR } from "../../../src/cars/carShapes";
import { BROKEN } from "../../../src/cars/menuForm";
import { createMenuMaterial } from "../../../src/cars/menuMaterial";
import { GEARS } from "../../../src/cars/streetVehicles";

function compile(material: MeshPhysicalMaterial) {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    ...{ vertexShader, fragmentShader },
  };
  material.onBeforeCompile(
    shader as unknown as WebGLProgramParametersWithUniforms,
    undefined as unknown as WebGLRenderer,
  );
  return shader;
}

describe("REQ-103 the material of the menu's vehicles", () => {
  it("finds every place for its code in the shader", () => {
    const { vertexShader, fragmentShader } = compile(createMenuMaterial(true));
    for (const part of ["uniform vec4 menuHubs[3];", "vec3 transformed = menuBody;", "vec4 lifted"])
      expect(vertexShader.split(part)).toHaveLength(2);
    // The normal of the shader is the one that turns with the wheels.
    expect(vertexShader).not.toContain("#include <beginnormal_vertex>");
    expect(vertexShader).not.toContain("#include <begin_vertex>");
    for (const part of [
      ...["diffuseColor.rgb = menuTint;", "roughnessFactor = menuShine.x;"],
      ...["metalnessFactor = menuShine.y;", "totalEmissiveRadiance += menuGlow;"],
      "material.clearcoat = menuCoat;",
    ])
      expect(fragmentShader.split(part)).toHaveLength(2);
    // The code of the paint stands before the lights are worked out.
    const at = (part: string) => fragmentShader.indexOf(part);
    expect(at("diffuseColor.rgb = menuTint;")).toBeLessThan(at("material.clearcoat = menuCoat;"));
  });

  it("knows the axles, the wheels and the outline of each type", () => {
    const { menuHubs, menuHalf } = compile(createMenuMaterial(false)).uniforms;
    const own = [redHatchback, buggy, bus];
    expect((menuHubs?.value as Vector4[]).map((hub) => hub.toArray())).toEqual(
      own.map(({ track }, i) => {
        const gear = GEARS[RED_CAR + i];
        return [gear?.front, gear?.rear, gear?.wheel, track / 2];
      }),
    );
    expect((menuHalf?.value as Vector2[]).map((half) => half.toArray())).toEqual(
      own.map(({ width, length }) => [width / 2, length / 2]),
    );
  });

  it("has clear glass from near and dark one from afar, in two programs", () => {
    const [near, far] = [createMenuMaterial(true), createMenuMaterial(false)];
    expect([near.alphaToCoverage, far.alphaToCoverage]).toEqual([true, false]);
    expect(["MENU_NEAR" in (near.defines ?? {}), "MENU_NEAR" in (far.defines ?? {})]).toEqual([
      ...[true, false],
    ]);
    expect([near.side, far.side]).toEqual([DoubleSide, DoubleSide]);
    expect(near.customProgramCacheKey()).toBe("menu car near");
    expect(far.customProgramCacheKey()).toBe("menu car");
    expect(near.envMap).toBe(far.envMap);
  });

  it("has a bit of its own for each thing that can break", () => {
    const bits = [0, 1, 2, 3].flatMap((i) => [BROKEN.lamp + i, BROKEN.wheel + i]);
    bits.push(BROKEN.glass, BROKEN.bumper, BROKEN.bumper + 1);
    expect(new Set(bits).size).toBe(11);
    expect(Math.max(...bits)).toBeLessThan(24);
  });
});
