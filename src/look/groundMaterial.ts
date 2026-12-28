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
import { createGroundPattern } from "./groundPattern";
import { plainBatching } from "./plainBatching";

/** The mask covers the world bounds, north at the top; 1 grass, 2 forest, 3 paved. */
export interface GroundDetail {
  mask: Texture;
  bounds: WorldBounds;
  /** The photo of the whole world. It has no edges between tiles, so it gives the soft colour. */
  overview: Texture;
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

/** One pattern for all pieces of the ground. */
let pattern: Texture | undefined;

/** Replaces the anchor or throws, so a three.js update that moves an anchor fails the tests. */
function inject(source: string, anchor: string, code: string): string {
  if (!source.includes(anchor)) throw new Error(`Shader anchor ${anchor} not found.`);
  return source.replace(anchor, () => code);
}

const DETAIL_PARS = /* glsl */ `
uniform sampler2D lookLandClass;
uniform sampler2D lookOverview;
uniform sampler2D lookPattern;
uniform sampler2D lookGrass;
uniform sampler2D lookForestFloor;
uniform sampler2D lookAsphalt;
uniform vec4 lookMaskRect;
const vec3 lookLuma = vec3(0.2126, 0.7152, 0.0722);

float lookHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// The photo is too bright for the sun of the game and has dark, blue shadows of its own. The
// curve keeps the middle, lifts the shadows and bends all that is brighter than dry grass.
vec3 lookTone(vec3 photo) {
  float luma = dot(photo, lookLuma);
  float shade = 1.0 - smoothstep(0.03, 0.2, luma);
  vec3 tone = photo * mix(vec3(1.03, 1.0, 0.92), vec3(1.24, 1.10, 0.65), shade);
  tone += shade * vec3(0.04, 0.036, 0.026);
  float level = dot(tone, lookLuma);
  float bent = level < 0.15 ? level : 0.15 + 0.14 * (1.0 - exp((0.15 - level) / 0.14));
  return tone * (bent / max(level, 0.001));
}

// How green a colour of the photo is: 0 for stone and soil, 1 for a lawn.
float lookGreen(vec3 photo) {
  return (2.0 * photo.g - photo.r - photo.b) / (photo.r + photo.g + photo.b + 0.01);
}

// Light and dark of a texture around 1, from two sizes that are turned to each other.
vec3 lookDetail(sampler2D tex, vec2 a, vec2 b, vec4 gradA, vec4 gradB) {
  vec3 mean = textureLod(tex, vec2(0.5), 12.0).rgb;
  vec3 near = textureGrad(tex, a, gradA.xy, gradA.zw).rgb;
  vec3 far = textureGrad(tex, b, gradB.xy, gradB.zw).rgb;
  return mix(near, far, 0.4) / max(mean, vec3(0.02));
}`;

const DETAIL_MAP = /* glsl */ `
vec3 lookPhoto = diffuseColor.rgb;
float away = distance(lookGroundPosition, cameraPosition);
// One plain read is enough for wide soft patches; the size of the copy follows the distance.
float patches = textureLod(lookPattern, lookPlace / 97.0, max(2.0, log2(away / 19.0))).b;
float lookLawn = smoothstep(0.05, 0.16, lookGreen(lookPhoto));
vec3 ground = lookTone(lookPhoto);
// Dry grass of the photo gets greener at every distance, so a lawn keeps its colour from the air.
ground *= mix(vec3(1.0), vec3(0.78, 1.04, 0.66), lookLawn);
ground *= 0.88 + 0.24 * patches;
vec4 stepA = vec4(dFdx(lookPlace), dFdy(lookPlace));
float fade = 1.0 - smoothstep(30.0, 110.0, away);
if (fade > 0.0) {
  mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
  vec2 turned = turn * lookPlace;
  vec4 stepB = vec4(turn * stepA.xy, turn * stepA.zw);
  // Stones and tufts are an even grey from 70 m on.
  vec4 shapes = vec4(0.5);
  if (away < 70.0) {
    shapes = mix(0.55 * textureGrad(lookPattern, lookPlace / 2.3, stepA.xy / 2.3, stepA.zw / 2.3)
      + 0.45 * textureGrad(lookPattern, turned / 3.7, stepB.xy / 3.7, stepB.zw / 3.7),
      shapes, smoothstep(45.0, 70.0, away));
  }

  // The photo within about 2 m, without its own small shadows, cars and people.
  vec2 wideUv = (lookPlace - lookMaskRect.xy) / lookMaskRect.zw;
  wideUv.y = 1.0 - wideUv.y;
  vec2 metre = vec2(textureSize(lookOverview, 0)) / lookMaskRect.zw;
  vec3 soft = textureLod(lookOverview, wideUv, log2(2.2 * metre.x)).rgb;
  float level = dot(soft, lookLuma);

  // Land class weights from the four nearest mask texels (1 m), so class edges blend.
  vec2 jitter = (shapes.ga - 0.5) * 1.6;
  vec2 maskSize = vec2(textureSize(lookLandClass, 0));
  vec2 texel = (lookPlace + jitter - lookMaskRect.xy) * maskSize / lookMaskRect.zw - 0.5;
  vec2 cell = floor(texel);
  vec2 inCell = texel - cell;
  vec4 weight = vec4(0.0);
  for (int corner = 0; corner < 4; corner++) {
    vec2 offset = vec2(float(corner & 1), float(corner >> 1));
    ivec2 at = clamp(ivec2(cell + offset), ivec2(0), ivec2(maskSize) - 1);
    float kind = floor(texelFetch(lookLandClass, at, 0).r * 255.0 + 0.5);
    vec2 share = mix(1.0 - inCell, inCell, offset);
    weight += share.x * share.y * vec4(kind == 1.0, kind == 2.0, kind == 3.0, kind == 0.0);
  }

  // Land without a class (the gardens) shows what the photo tells: lawn, soil, gravel, paving.
  // The tufts and stones push the edge to and fro, so the parts grow into each other.
  float rough = (shapes.g - 0.5) * 0.09 + (patches - 0.5) * 0.05;
  float green = smoothstep(0.045, 0.105, mix(lookGreen(soft), lookGreen(lookPhoto), 0.35) + rough);
  // In the dark shadows of the photo no colour is left: they lie on lawns more than elsewhere.
  green = max(green, 1.0 - smoothstep(0.03, 0.09, level + 0.5 * rough));
  float warmth = (soft.r - soft.b) / (level + 0.02);
  float earth = (1.0 - green) * smoothstep(0.35, 0.65, warmth + 2.0 * rough);
  float bright = smoothstep(0.27, 0.31, level + 0.6 * rough);
  float hard = 1.0 - green - earth;
  float cover = weight.x * mix(0.75, 1.0, green);
  float grassShare = cover + weight.w * green;
  float leafShare = weight.y;
  float earthShare = weight.w * earth + weight.x - cover;
  float gravelShare = weight.w * hard * (1.0 - bright);
  float pavingShare = weight.w * hard * bright + weight.z * bright;
  float asphaltShare = weight.z * (1.0 - bright);
  float unknown = 1.0 - dot(weight, vec4(1.0));

  // The photo gives a little of its brightness and hue; the parts have their own colour.
  float lit = clamp(dot(ground, lookLuma) / 0.15, 0.6, 1.5);
  vec2 uvA = lookPlace / 2.7;
  vec2 uvB = turned / 6.6;
  vec3 near = unknown * ground;
  if (grassShare > 0.004) {
    vec3 blades = lookDetail(lookGrass, uvA, uvB, stepA / 2.7, stepB / 6.6);
    blades = mix(vec3(dot(blades, vec3(0.3333))), blades, 0.35);
    float dry = clamp(smoothstep(0.25, 0.6, warmth) * 0.6 + (patches - 0.5) * 0.7, 0.0, 1.0);
    vec3 lawn = mix(vec3(0.112, 0.178, 0.048), vec3(0.205, 0.205, 0.082), dry);
    near += grassShare * lawn * blades * (0.62 + 0.76 * shapes.g) * mix(1.0, lit, 0.35);
  }
  if (leafShare > 0.004) {
    vec3 leaves = lookDetail(lookForestFloor, uvA, uvB, stepA / 2.7, stepB / 6.6);
    near += leafShare * vec3(0.235, 0.158, 0.086) * leaves * (0.75 + 0.5 * shapes.a) * (0.8 + 0.4 * patches);
  }
  if (asphaltShare + pavingShare > 0.004) {
    vec3 grain = lookDetail(lookAsphalt, uvA, uvB, stepA / 2.7, stepB / 6.6);
    // The cracks of the picture come back every few metres, so they stay faint.
    grain = clamp(grain, 0.72, 1.5);
    near += asphaltShare * vec3(0.125, 0.122, 0.112) * grain * mix(1.0, lit, 0.4);
    vec2 pavers = uvB * vec2(12.0, 22.0);
    vec2 pixel = (abs(stepB.xy) + abs(stepB.zw)) * vec2(12.0, 22.0) / 6.6;
    pavers.x += 0.5 * mod(floor(pavers.y), 2.0);
    vec2 seam = 0.5 - abs(fract(pavers) - 0.5);
    vec2 inset = smoothstep(vec2(0.015), vec2(0.04) + pixel, seam);
    float block = mix(0.65, 0.88 + 0.25 * lookHash(floor(pavers)), inset.x * inset.y);
    block = mix(block, 0.96, smoothstep(0.1, 0.45, max(pixel.x, pixel.y)));
    near += pavingShare * vec3(0.262, 0.236, 0.2) * block * mix(vec3(1.0), grain, 0.35);
  }
  near += gravelShare * vec3(0.225, 0.205, 0.172) * (0.5 + shapes.r) * mix(1.0, lit, 0.3);
  near += earthShare * vec3(0.158, 0.112, 0.07) * (0.55 + 0.9 * shapes.a) * mix(1.0, lit, 0.3);
  ground = mix(ground, near, fade);
}
diffuseColor.rgb = ground;`;

/**
 * Ground material for one orthophoto. The photo is placed by world X/Z (rect), so the same
 * shader serves the overview and each 0.4 m tile. With detail, the ground near the camera is made
 * of parts: grass, forest floor, soil, gravel, paving and asphalt. The land-class mask and the
 * colour of the photo choose the part; the photo itself fades out (REQ-079).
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
      pattern ??= createGroundPattern(2);
      Object.assign(shader.uniforms, {
        lookLandClass: { value: detail.mask },
        lookOverview: { value: detail.overview },
        lookPattern: { value: pattern },
        lookGrass: { value: detail.grass },
        lookForestFloor: { value: detail.forestFloor },
        lookAsphalt: { value: detail.asphalt },
        lookMaskRect: { value: imageRect(detail.bounds) },
      });
    }
    let { vertexShader, fragmentShader } = shader;
    vertexShader = inject(
      vertexShader,
      "#include <common>",
      "#include <common>\nvarying vec3 lookGroundPosition;",
    );
    shader.vertexShader = inject(
      vertexShader,
      "#include <begin_vertex>",
      "#include <begin_vertex>\nlookGroundPosition = (modelMatrix * vec4(position, 1.0)).xyz;",
    );
    fragmentShader = inject(
      fragmentShader,
      "#include <common>",
      `#include <common>
varying vec3 lookGroundPosition;
uniform vec4 lookOrthoRect;
${detail ? DETAIL_PARS : ""}`,
    );
    shader.fragmentShader = inject(
      fragmentShader,
      "#include <map_fragment>",
      `vec2 lookPlace = lookGroundPosition.xz;
vec2 lookOrthoUv = vec2((lookPlace.x - lookOrthoRect.x) / lookOrthoRect.z,
  1.0 - (lookPlace.y - lookOrthoRect.y) / lookOrthoRect.w);
diffuseColor *= texture2D(map, lookOrthoUv);
${detail ? DETAIL_MAP : ""}`,
    );
  };
  return material;
}
