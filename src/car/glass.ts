// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: glass is clear from the front and a mirror at a flat angle.
import type { MeshPhysicalMaterial } from "three";

/** How much a pane covers what is behind it when one looks along it. */
const FLAT = 0.92;

const LIGHT = "#include <lights_fragment_end>";
/**
 * The angle to the eye alone decides: no further look into a map. The picture gets the pane times
 * its opacity, and a mirror on clear glass is as bright as on dark glass, so that is taken out.
 */
const COVER = `
float glassEdge = 1.0 - abs( dot( geometryViewDir, geometryNormal ) );
diffuseColor.a = mix( diffuseColor.a, ${FLAT}, glassEdge * glassEdge );
clearcoatSpecularIndirect /= max( diffuseColor.a, 0.2 );
`;

/** Lets the sky and the street in a pane cover what is behind it, more at flat angles. */
export function mirrorAtFlatAngles(glass: MeshPhysicalMaterial) {
  glass.onBeforeCompile = (shader) => {
    if (!shader.fragmentShader.includes(LIGHT)) throw new Error("The glass shader has changed.");
    shader.fragmentShader = shader.fragmentShader.replace(LIGHT, LIGHT + COVER);
  };
  glass.customProgramCacheKey = () => "glass";
}
