// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: the sky of the day that the player sees. The start does not wait for this part: it loads
 * beside the world. Without it (REQ-080) the colour of the haze stands behind the houses.
 */
import type { Color, ShaderMaterial, Vector3Like } from "three";
import { SUN_AND_CLOUDS, sunAndClouds } from "./clouds";
import { createDome, INTO_HAZE, LAST, onScreen } from "./dome";
import type { Sky } from "./vendor/skyDome";

const FLAT = `
uniform vec3 skyHorizon;
varying vec3 vWay;
${SUN_AND_CLOUDS}
void main() {
	vec3 way = normalize( vWay );
	vec3 blue = mix( vec3( 0.34, 0.6, 0.95 ), vec3( 0.045, 0.2, 0.62 ), sqrt( max( way.y, 0.0 ) ) );
	gl_FragColor = vec4( withSunAndClouds( blue, way ), 1.0 );${INTO_HAZE}
}`;

/** The sky of the day on low: two colours, the sun and one read of a small picture of clouds. */
export const createFlatSky = (toSun: Vector3Like, haze: Color) =>
  createDome("day sky", FLAT, {
    ...sunAndClouds(toSun, 128),
    skyHorizon: { value: onScreen(haze) },
  });

/** The sky as drawn, in proportion to the light that it gives: a blue one, not a white one. */
const SKY_LEVEL = 0.1;

/** The end of the shader of the three.js Sky; the sun, the clouds and the haze come before it. */
const SKY_OUTPUT = /#include <tonemapping_fragment>\s*#include <colorspace_fragment>/;

/**
 * The sky of the day on high: the three.js Sky that gave the light, now with its sun and clouds. The
 * horizon and the haze have the same colour, also below the far edge of the ground.
 */
export function dressSky(sky: Sky, toSun: Vector3Like, haze: Color) {
  const material: ShaderMaterial = sky.material;
  if (!SKY_OUTPUT.test(material.fragmentShader)) {
    throw new Error("The three.js Sky shader has changed: update its patch.");
  }
  Object.assign(material.uniforms, sunAndClouds(toSun), { skyHorizon: { value: onScreen(haze) } });
  material.fragmentShader = `#define SKY_FINE
uniform vec3 skyHorizon;
${SUN_AND_CLOUDS}${material.fragmentShader}`.replace(
    SKY_OUTPUT,
    () => `vec3 way = direction;
gl_FragColor.rgb = withSunAndClouds( gl_FragColor.rgb * ${SKY_LEVEL}, way );${INTO_HAZE}`,
  );
  material.needsUpdate = true;
  sky.scale.setScalar(10_000);
  sky.frustumCulled = false;
  sky.renderOrder = LAST;
  return sky;
}
