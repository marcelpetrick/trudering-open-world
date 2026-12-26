// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the shader of the crows. It opens and beats the wings, turns the head, tips the body,
 * moves the legs and lays the shade on the ground, from a few numbers per crow.
 */
import { DoubleSide, MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from "three";
import { PART, SHOULDER } from "./model";

const glsl = (value: number) => value.toFixed(4);

const POSE = /* glsl */ `
attribute vec2 part;
attribute vec3 folded;
attribute vec3 foldedNormal;
attribute vec4 aWing;
attribute vec4 aBody;
attribute vec2 aStep;
varying float vShade;

void crowTurn(inout vec2 v, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  v = vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}

void crowPose(inout vec3 p, inout vec3 n) {
  vShade = -1.0;
  float id = part.x;
  if (id > ${glsl(PART.shade - 0.5)}) {
    vShade = part.y * clamp(1.0 - aStep.x * 0.5, 0.0, 1.0);
    // Level and under the bird, however it leans: only the heading of the instance stays.
    float size = length(instanceMatrix[2].xyz);
    vec2 ahead = normalize(instanceMatrix[2].xz);
    p = vec3(ahead.y * p.x + ahead.x * p.z, 0.02 - aStep.x, ahead.y * p.z - ahead.x * p.x);
    p = transpose(mat3(instanceMatrix)) * p / size;
    return;
  }
  if (id > ${glsl(PART.leftLeg - 0.5)}) {
    float side = id < ${glsl(PART.leftLeg + 0.5)} ? 1.0 : -1.0;
    float swing = -1.35 * aWing.w + side * aStep.y * (1.0 - aWing.w);
    p.y -= 0.2;
    p.y *= 1.0 - 0.35 * aWing.w;
    crowTurn(p.yz, -swing);
    crowTurn(n.yz, -swing);
    p.y += 0.2;
    return;
  }
  if (id > ${glsl(PART.leftWing - 0.5)}) {
    float side = id < ${glsl(PART.leftWing + 0.5)} ? 1.0 : -1.0;
    float spread = aWing.x;
    float angle = side * (aWing.y + aWing.z * smoothstep(0.25, 1.0, part.y));
    vec3 wide = p - vec3(side * ${glsl(SHOULDER.x)}, ${glsl(SHOULDER.y)}, 0.0);
    crowTurn(wide.xy, angle);
    crowTurn(n.xy, angle);
    wide += vec3(side * ${glsl(SHOULDER.x)}, ${glsl(SHOULDER.y)}, 0.0);
    p = mix(folded, wide, spread);
    n = normalize(mix(foldedNormal, n, spread));
  } else if (id > ${glsl(PART.head - 0.5)}) {
    vec3 neck = vec3(0.0, 0.35, 0.165);
    p -= neck;
    crowTurn(p.yz, aBody.z);
    crowTurn(n.yz, aBody.z);
    crowTurn(p.xz, -aBody.y);
    crowTurn(n.xz, -aBody.y);
    p += neck;
  }
  p.y -= 0.2;
  crowTurn(p.yz, aBody.x);
  crowTurn(n.yz, aBody.x);
  p.y += 0.2;
}
`;

const SHEEN = /* glsl */ `
if (vShade > -0.5) {
  diffuseColor.a = vShade * 0.62;
  outgoingLight = vec3(0.0);
} else {
  float rim = 1.0 - abs(dot(normalize(vViewPosition), normal));
  outgoingLight += (vec3(0.012, 0.02, 0.06) + vec3(0.03, 0.045, 0.11) * rim * rim)
    * dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(5.0));
}
#include <opaque_fragment>
`;

/** Puts the pose and the sheen into the standard shader. */
export function patchCrowShader(
  shader: Pick<WebGLProgramParametersWithUniforms, "vertexShader" | "fragmentShader">,
): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${POSE}`)
    .replace(
      "#include <beginnormal_vertex>",
      "vec3 crowPlace = position;\nvec3 objectNormal = normal;\ncrowPose(crowPlace, objectNormal);",
    )
    .replace("#include <begin_vertex>", "vec3 transformed = crowPlace;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vShade;")
    .replace("#include <opaque_fragment>", SHEEN);
}

export function createCrowMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0,
    side: DoubleSide,
    // Only the shade is see-through. One pass for both sides, so the crows stay one draw call.
    transparent: true,
    forceSinglePass: true,
  });
  material.name = "Crows";
  material.onBeforeCompile = patchCrowShader;
  material.customProgramCacheKey = () => "crows";
  return material;
}
