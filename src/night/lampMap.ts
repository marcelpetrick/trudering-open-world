// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: a map of the light that lamps throw, seen from above. Each street lamp is a round pool and
 * each driving car a beam, all in one draw call. The colour holds the light, and the alpha the height
 * of the ground there, so that roofs stay dark. Every lit material reads it (src/look/lampLight.ts).
 * It is drawn again for each picture, so a lost graphics context needs nothing.
 */
import {
  Camera,
  Color,
  CustomBlending,
  HalfFloatType,
  MaxEquation,
  Mesh,
  OneFactor,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import { MAP_HEIGHT } from "../look/lampLight";
import { createPatches, type Tint } from "./patches";

export const MAP_PIXELS = 512;
/** Edge of the map (m) near the ground; above HIGH m it grows with the height of the camera. */
const EDGE = 256;
const HIGH = 40;
const MOST_GROWTH = 4;
/** The middle of the map lies so far ahead of the camera, as a share of its edge. */
const AHEAD = 0.3;
/** Lamps within a map of 1 km, and the cars. */
export const MOST_PATCHES = 1200;

/** The strongest light in a map of bytes: the beam of a driver who flashes has 46 at its brightest. */
const BYTE_SCALE = 50;
/** Length and greatest width (m) of the light of a car. */
const BEAM = { length: 27, width: 12 } as const;
/** So much lower (m) than the street a beam counts: dipped light stays low on walls. */
const BEAM_LOW = 2;

export interface Field {
  /** The middle, and the edge (m). */
  readonly x: number;
  readonly z: number;
  readonly edge: number;
}
interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** What the map shows for a camera at `eye` that looks along `way` (length 1) above this ground. */
export function fieldFor(eye: Place, way: Place, ground: number): Field {
  const edge = EDGE * Math.min(MOST_GROWTH, Math.max(1, (eye.y - ground) / HIGH));
  const pixel = edge / MAP_PIXELS;
  const at = (place: number, ahead: number) =>
    Math.round((place + AHEAD * edge * ahead) / pixel) * pixel;
  return { x: at(eye.x, way.x), z: at(eye.z, way.z), edge };
}

const VERTEX = `
attribute vec4 place;
attribute vec4 span;
attribute vec4 tint;
uniform vec3 field;
uniform float scale;
varying vec2 vAt;
varying vec4 vLight;
varying float vBeam;
void main() {
	vAt = position.xy;
	vLight = vec4( tint.rgb / scale, place.z );
	vBeam = place.w;
	vec2 at = place.xy + position.x * span.z * vec2( span.y, - span.x ) + position.y * span.w * span.xy;
	gl_Position = vec4( 2.0 * ( at - field.xy ) * field.z, 0.0, 1.0 );
}`;
const FRAGMENT = `
varying vec2 vAt;
varying vec4 vLight;
varying float vBeam;
void main() {
	float light;
	if ( vBeam > 0.5 ) {
		float along = 0.5 + 0.5 * vAt.y;
		float aside = vAt.x / mix( 0.2, 1.0, along );
		light = max( 0.0, 1.0 - aside * aside );
		light *= light * smoothstep( 0.0, 0.1, along ) * pow( 1.0 - along, 1.4 );
	} else {
		float far = min( dot( vAt, vAt ), 1.0 );
		light = ( 1.0 - far ) * ( 1.0 - far ) / ( 1.0 + 6.0 * far );
	}
	if ( light <= 0.0 ) discard;
	gl_FragColor = vec4( vLight.rgb * light, vLight.a );
}`;

export function createLampMap(renderer: Pick<WebGLRenderer, "extensions">) {
  const floats = ["EXT_color_buffer_float", "EXT_color_buffer_half_float"].some((name) =>
    renderer.extensions.has(name),
  );
  const target = new WebGLRenderTarget(MAP_PIXELS, MAP_PIXELS, {
    type: floats ? HalfFloatType : UnsignedByteType,
    depthBuffer: false,
  });
  // A byte ends at 1. So there the map holds a share of the light, and the shaders multiply it.
  const scale = floats ? 1 : BYTE_SCALE;
  const uniforms = { field: { value: new Vector3() }, scale: { value: scale } };
  const patches = createPatches(["place", "span", "tint"], MOST_PATCHES);
  const material = new ShaderMaterial({
    ...{ name: "lamp map", uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT },
    ...{ depthTest: false, depthWrite: false, transparent: true },
    // The light of all lamps adds up; of two heights the higher one stays.
    ...{ blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor },
    ...{ blendEquationAlpha: MaxEquation, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor },
  });
  const mesh = new Mesh(patches.geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const camera = new Camera();
  const colour = new Color();
  let field: Field = { x: 0, z: 0, edge: EDGE };

  /** Whether light of this size around the place falls into the map. */
  function reaches(x: number, z: number, size: number) {
    const reach = field.edge / 2 + size;
    return Math.abs(x - field.x) <= reach && Math.abs(z - field.z) <= reach;
  }
  const share = (y: number) => (y - MAP_HEIGHT[0]) / MAP_HEIGHT[1];

  return {
    scene,
    camera,
    target,
    texture: target.texture,
    /** The light at a place is the map times this. */
    scale,
    get field() {
      return field;
    },
    get count() {
      return patches.count;
    },
    begin(next: Field) {
      field = next;
      patches.begin();
    },
    /** A round pool of light on the ground at height y. */
    pool(x: number, y: number, z: number, radius: number, tint: Tint) {
      if (reaches(x, z, radius)) patches.add(x, z, share(y), 0, 0, 1, radius, radius, ...tint, 0);
    },
    /** The light ahead of a car, from the middle between its lamps; `y` is its street. */
    beam({ x, y, z }: Place, heading: number, tint: Tint) {
      const [aheadX, aheadZ, half] = [Math.sin(heading), Math.cos(heading), BEAM.length / 2];
      const [middleX, middleZ] = [x + half * aheadX, z + half * aheadZ];
      if (!reaches(middleX, middleZ, half)) return;
      const shape = [aheadX, aheadZ, BEAM.width / 2, half];
      patches.add(middleX, middleZ, share(y - BEAM_LOW), 1, ...shape, ...tint, 0);
    },
    draw(gl: WebGLRenderer) {
      patches.end();
      uniforms.field.value.set(field.x, field.z, 1 / field.edge);
      const [before, alpha] = [gl.getRenderTarget(), gl.getClearAlpha()];
      gl.getClearColor(colour);
      try {
        gl.setRenderTarget(target);
        gl.setClearColor(0x000000, 0);
        gl.render(scene, camera);
      } finally {
        // REQ-080: also after an error the next picture goes to the screen.
        gl.setRenderTarget(before);
        gl.setClearColor(colour, alpha);
      }
    },
  };
}
