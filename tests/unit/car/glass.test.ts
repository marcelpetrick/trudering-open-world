// SPDX-License-Identifier: GPL-3.0-or-later
import {
  MeshPhysicalMaterial,
  ShaderLib,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";
import { expect, it } from "vitest";
import { createBusModel } from "../../../src/car/bus";
import { mirrorAtFlatAngles } from "../../../src/car/glass";
import { createCarModel } from "../../../src/car/model";

function compiled(
  material: MeshPhysicalMaterial,
  fragmentShader = ShaderLib.physical.fragmentShader,
) {
  const shader = { uniforms: {}, vertexShader: "", fragmentShader };
  material.onBeforeCompile(
    shader as unknown as WebGLProgramParametersWithUniforms,
    undefined as unknown as WebGLRenderer,
  );
  return shader.fragmentShader;
}

it("REQ-079 covers more of what is behind the glass, the flatter one looks at it", () => {
  const glass = new MeshPhysicalMaterial({ transparent: true, opacity: 0.3 });
  mirrorAtFlatAngles(glass);
  const code = compiled(glass);
  // After the light, which keeps its chunks, and before the picture gets its opacity.
  const [light, cover, picture] = [
    "#include <lights_fragment_end>",
    "diffuseColor.a = mix( diffuseColor.a, 0.92, glassEdge * glassEdge );",
    "#include <opaque_fragment>",
  ].map((part) => code.indexOf(part)) as [number, number, number];
  expect(light).toBeGreaterThan(0);
  expect(cover).toBeGreaterThan(light);
  expect(picture).toBeGreaterThan(cover);
  // A mirror on clear glass is as bright as on dark glass.
  expect(code).toContain("clearcoatSpecularIndirect /= max( diffuseColor.a, 0.2 );");
  expect(code).toContain("#include <lights_fragment_begin>");
  // three.js shares a shader by this key, and all glass has the same one.
  expect(glass.customProgramCacheKey()).toBe("glass");
});

it("REQ-079 says so when an update of three.js has moved the place", () => {
  const glass = new MeshPhysicalMaterial();
  mirrorAtFlatAngles(glass);
  expect(() => compiled(glass, "void main() {}")).toThrow("The glass shader has changed.");
});

it("REQ-079 is on the panes of the red car and of the bus", () => {
  for (const { root } of [createCarModel(), createBusModel()]) {
    const keys = new Set<string>();
    root.traverse((part) => {
      const { material } = part as { material?: unknown };
      if (material instanceof MeshPhysicalMaterial && material.transparent)
        keys.add(material.customProgramCacheKey());
    });
    expect([...keys]).toEqual(["glass"]);
  }
});
