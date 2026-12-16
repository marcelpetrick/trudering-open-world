// SPDX-License-Identifier: GPL-3.0-or-later
// needs a GPU: feeds facade vertex attributes into Three.js WebGL material shaders.
import {
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";
import { STOREY_HEIGHT } from "./facade";

function detailTexture(texture: Texture) {
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
}

/**
 * Walls of world format 2: per-building plaster colour, a CC0 plaster texture, the baked eave
 * occlusion (vertex colour) times the ground occlusion 1 - 0.35 exp(-v / 1.5), and windows per
 * storey and bay (D-010) whose glass reflects the sky.
 */
export function createFacadeMaterial(plaster?: Texture) {
  if (plaster) detailTexture(plaster);
  const material = new MeshStandardMaterial({ roughness: 0.92, vertexColors: true });
  material.customProgramCacheKey = () => (plaster ? "look-facade-plaster" : "look-facade");
  material.onBeforeCompile = (shader) => {
    if (plaster) shader.uniforms.lookPlaster = { value: plaster };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 lookFacadeLayout;
        attribute vec3 lookFacadeColor;
        varying vec4 vLookFacadeLayout;
        varying vec3 vLookFacadeColor;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLookFacadeLayout = lookFacadeLayout;
        vLookFacadeColor = lookFacadeColor;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vLookFacadeLayout;
        varying vec3 vLookFacadeColor;
        ${plaster ? "uniform sampler2D lookPlaster;" : ""}

        float lookBox(vec2 p, vec2 halfSize, vec2 aa) {
          vec2 rect = 1.0 - smoothstep(halfSize - aa, halfSize + aa, abs(p));
          return rect.x * rect.y;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float facadeV = vLookFacadeLayout.y;
        float bayWidth = max(vLookFacadeLayout.z, 0.01);
        vec2 cell = vec2(fract(vLookFacadeLayout.x / bayWidth) - 0.5,
          fract(facadeV / ${STOREY_HEIGHT.toFixed(2)}) - 0.52);
        float storey = floor(facadeV / ${STOREY_HEIGHT.toFixed(2)});
        vec2 aa = clamp(fwidth(cell), vec2(0.002), vec2(0.08));
        float windowVisible = step(0.0, facadeV) * (1.0 - step(vLookFacadeLayout.w, storey)) *
          step(1.35, vLookFacadeLayout.z);
        vec2 glassHalf = vec2(min(0.62 / bayWidth, 0.3), 0.2);
        float frame = lookBox(cell, glassHalf + vec2(0.05 / bayWidth, 0.022), aa) * windowVisible;
        float glass = lookBox(cell, glassHalf, aa) * windowVisible;
        float sill = lookBox(cell - vec2(0.0, -glassHalf.y - 0.03), vec2(glassHalf.x + 0.06 / bayWidth, 0.012), aa)
          * windowVisible;
        // A shade line below the lintel gives the window a little depth.
        float reveal = lookBox(cell - vec2(0.0, glassHalf.y - 0.025), vec2(glassHalf.x, 0.025), aa) * glass;
        vec3 wall = vLookFacadeColor;
        ${
          plaster
            ? `vec3 grain = texture2D(lookPlaster, vLookFacadeLayout.xy / 2.2).rgb;
        float plasterDetail = 1.0 - smoothstep(25.0, 90.0, length(vViewPosition));
        wall *= mix(1.0, 0.86 + dot(grain, vec3(0.2126, 0.7152, 0.0722)) * 0.32, plasterDetail);`
            : ""
        }
        // Ground occlusion; the pipeline bakes only the eave term into the vertex colour.
        wall *= 1.0 - 0.35 * exp(-max(facadeV, 0.0) / 1.5);
        vec3 surface = mix(wall, vec3(0.86, 0.85, 0.82), max(frame, sill));
        surface = mix(surface, vec3(0.05, 0.065, 0.08) * (1.0 - 0.5 * reveal), glass);
        diffuseColor.rgb *= surface;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.06, glass);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.55, glass);`,
      );
  };
  return material;
}

/**
 * Roofs: the measured roof colour (vertex colour). Pitched faces get clay tiles laid along the
 * slope; flat roofs a fine gravel grain from the same texture.
 */
export function createRoofMaterial(tiles?: Texture) {
  if (tiles) detailTexture(tiles);
  const material = new MeshStandardMaterial({ roughness: 0.78, vertexColors: true });
  material.customProgramCacheKey = () => (tiles ? "look-roof-tiles" : "look-roof");
  material.onBeforeCompile = (shader) => {
    if (tiles) shader.uniforms.lookRoofTiles = { value: tiles };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vLookRoofPosition;\nvarying vec3 vLookRoofNormal;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLookRoofPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        vLookRoofNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vLookRoofPosition;
        varying vec3 vLookRoofNormal;
        ${tiles ? "uniform sampler2D lookRoofTiles;" : ""}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 roofNormal = normalize(vLookRoofNormal);
        float pitched = (1.0 - smoothstep(0.96, 0.995, roofNormal.y)) * step(0.25, roofNormal.y);
        vec2 downhill = normalize(roofNormal.xz + vec2(1e-5));
        vec2 roofUv = vec2(dot(vLookRoofPosition.xz, vec2(-downhill.y, downhill.x)),
          dot(vLookRoofPosition.xz, downhill) / max(roofNormal.y, 0.3));
        float roofLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(vec3(roofLuma), diffuseColor.rgb, 1.15);
        float roofDetail = 0.0;
        ${
          tiles
            ? `vec3 tile = texture2D(lookRoofTiles, roofUv / 2.2).rgb;
        float tileLuma = dot(tile, vec3(0.2126, 0.7152, 0.0722));
        vec3 gravel = texture2D(lookRoofTiles, vLookRoofPosition.xz / 0.9).rgb;
        float fade = 1.0 - smoothstep(60.0, 220.0, length(vViewPosition));
        roofDetail = mix(dot(gravel, vec3(0.33)) * 0.35 - 0.12, (tileLuma - 0.32) * 1.4, pitched) * fade;`
            : ""
        }
        diffuseColor.rgb *= clamp(1.0 + roofDetail, 0.5, 1.5);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor - roofDetail * 0.2, 0.4, 1.0);",
      );
  };
  return material;
}

/** Plinths: a grey stone band; the vertex colour holds its ground occlusion. */
export function createPlinthMaterial() {
  const material = new MeshStandardMaterial({ roughness: 0.95, vertexColors: true });
  material.color.setRGB(0.95, 0.92, 0.88);
  return material;
}
