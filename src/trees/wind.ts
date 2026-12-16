// SPDX-License-Identifier: GPL-3.0-or-later
import type { Material } from "three";

const time = { value: 0 };

/** Set the wind clock for all tree batches, in seconds. */
export function update(seconds: number): void {
  time.value = seconds;
}

/**
 * Wind: the whole tree bends with its height (squared), and the tips of leaf cards
 * (treeLeaf 1) flutter a little faster along their normal. Shared by the tree and shadow
 * shaders, so shadows move with the leaves.
 */
export const swayTreeVertices: Material["onBeforeCompile"] = (shader) => {
  shader.uniforms.treeTime = time;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      "#include <common>\nuniform float treeTime;\nattribute float treeLeaf;",
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float treePhase = dot(instanceMatrix[3].xz, vec2(0.093, 0.137));
      float treeBend = sin(1.35 * treeTime + treePhase + position.y * 1.1)
        * position.y * position.y;
      transformed.xz += treeBend * vec2(0.020, 0.009);
      float treeFlutter = max(treeLeaf * 2.0 - 1.0, 0.0);
      transformed += normal * treeFlutter * 0.004
        * sin(7.3 * treeTime + treePhase * 5.0 + dot(position, vec3(31.0, 17.0, 23.0)));`,
    );
};
