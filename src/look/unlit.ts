// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: no light falls on signs, marks, smoke and steam, so they would glow at night. All of them
 * follow the one shared number `unlit` of the light (light.ts); by day it is 1 and changes nothing.
 */
import type { BufferGeometry, Color, Material, Mesh } from "three";
import { unlit } from "./light";

/** Has this thing follow the light. Its material must be its own, with a colour. */
export function dimWithLight<Look extends Material & Coloured>(
  mesh: Mesh<BufferGeometry, Look>,
): Mesh<BufferGeometry, Look> {
  const { color } = mesh.material;
  const day = color.clone();
  mesh.onBeforeRender = () => {
    color.copy(day).multiplyScalar(unlit.value);
  };
  return mesh;
}
interface Coloured {
  readonly color: Color;
}

/** The uniform that DIM_SMOKE reads. */
export const smokeUniforms = { unlit };
/**
 * For the shader of the points of smoke, after `vTint = tint;`: these write the colours of the screen,
 * so the number goes through the curve of the screen. A flame has no cover (alpha 0) and stays bright.
 */
export const DIM_SMOKE = "if (tint.a > 0.0) vTint.rgb *= pow(unlit, 0.4545);";
