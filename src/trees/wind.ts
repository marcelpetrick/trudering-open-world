// SPDX-License-Identifier: GPL-3.0-or-later
import type { Material } from "three";

const time = { value: 0 };
export const maxTreeSway = 0.023;

/** Set the wind clock for all tree batches, in seconds. */
export function update(seconds: number): void {
  time.value = seconds;
}

export const swayTreeVertices: Material["onBeforeCompile"] = (shader) => {
  shader.uniforms.treeTime = time;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float treeTime;")
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float treePhase = dot(instanceMatrix[3].xz, vec2(0.093, 0.137));
      float treeBend = sin(1.35 * treeTime + treePhase + position.y * 1.1)
        * position.y * position.y;
      transformed.xz += treeBend * vec2(0.020, 0.009);`,
    );
};
