// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: what hangs in the air around a lamp: a halo that looks at the camera, and a faint cone
 * that turns about its axis towards the camera. Both are squares of one mesh, so one draw call. They
 * are drawn in the colours of the screen, like the stars.
 */
import { AdditiveBlending, Mesh, ShaderMaterial } from "three";
import { createPatches, type Tint } from "./patches";

/** Lamps within 260 m, and four lamps with their cones for each car near by. */
export const MOST_GLOWS = 1200;

const VERTEX = `
attribute vec4 place;
attribute vec4 axis;
attribute vec4 tint;
varying vec3 vAt;
varying vec3 vLight;
varying float vCone;
void main() {
	vec3 eye = cameraPosition - place.xyz;
	float far = length( eye );
	vec3 to = eye / max( far, 0.001 );
	vCone = tint.a;
	vec3 at;
	float light;
	if ( tint.a > 0.5 ) {
		float along = 0.5 + 0.5 * position.y;
		float wide = mix( place.w, axis.w, along );
		vec3 side = cross( axis.xyz, to );
		// From ahead and from behind the square has no width: there the halo is enough.
		float slant = length( side ) / length( axis.xyz );
		at = place.xyz + along * axis.xyz + side / max( length( side ), 0.0001 ) * position.x * wide;
		vAt = vec3( position.x * wide, wide, along );
		light = smoothstep( 0.12, 0.6, slant );
	} else {
		vec3 right = vec3( viewMatrix[ 0 ].x, viewMatrix[ 1 ].x, viewMatrix[ 2 ].x );
		vec3 up = vec3( viewMatrix[ 0 ].y, viewMatrix[ 1 ].y, viewMatrix[ 2 ].y );
		// A little nearer than the lamp, or its glass would cut the halo.
		at = place.xyz + to * min( 0.25, 0.5 * far ) + place.w * ( position.x * right + position.y * up );
		vAt = vec3( position.xy, 0.0 );
		light = smoothstep( axis.w > 0.5 ? - 0.9 : - 0.15, axis.w > 0.5 ? 0.0 : 0.75, dot( to, axis.xyz ) );
	}
	vLight = tint.rgb * light * smoothstep( 0.4, 2.0, far ) * ( 1.0 - smoothstep( 190.0, 260.0, far ) );
	gl_Position = projectionMatrix * viewMatrix * vec4( at, 1.0 );
}`;
const FRAGMENT = `
varying vec3 vAt;
varying vec3 vLight;
varying float vCone;
void main() {
	float light;
	if ( vCone > 0.5 ) {
		float aside = vAt.x / vAt.y;
		light = max( 0.0, 1.0 - aside * aside );
		light *= light * ( 1.0 - vAt.z ) * smoothstep( 0.0, 0.03, vAt.z );
	} else {
		float far = length( vAt.xy );
		light = max( 0.0, 1.0 - far );
		light = light * light * ( 0.25 + 1.2 * exp( - 18.0 * far * far ) );
	}
	// A grain of less than one step of the screen, or a faint cone would have bands.
	float grain = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5;
	gl_FragColor = vec4( max( vLight * light + grain / 255.0 * step( 0.001, light ), 0.0 ), 1.0 );
}`;

interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export function createGlow() {
  const patches = createPatches(["place", "axis", "tint"], MOST_GLOWS);
  const material = new ShaderMaterial({
    ...{ name: "lamp glow", vertexShader: VERTEX, fragmentShader: FRAGMENT },
    ...{ transparent: true, depthWrite: false, blending: AdditiveBlending },
  });
  const mesh = new Mesh(patches.geometry, material);
  mesh.name = "lamp glow";
  mesh.frustumCulled = false;
  return {
    mesh,
    begin: patches.begin,
    /**
     * `radius` in m; it is brightest for who looks at the lamp against `facing` (length 1). An open
     * lamp is as bright from the side.
     */
    halo({ x, y, z }: Place, radius: number, tint: Tint, facing: Place, open = false) {
      patches.add(x, y, z, radius, facing.x, facing.y, facing.z, open ? 1 : 0, ...tint, 0);
    },
    /** A cone along `axis`, which has its length (m), from one radius to the other. */
    cone({ x, y, z }: Place, axis: Place, from: number, to: number, tint: Tint) {
      patches.add(x, y, z, from, axis.x, axis.y, axis.z, to, ...tint, 1);
    },
    end() {
      patches.end();
      mesh.visible = patches.count > 0;
    },
  };
}
