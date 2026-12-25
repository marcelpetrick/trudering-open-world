// SPDX-License-Identifier: GPL-3.0-or-later
// needs a GPU: grades and blends ground textures inside a WebGL fragment shader.
import {
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  NearestFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  SRGBColorSpace,
  Vector4,
  type Texture,
} from "three";
import type { WorldBounds } from "../game/worldArea";
import { plainBatching } from "./plainBatching";

/** The mask covers the world bounds, north at the top; 1 grass, 2 forest, 3 paved. */
export interface GroundDetail {
  mask: Texture;
  bounds: WorldBounds;
  grass: Texture;
  forestFloor: Texture;
  asphalt: Texture;
}

export interface GroundOptions {
  anisotropy?: number;
  detail?: GroundDetail | undefined;
}

function imageRect({ xMin, zMin, xMax, zMax }: WorldBounds) {
  return new Vector4(xMin, zMin, xMax - xMin, zMax - zMin);
}

/** Sets a repeating, mipmapped colour texture once (shared detail textures). */
export function repeatingColor(texture: Texture, anisotropy: number) {
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.needsUpdate = true;
}

/** Prepares the land-class mask: exact class values, no filtering, row 0 in the north. */
export function prepareMask(mask: Texture) {
  mask.flipY = false;
  mask.colorSpace = NoColorSpace;
  // One byte per place on the graphics card in place of four: 15 MB, not 61.
  mask.format = RedFormat;
  mask.minFilter = NearestFilter;
  mask.magFilter = NearestFilter;
  mask.generateMipmaps = false;
  mask.needsUpdate = true;
}

const NOISE = `
float lookHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float lookNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(lookHash(i), lookHash(i + vec2(1.0, 0.0)), u.x),
    mix(lookHash(i + vec2(0.0, 1.0)), lookHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

/**
 * Ground material for one orthophoto. The photo is placed by world X/Z (rect), so the same
 * shader serves the overview and each 0.4 m tile. With detail, the land-class mask picks a
 * CC0 texture near the camera; its colour relative to its own mean modulates the photo. Two
 * texture scales and a slow noise hide the tiling.
 */
export function createGroundMaterial(
  photo: Texture,
  rect: WorldBounds,
  options: GroundOptions = {},
) {
  const anisotropy = options.anisotropy ?? 8;
  photo.anisotropy = anisotropy;
  photo.colorSpace = SRGBColorSpace;
  photo.generateMipmaps = true;
  photo.minFilter = LinearMipmapLinearFilter;
  photo.needsUpdate = true;
  const material = new MeshStandardMaterial({ map: photo, roughness: 1 });
  const detail = options.detail;
  const orthoRect = imageRect(rect);

  material.customProgramCacheKey = () => (detail ? "look-ground-detail" : "look-ground");
  material.onBeforeCompile = (shader) => {
    plainBatching(shader);
    shader.uniforms.lookOrthoRect = { value: orthoRect };
    if (detail) {
      Object.assign(shader.uniforms, {
        lookLandClass: { value: detail.mask },
        lookGrass: { value: detail.grass },
        lookForestFloor: { value: detail.forestFloor },
        lookAsphalt: { value: detail.asphalt },
        lookMaskRect: { value: imageRect(detail.bounds) },
      });
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 lookGroundPosition;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nlookGroundPosition = (modelMatrix * vec4(position, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 lookGroundPosition;
        uniform vec4 lookOrthoRect;
        ${detail ? NOISE : ""}
        ${
          detail
            ? `uniform sampler2D lookLandClass;
        uniform sampler2D lookGrass;
        uniform sampler2D lookForestFloor;
        uniform sampler2D lookAsphalt;
        uniform vec4 lookMaskRect;

        vec3 lookDetail(sampler2D tex, vec2 a, vec2 b, vec4 gradA, vec4 gradB) {
          vec3 mean = textureLod(tex, vec2(0.5), 12.0).rgb;
          vec3 near = textureGrad(tex, a, gradA.xy, gradA.zw).rgb;
          vec3 far = textureGrad(tex, b, gradB.xy, gradB.zw).rgb;
          return mix(near, far, 0.4) / max(mean, vec3(0.02));
        }`
            : ""
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 lookPlace = lookGroundPosition.xz;
        vec2 lookOrthoUv = vec2((lookPlace.x - lookOrthoRect.x) / lookOrthoRect.z,
          1.0 - (lookPlace.y - lookOrthoRect.y) / lookOrthoRect.w);
        diffuseColor *= texture2D(map, lookOrthoUv);
        ${
          detail
            ? `
        // The photo's own shadows are sky-lit blue; the scene adds sky light again, so warm
        // the dark parts and keep the bright parts' colour.
        float orthoLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float orthoShade = 1.0 - smoothstep(0.03, 0.2, orthoLuma);
        diffuseColor.rgb *= mix(vec3(1.03, 1.0, 0.92), vec3(1.24, 1.10, 0.65), orthoShade);
        // The scene draws its own sun shadows: lift the photo's near-black shadows.
        diffuseColor.rgb += orthoShade * vec3(0.04, 0.036, 0.026);
        diffuseColor.rgb = clamp(mix(vec3(orthoLuma), diffuseColor.rgb, 1.05), 0.0, 1.0);
        float lookMacro = lookNoise(lookPlace / 41.0) * 0.6 + lookNoise(lookPlace / 13.0) * 0.4;
        diffuseColor.rgb *= 0.9 + 0.2 * lookMacro;
        vec2 detailA = lookPlace / 2.7;
        vec2 detailB = mat2(0.8, -0.6, 0.6, 0.8) * lookPlace / 6.6;
        vec4 detailGrad = vec4(dFdx(detailA), dFdy(detailA));
        vec4 rotatedGrad = vec4(dFdx(detailB), dFdy(detailB));
        vec2 pavers = detailB * vec2(12.0, 22.0);
        vec2 paverFootprint = fwidth(pavers);
        float distanceFromEye = distance(lookGroundPosition, cameraPosition);
        float detailFade = 1.0 - smoothstep(45.0, 150.0, distanceFromEye);
        if (detailFade > 0.0) {
          // Land class weights from the four nearest mask texels (1 m), so class edges blend.
          vec2 jitter = (vec2(lookNoise(lookPlace * 0.9), lookNoise(lookPlace * 0.9 + 17.0)) - 0.5) * 1.2;
          vec2 maskSize = vec2(textureSize(lookLandClass, 0));
          vec2 texel = (lookPlace + jitter - lookMaskRect.xy) * maskSize / lookMaskRect.zw - 0.5;
          vec2 cellBase = floor(texel);
          vec2 cellFraction = texel - cellBase;
          vec4 weight = vec4(0.0);
          for (int corner = 0; corner < 4; corner++) {
            vec2 offset = vec2(float(corner & 1), float(corner >> 1));
            ivec2 at = clamp(ivec2(cellBase + offset), ivec2(0), ivec2(maskSize) - 1);
            float kind = floor(texelFetch(lookLandClass, at, 0).r * 255.0 + 0.5);
            vec2 share = mix(1.0 - cellFraction, cellFraction, offset);
            weight += share.x * share.y * vec4(kind == 1.0, kind == 2.0, kind == 3.0, kind == 0.0);
          }
          float green = smoothstep(-0.005, 0.025, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
          vec3 grass = lookDetail(lookGrass, detailA, detailB, detailGrad, rotatedGrad);
          vec3 floorLeaves = lookDetail(lookForestFloor, detailA, detailB, detailGrad, rotatedGrad);
          vec3 asphalt = lookDetail(lookAsphalt, detailA, detailB, detailGrad, rotatedGrad);
          vec3 ratio = weight.x * grass + weight.y * floorLeaves + weight.z * asphalt +
            weight.w * mix(mix(vec3(1.0), floorLeaves, 0.45), grass, green) +
            (1.0 - dot(weight, vec4(1.0))) * vec3(1.0);
          ratio = clamp(ratio, 0.35, 1.9);
          ratio = mix(vec3(dot(ratio, vec3(0.3333))), ratio, 0.55);
          diffuseColor.rgb *= mix(vec3(1.0), ratio, detailFade);
          // Near the camera the 0.4 m photo is soft and shows tree tops and parked cars:
          // replace it with the texture's own colour on grass, forest and paved land.
          float near = 1.0 - smoothstep(25.0, 80.0, distanceFromEye);
          vec3 grassColor = textureLod(lookGrass, vec2(0.5), 12.0).rgb * grass * vec3(1.1, 1.2, 0.85);
          vec3 floorColor = textureLod(lookForestFloor, vec2(0.5), 12.0).rgb * floorLeaves * vec3(1.1, 0.94, 0.8);
          vec3 asphaltColor = textureLod(lookAsphalt, vec2(0.5), 12.0).rgb * asphalt;
          // Class 3 combines every hard surface. Bright paved margins suggest paving blocks.
          float paving = smoothstep(0.19, 0.32, orthoLuma) * (1.0 - green) *
            (1.0 - smoothstep(0.6, 1.0, weight.z));
          pavers.x += 0.5 * mod(floor(pavers.y), 2.0);
          vec2 seam = 0.5 - abs(fract(pavers) - 0.5);
          vec2 inset = smoothstep(vec2(0.015), vec2(0.04) + paverFootprint, seam);
          float block = mix(0.65, 0.88 + 0.25 * lookHash(floor(pavers)), inset.x * inset.y);
          block = mix(block, 0.96, smoothstep(0.1, 0.45, max(paverFootprint.x, paverFootprint.y)));
          vec3 pavingColor = vec3(0.27, 0.235, 0.19) * block * mix(vec3(1.0), asphalt, 0.22);
          diffuseColor.rgb = mix(diffuseColor.rgb, grassColor, (weight.x * 0.82 + weight.w * green * 0.65) * near);
          diffuseColor.rgb = mix(diffuseColor.rgb, floorColor, weight.y * 0.88 * detailFade);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(asphaltColor, pavingColor, paving), weight.z * 0.9 * near);
        }`
            : ""
        }`,
      );
  };
  return material;
}
