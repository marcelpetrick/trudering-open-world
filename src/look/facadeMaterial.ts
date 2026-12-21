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

/** Colours and metre-scale detail for the merged wall mesh. */
export function createFacadeMaterial(plaster?: Texture, concrete?: Texture, paving?: Texture) {
  for (const texture of [plaster, concrete, paving]) {
    if (texture) detailTexture(texture);
  }
  const material = new MeshStandardMaterial({ roughness: 0.92, vertexColors: true });
  material.customProgramCacheKey = () => `look-facade-${!!plaster}-${!!concrete}-${!!paving}`;
  material.onBeforeCompile = (shader) => {
    if (plaster) shader.uniforms.lookPlaster = { value: plaster };
    if (concrete) shader.uniforms.lookConcrete = { value: concrete };
    if (paving) shader.uniforms.lookPaving = { value: paving };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 lookFacadeLayout;
        attribute vec3 lookFacadeColor;
        attribute vec2 lookWallStyle;
        attribute vec3 lookDoor;
        varying vec4 vLookFacadeLayout;
        varying vec3 vLookFacadeColor;
        varying vec2 vLookWallStyle;
        varying vec3 vLookDoor;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLookFacadeLayout = lookFacadeLayout;
        vLookFacadeColor = lookFacadeColor;
        vLookWallStyle = lookWallStyle;
        vLookDoor = lookDoor;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vLookFacadeLayout;
        varying vec3 vLookFacadeColor;
        varying vec2 vLookWallStyle;
        varying vec3 vLookDoor;
        ${plaster ? "uniform sampler2D lookPlaster;" : ""}
        ${concrete ? "uniform sampler2D lookConcrete;" : ""}
        ${paving ? "uniform sampler2D lookPaving;" : ""}

        float lookGrain(vec3 colour) {
          return dot(colour, vec3(0.2126, 0.7152, 0.0722));
        }

        float lookCourse(vec2 uv, vec2 dimensions, vec2 joints, vec2 aa) {
          float row = floor(uv.y / dimensions.y);
          vec2 offset = vec2(mod(row, 2.0) * dimensions.x * 0.5, 0.0);
          vec2 distance = min(mod(uv + offset, dimensions), dimensions - mod(uv + offset, dimensions));
          vec2 edges = smoothstep(joints - aa, joints + aa, distance);
          return edges.x * edges.y;
        }

        float lookBox(vec2 p, vec2 halfSize, vec2 aa) {
          vec2 rect = 1.0 - smoothstep(halfSize - aa, halfSize + aa, abs(p));
          return rect.x * rect.y;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 uv = vLookFacadeLayout.xy;
        float facadeV = uv.y;
        vec2 metreAA = clamp(fwidth(uv), vec2(0.002), vec2(0.18));
        float finish = vLookWallStyle.x;
        float detail = 1.0 - smoothstep(25.0, 115.0, length(vViewPosition));
        float garage = step(vLookDoor.z, -0.5);
        float threshold = mix(0.4, 0.04, garage);
        vec2 doorHalf = vec2(vLookDoor.y, abs(vLookDoor.z)) * 0.5;
        vec2 doorCell = uv - vec2(vLookDoor.x, doorHalf.y + threshold);
        float hasDoor = step(0.5, vLookDoor.y);
        float casing = lookBox(doorCell, doorHalf + vec2(0.06, 0.055), metreAA) * hasDoor;
        float door = lookBox(doorCell, doorHalf, metreAA) * hasDoor;
        float bayWidth = max(vLookFacadeLayout.z, 0.01);
        vec2 cell = vec2(fract(vLookFacadeLayout.x / bayWidth) - 0.5,
          fract(facadeV / ${STOREY_HEIGHT.toFixed(2)}) - 0.52);
        float storey = floor(facadeV / ${STOREY_HEIGHT.toFixed(2)});
        vec2 aa = clamp(fwidth(cell), vec2(0.002), vec2(0.08));
        vec2 glassHalf = vec2(min(0.62 / bayWidth, 0.3), 0.2);
        // A ground-floor window bay whose glass or shutters would touch the door gives way to it.
        float bayCentre = (floor(vLookFacadeLayout.x / bayWidth) + 0.5) * bayWidth;
        float windowReach = glassHalf.x * bayWidth + 0.33;
        float doorBay = hasDoor * (1.0 - step(0.5, storey)) *
          (1.0 - step(doorHalf.x + 0.06 + windowReach, abs(bayCentre - vLookDoor.x)));
        float windowVisible = step(0.0, facadeV) * (1.0 - step(vLookFacadeLayout.w, storey)) *
          step(1.35, vLookFacadeLayout.z) * (1.0 - casing) * (1.0 - doorBay);
        float frame = lookBox(cell, glassHalf + vec2(0.05 / bayWidth, 0.022), aa) * windowVisible;
        float glass = lookBox(cell, glassHalf, aa) * windowVisible;
        float sill = lookBox(cell - vec2(0.0, -glassHalf.y - 0.03), vec2(glassHalf.x + 0.06 / bayWidth, 0.012), aa)
          * windowVisible;
        // A shade line below the lintel gives the window a little depth.
        float reveal = lookBox(cell - vec2(0.0, glassHalf.y - 0.025), vec2(glassHalf.x, 0.025), aa) * glass;
        float shutters = mod(vLookWallStyle.y, 2.0) *
          lookBox(vec2(abs(cell.x) - glassHalf.x - 0.19 / bayWidth, cell.y),
          vec2(0.13 / bayWidth, 0.218), aa) * windowVisible;
        float balcony = step(1.5, vLookWallStyle.y) * step(0.5, storey) * windowVisible;
        float rail = lookBox(cell + vec2(0.0, 0.18), vec2(0.94 / bayWidth, 0.014), aa) * balcony;
        float baluster = lookBox(cell + vec2(0.0, 0.26), vec2(0.94 / bayWidth, 0.08), aa) *
          (1.0 - smoothstep(0.014, 0.014 + metreAA.x, abs(mod(cell.x * bayWidth, 0.16) - 0.08))) * balcony;
        float ledge = lookBox(cell + vec2(0.0, 0.35), vec2(1.0 / bayWidth, 0.021), aa) * balcony;
        vec3 wall = vLookFacadeColor;
        ${
          plaster
            ? `float grain = lookGrain(texture2D(lookPlaster, uv / 2.2).rgb);
        if (finish < 0.5) wall *= mix(1.0, 0.86 + grain * 0.32, detail);`
            : ""
        }
        if (finish > 0.5 && finish < 2.5) {
          float clinker = step(1.5, finish);
          vec2 brickSize = mix(vec2(0.252, 0.079), vec2(0.224, 0.061), clinker);
          float brick = lookCourse(uv, brickSize, vec2(0.006, 0.005), metreAA);
          vec2 masonry = floor(vec2(uv.x + mod(floor(uv.y / brickSize.y), 2.0) * brickSize.x * 0.5, uv.y) / brickSize);
          float tone = fract(sin(dot(masonry, vec2(127.1, 311.7))) * 43758.5453);
          vec3 mortar = mix(wall * 0.72, vec3(0.34, 0.30, 0.25), 0.60 - 0.24 * clinker);
          wall = mix(wall, mix(mortar, wall * (0.84 + tone * 0.3), brick), detail);
        }
        if (finish > 2.5 && finish < 3.5) {
          float joint = smoothstep(0.009, 0.012 + metreAA.x, abs(mod(uv.x, 0.19) - 0.095));
          float board = 0.91 + 0.16 * fract(sin(floor(uv.x / 0.19) * 157.3) * 473.5);
          float grain = cos(uv.x * 310.0 + cos(uv.y * 13.0) * 0.9) * 0.045;
          wall *= mix(1.0, mix(0.58, board + grain, joint), detail);
        }
        ${
          concrete
            ? `if (finish > 3.5) {
          float aggregate = lookGrain(texture2D(lookConcrete, uv / 2.0).rgb);
          float panel = lookCourse(uv, vec2(2.4, 1.2), vec2(0.008), metreAA);
          wall *= mix(1.0, mix(0.70, 0.78 + aggregate * 0.42, panel), detail);
        }`
            : ""
        }
        // Ground occlusion; the pipeline bakes only the eave term into the vertex colour.
        wall *= 1.0 - 0.35 * exp(-max(facadeV, 0.0) / 1.5);
        vec3 surface = mix(wall, vec3(0.86, 0.85, 0.82), max(frame, sill));
        surface = mix(surface, vec3(0.05, 0.065, 0.08) * (1.0 - 0.5 * reveal), glass);
        float louvres = smoothstep(0.009, 0.012 + metreAA.y, abs(mod(uv.y, 0.083) - 0.04));
        surface = mix(surface, vec3(0.13, 0.22, 0.155) * mix(0.66, 1.0, louvres), shutters);
        surface = mix(surface, vec3(0.14, 0.13, 0.12), max(rail, baluster));
        surface = mix(surface, vec3(0.46, 0.43, 0.39), ledge);
        surface = mix(surface, vec3(0.63, 0.57, 0.48), casing);
        float panel = lookBox(doorCell, doorHalf - vec2(0.095, 0.11), metreAA);
        float doorRebate = lookBox(doorCell, doorHalf - vec2(0.075, 0.09), metreAA) - panel;
        vec3 timber = mix(vec3(0.115, 0.068, 0.039), vec3(0.22, 0.119, 0.055), panel);
        float slat = smoothstep(0.009, 0.013 + metreAA.y, abs(mod(uv.y, 0.27) - 0.135));
        vec3 roller = vec3(0.19, 0.21, 0.23) * mix(0.56, 1.0, slat);
        float handle = lookBox(doorCell - vec2(0.31, 0.0), vec2(0.075, 0.023), metreAA);
        vec3 leaf = mix(timber * (1.0 - doorRebate * 0.5), roller, garage);
        surface = mix(surface, mix(leaf, vec3(0.56, 0.42, 0.18), handle * (1.0 - garage)), door);
        float stepFace = lookBox(uv - vec2(vLookDoor.x, 0.31), vec2(doorHalf.x + 0.12, 0.09), metreAA)
          * hasDoor * (1.0 - garage);
        vec3 stone = vec3(0.42, 0.38, 0.32);
        ${paving ? "stone *= 0.75 + lookGrain(texture2D(lookPaving, uv).rgb) * 0.6;" : ""}
        surface = mix(surface, stone, stepFace);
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
        `#include <common>
        attribute float lookRoofStyle;
        varying float vLookRoofStyle;
        varying vec3 vLookRoofPosition;
        varying vec3 vLookRoofNormal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLookRoofStyle = lookRoofStyle;
        vLookRoofPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        vLookRoofNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vLookRoofPosition;
        varying vec3 vLookRoofNormal;
        varying float vLookRoofStyle;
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
        float slate = step(0.5, vLookRoofStyle) * (1.0 - step(1.5, vLookRoofStyle));
        float metal = step(1.5, vLookRoofStyle);
        vec2 roofAA = clamp(fwidth(roofUv), vec2(0.002), vec2(0.25));
        float slateRow = floor(roofUv.y / 0.25);
        vec2 slateCell = abs(mod(roofUv + vec2(mod(slateRow, 2.0) * 0.16, 0.0), vec2(0.32, 0.25))
          - vec2(0.16, 0.125));
        float slateJoint = max(smoothstep(0.150 - roofAA.x, 0.16, slateCell.x),
          smoothstep(0.118 - roofAA.y, 0.125, slateCell.y));
        float seam = 1.0 - smoothstep(0.008, 0.009 + roofAA.x, abs(mod(roofUv.x, 0.54) - 0.27));
        float trim = 0.0;
        #ifdef USE_COLOR_ALPHA
          trim = 1.0 - step(253.5 / 255.0, vColor.a);
        #endif
        float finishFade = (1.0 - smoothstep(32.0, 100.0, length(vViewPosition))) * max(0.25, pitched);
        roofDetail = mix(roofDetail, -slateJoint * 0.26 * finishFade, slate);
        roofDetail = mix(roofDetail, seam * 0.24 * finishFade, metal);
        diffuseColor.rgb *= mix(clamp(1.0 + roofDetail, 0.5, 1.5), 1.0, trim);`,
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
