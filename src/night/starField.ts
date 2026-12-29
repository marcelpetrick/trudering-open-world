// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: the stars as points of light around the camera, in one draw call. */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  Vector2,
} from "three";
import { choosePixelRatio, MAX_PIXEL_RATIO } from "../viewport";
import { dot, NIGHT, starsToWorld, times, TRUDERING, unit } from "./directions";
import { MOON_RADIUS } from "./dome";
import type { Moon } from "./moon";
import type { Star } from "./stars";

/** The weakest star in the file, and how many magnitudes brighter the brightest is. */
const FAINTEST = 5.5;
const RANGE = 7;
/**
 * Its size (pixels at 720 lines): below 2 a point flickers when the camera turns. Only a smaller picture
 * under load (REQ-073) goes below that, or the stars would change their size at each stop.
 */
const SMALLEST = 2.2;
const LARGEST = 6;
const LINES = 720;

const VERTEX = `
attribute vec4 look;
uniform float scale;
varying vec3 vLight;
void main() {
	vLight = look.rgb;
	gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
	gl_Position.z = gl_Position.w;
	gl_PointSize = look.a * scale;
}`;
const FRAGMENT = `
varying vec3 vLight;
void main() {
	vec2 off = 2.0 * gl_PointCoord - 1.0;
	gl_FragColor = vec4( vLight * exp( - 3.0 * dot( off, off ) ), 1.0 );
}`;

export function createStars(stars: readonly Star[], moon: Pick<Moon, "direction">) {
  const toWorld = starsToWorld(NIGHT, TRUDERING);
  const places: number[] = [];
  const looks: number[] = [];
  for (const { ra, dec, magnitude, colour } of stars) {
    const way = times(toWorld, unit(ra, dec));
    if (way[1] < 0 || dot(way, moon.direction) > Math.cos(MOON_RADIUS)) continue;
    // 1 for the brightest and 0 for the weakest: an eye sees steps of magnitude as equal steps.
    const rank = Math.max(0, (FAINTEST - magnitude) / RANGE);
    // Low above the horizon the air takes the light away.
    const light = (0.34 + 1.2 * rank * rank) * Math.min(1, 0.1 + 4 * way[1]);
    places.push(...way);
    looks.push(...colour.map((part) => (light * part) / 255));
    looks.push(SMALLEST + (LARGEST - SMALLEST) * rank * rank);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(places), 3));
  geometry.setAttribute("look", new BufferAttribute(new Float32Array(looks), 4));
  const scale = { value: 1 };
  const material = new ShaderMaterial({
    ...{ name: "stars", uniforms: { scale }, vertexShader: VERTEX, fragmentShader: FRAGMENT },
    ...{ transparent: true, depthWrite: false, blending: AdditiveBlending },
  });
  const points = new Points(geometry, material);
  points.name = "stars";
  points.frustumCulled = false;
  // The first of all that is not solid: smoke and glass lie in front of the stars.
  points.renderOrder = -1000;
  const pixels = new Vector2();
  points.onBeforeRender = (renderer) => {
    const share = renderer.getPixelRatio() / choosePixelRatio(devicePixelRatio, MAX_PIXEL_RATIO);
    scale.value = Math.max(share, renderer.getDrawingBufferSize(pixels).y / LINES);
  };
  return points;
}
