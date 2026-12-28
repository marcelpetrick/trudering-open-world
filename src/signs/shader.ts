// SPDX-License-Identifier: GPL-3.0-or-later
// The street-sign plate shader edit: plain string work on the three.js standard shaders, so it
// runs without a GPU. src/signs/index.ts applies it in the plate material's onBeforeCompile.
import { unlit } from "../look/light";

// The plate slab: each vertex is its corner (plateAnchor) times the plate size plus its offset,
// so the 25 mm corners keep their shape on every plate. The back (platePart 1) and the edge (2) are
// bare aluminium: a street has a plate on each side of the pole, 10 cm apart, and with a name on the
// back too, both read at once from the side, as if they stood inside each other.
const PLATE_VERTEX_HEAD = `attribute vec2 plateAnchor;
attribute float platePart;
attribute vec2 plateSize;
attribute vec4 plateUv;
varying float vPlateEdge;
`;
const PLATE_UV = `vec2 platePoint = plateAnchor * plateSize + position.xy;
vec2 plateFace = platePoint / plateSize + 0.5;
vMapUv = plateUv.xy + plateFace * plateUv.zw;
vPlateEdge = step(0.5, platePart);`;
const PLATE_EDGE = `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.57, 0.6), vPlateEdge);`;
const PLATE_FINISH = `roughnessFactor = mix(roughnessFactor, 0.3, vPlateEdge);
metalnessFactor = mix(metalnessFactor, 0.6, vPlateEdge);`;
// Retroreflective sheeting: the face stays bright also in the shade, and dims at night (REQ-075).
const PLATE_GLOW = `totalEmissiveRadiance += diffuseColor.rgb * 0.22 * unlit * (1.0 - vPlateEdge);`;

/** Inserts code after (or in place of) a three.js shader chunk; throws when the chunk is gone. */
export function injectChunk(source: string, chunk: string, code: string, replace = false): string {
  const include = `#include <${chunk}>`;
  if (!source.includes(include)) throw new Error(`Street signs: shader chunk ${chunk} is missing.`);
  return source.replace(include, replace ? code : `${include}\n${code}`);
}

/** Turns the standard material's shaders into the plate shaders, in place. */
export function patchPlateShader(shader: {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, unknown>;
}): void {
  shader.uniforms.unlit = unlit;
  let vertex = PLATE_VERTEX_HEAD + shader.vertexShader;
  vertex = injectChunk(vertex, "uv_vertex", PLATE_UV, true);
  shader.vertexShader = injectChunk(vertex, "begin_vertex", "transformed.xy = platePoint;");
  let fragment = "uniform float unlit;\nvarying float vPlateEdge;\n" + shader.fragmentShader;
  fragment = injectChunk(fragment, "map_fragment", PLATE_EDGE);
  fragment = injectChunk(fragment, "metalnessmap_fragment", PLATE_FINISH);
  shader.fragmentShader = injectChunk(fragment, "emissivemap_fragment", PLATE_GLOW);
}
