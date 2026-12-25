// SPDX-License-Identifier: GPL-3.0-or-later
// The shader part of ranges.ts. The road worker reads the road materials, so nothing here may
// import Three.js.

const PARTS = "#include <batching_pars_vertex>";
const MATRIX = "#include <batching_vertex>";

/** The ranges never move, so the shader needs no matrix per part. Other meshes stay as they are. */
export function plainBatching(shader: { vertexShader: string }): void {
  for (const step of [PARTS, MATRIX]) {
    if (!shader.vertexShader.includes(step)) throw new Error(`Shader step ${step} not found.`);
  }
  shader.vertexShader = shader.vertexShader
    .replace(PARTS, "")
    .replace(MATRIX, "#ifdef USE_BATCHING\nmat4 batchingMatrix = mat4( 1.0 );\n#endif");
}
