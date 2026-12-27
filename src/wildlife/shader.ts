// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: the shader of the wild animals. It turns the legs, the tail, the neck, the head and the ears
 * by the angles of poses.ts, and folds the animal that this one is not to a point.
 */
import type { WebGLProgramParametersWithUniforms } from "three";
import { JOINT, PIVOTS } from "./shape";

const vec2 = (place: readonly number[]) =>
  `vec2(${place.map((value) => value.toFixed(4)).join(", ")})`;
const from = (joint: number) => (joint - 0.5).toFixed(1);

const POSE = /* glsl */ `
attribute float beast;
attribute float joint;
attribute vec3 pivot;
attribute float beastKind;
attribute vec4 beastLegs;
attribute vec4 beastHead;
vec2 animalTurn(vec2 v, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
}
void animalPose(inout vec3 p, inout vec3 n) {
  if (abs(beast - beastKind) > 0.5) { p = vec3(0.0); return; }
  if (joint < ${from(JOINT.frontLeft)}) return;
  if (joint < ${from(JOINT.neck)}) {
    float angle = joint < ${from(JOINT.tail)} ? beastLegs[int(joint) - 1] : beastHead.w;
    p.yz = animalTurn(p.yz - pivot.yz, angle) + pivot.yz;
    n.yz = animalTurn(n.yz, angle);
    return;
  }
  if (joint > ${from(JOINT.ear)}) {
    float angle = beastHead.z * sign(pivot.x);
    p.xy = animalTurn(p.xy - pivot.xy, angle) + pivot.xy;
    n.xy = animalTurn(n.xy, angle);
  }
  if (joint > ${from(JOINT.head)}) {
    vec2 head = beast < 0.5 ? ${vec2(PIVOTS.fawn.head)} : ${vec2(PIVOTS.wolf.head)};
    p.yz = animalTurn(p.yz - head, beastHead.y) + head;
    n.yz = animalTurn(n.yz, beastHead.y);
  }
  vec2 neck = beast < 0.5 ? ${vec2(PIVOTS.fawn.neck)} : ${vec2(PIVOTS.wolf.neck)};
  p.yz = animalTurn(p.yz - neck, beastHead.x) + neck;
  n.yz = animalTurn(n.yz, beastHead.x);
}
`;

/** Puts the pose into the standard shader. */
export function patchAnimalShader(
  shader: Pick<WebGLProgramParametersWithUniforms, "vertexShader">,
): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${POSE}`)
    .replace(
      "#include <beginnormal_vertex>",
      "vec3 animalPlace = position;\nvec3 objectNormal = normal;\nanimalPose(animalPlace, objectNormal);",
    )
    .replace("#include <begin_vertex>", "vec3 transformed = animalPlace;");
}
