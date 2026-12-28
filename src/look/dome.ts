// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: a sky around the camera: what the skies of the day and of the night have in common. */
import {
  BackSide,
  BoxGeometry,
  Color,
  Mesh,
  SRGBColorSpace,
  ShaderMaterial,
  type IUniform,
} from "three";

const VERTEX = `
varying vec3 vWay;
void main() {
	vWay = position;
	gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
	gl_Position.z = gl_Position.w;
}`;

/** Drawn after everything solid: the depth test then skips every pixel that is covered already. */
export const LAST = 1000;

/** The shader of the sky gets the direction of the view as `vWay`; its length is not 1. */
export function createDome(
  name: string,
  fragmentShader: string,
  uniforms: Record<string, IUniform>,
) {
  const material = new ShaderMaterial({
    ...{ name, uniforms, vertexShader: VERTEX, fragmentShader },
    ...{ side: BackSide, depthWrite: false },
  });
  const dome = new Mesh(new BoxGeometry(2, 2, 2), material);
  dome.name = name;
  dome.frustumCulled = false;
  dome.renderOrder = LAST;
  return dome;
}

/** A colour as the screen has it: three.js mixes the haze in at the very end, and so do the domes. */
export function onScreen(colour: Color): Color {
  const shown = new Color();
  colour.getRGB(shown, SRGBColorSpace);
  return shown;
}

/** The end of the shader of a sky: down to the horizon it goes over into the haze. */
export const INTO_HAZE = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
gl_FragColor.rgb = mix( skyHorizon, gl_FragColor.rgb, smoothstep( 0.0, 0.16, way.y ) );`;
