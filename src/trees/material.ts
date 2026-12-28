// SPDX-License-Identifier: GPL-3.0-or-later
import {
  DoubleSide,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  ShaderChunk,
} from "three";
import type { Material, Texture, WebGLProgramParametersWithUniforms } from "three";
import { swayTreeVertices } from "./wind";

/** Adds to a shader that is already set up for the wind and the leaves. */
export type ShaderDetail = (shader: WebGLProgramParametersWithUniforms) => void;

/**
 * Bark and leaves in one material per atlas: wind, no normal flip on the back of a card
 * (the crown keeps its round lighting from both sides) and a little translucency where the
 * sun shines through the leaves from behind.
 */
const patchFoliage: Material["onBeforeCompile"] = (shader, renderer) => {
  swayTreeVertices(shader, renderer);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying float vTreeLeaf;")
    .replace("#include <uv_vertex>", "#include <uv_vertex>\nvTreeLeaf = treeLeaf;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vTreeLeaf;")
    .replace(
      "#include <normal_fragment_begin>",
      ShaderChunk.normal_fragment_begin.replace("normal *= faceDirection;", ""),
    )
    .replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        reflectedLight.indirectDiffuse += min( vTreeLeaf * 2.0, 1.0 ) * 0.12 * diffuseColor.rgb
          * directionalLights[ 0 ].color * max( dot( - normal, directionalLights[ 0 ].direction ), 0.0 );
      #endif`,
    );
};

/**
 * The material of a leaf atlas: alpha-tested cards with alpha to coverage (MSAA is on). `detail` is
 * the part of the shader for high quality (detail.ts).
 */
export function createFoliageMaterial(map: Texture, detail?: ShaderDetail): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    map,
    vertexColors: true,
    alphaTest: 0.5,
    alphaToCoverage: true,
    side: DoubleSide,
    roughness: 0.85,
    metalness: 0,
  });
  material.onBeforeCompile = detail
    ? (shader, renderer) => {
        patchFoliage(shader, renderer);
        detail(shader);
      }
    : patchFoliage;
  return material;
}

/** Shadow depth with the leaf cut-outs, so the shadows are dappled. */
export function createFoliageDepthMaterial(map: Texture): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ map, alphaTest: 0.5 });
  material.onBeforeCompile = swayTreeVertices;
  return material;
}

/** Unlit albedo (atlas times vertex shade) for the impostor bake. */
export function createBakeMaterial(map: Texture): MeshBasicMaterial {
  return new MeshBasicMaterial({ map, vertexColors: true, alphaTest: 0.5, side: DoubleSide });
}
