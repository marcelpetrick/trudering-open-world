// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: the light of the lamps at night, for every material that light falls on. The street lamps
 * and the lamps of the traffic come from one map from above (src/night/lampMap.ts), the headlamps of
 * the player from a cone that is worked out here. By day the strength is 0 and the shader skips it.
 */
import {
  ShaderChunk,
  ShaderLib,
  type Camera,
  type IUniform,
  type Texture,
  type WebGLRenderer,
} from "three";

/** A height in the map is a share of this range (m): from the first number on, so many metres. */
export const MAP_HEIGHT = [-50, 200] as const;

/**
 * three.js copies the uniforms of its shaders for each material. It hands on the same object only
 * when that is no list and nothing of its own, as these two: so what is written here reaches every
 * material at once. A map of null is an empty picture for three.js, not a missing one.
 *
 * The numbers: strength, middle of the map (x, z) and 1 / its edge (m); place of the headlamps (x, y,
 * z) and their strength; where they shine (x, y, z) and how wide.
 */
export const lampLight = {
  numbers: new Float32Array(12),
  maps: { length: 1, 0: null } as { readonly length: 1; 0: Texture | null },
};

const PARS = `
uniform vec4 lampLight[ 3 ];
uniform sampler2D lampMaps[ 1 ];
// The light of the map at a place: full up to 1 m above the ground there, none from 6 m on.
vec3 lampsAt( vec3 place, float up ) {
	vec2 at = ( place.xz - lampLight[ 0 ].yz ) * lampLight[ 0 ].w;
	vec4 lamps = textureLod( lampMaps[ 0 ], at + 0.5, 0.0 );
	float above = place.y - ${MAP_HEIGHT[0].toFixed(1)} - ${MAP_HEIGHT[1].toFixed(1)} * lamps.a;
	at = abs( at );
	float rim = 1.0 - smoothstep( 0.42, 0.5, max( at.x, at.y ) );
	return lamps.rgb * ( rim * lampLight[ 0 ].x * clamp( 1.2 - 0.2 * above, 0.0, 1.0 ) * ( 0.62 + 0.38 * up ) );
}
`;

const PLACE = "vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );";
/**
 * Two lamps as one cone: 1.4 m wide where it begins, and flat above, as dipped light is. Its light
 * comes a little more from above than it does, or the street would stay dark in front of bright walls.
 */
const LIGHT = `
	if ( lampLight[ 0 ].x > 0.0 ) {
		vec3 lampPlace = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		irradiance += lampsAt( lampPlace, ( vec4( geometryNormal, 0.0 ) * viewMatrix ).y );
		vec3 beam = lampPlace - lampLight[ 1 ].xyz;
		float ahead = dot( beam, lampLight[ 2 ].xyz );
		if ( lampLight[ 1 ].w > 0.0 && ahead > 0.0 && ahead < 48.0 ) {
			float aside = ( beam.x * lampLight[ 2 ].z - beam.z * lampLight[ 2 ].x ) / ( 0.7 + ahead * lampLight[ 2 ].w );
			float rise = ( beam.y - ahead * lampLight[ 2 ].y ) / ( 2.0 + ahead );
			float power = exp( - 1.8 * aside * aside ) * ( 1.0 - smoothstep( 0.0, 0.075, rise ) ) * smoothstep( 0.0, 2.5, ahead );
			power *= ( 1.0 - smoothstep( 22.0, 48.0, ahead ) ) / ( 1.0 + 0.006 * ahead * ahead );
			directLight.direction = normalize( ( viewMatrix * vec4( vec3( 0.0, 0.5 * ahead, 0.0 ) - beam, 0.0 ) ).xyz );
			directLight.color = vec3( 1.0, 0.92, 0.78 ) * ( power * lampLight[ 1 ].w );
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}`;

/** Puts the light of the lamps behind that of the sky in the shader part that all lit materials share. */
export function patchLampLight(chunk: string): string {
  const [before, after, ...more] = chunk.split(PLACE);
  if (after === undefined || more.length > 0) {
    throw new Error("lights_fragment_begin has changed: update the light of the lamps");
  }
  return `${before}${PLACE}${LIGHT}${after}`;
}

/** Call it once, before the first material is made ready. */
export function installLampLight(): void {
  if (ShaderChunk.lights_pars_begin.includes(PARS)) return;
  ShaderChunk.lights_fragment_begin = patchLampLight(ShaderChunk.lights_fragment_begin);
  ShaderChunk.lights_pars_begin += PARS;
  for (const { uniforms } of Object.values(ShaderLib) as { uniforms: Record<string, IUniform> }[]) {
    if (!("directionalLights" in uniforms)) continue;
    uniforms.lampLight = { value: lampLight.numbers };
    uniforms.lampMaps = { value: lampLight.maps };
  }
}

/** The lamps of the night around one picture of the streets (src/night/lamps.ts). */
export interface StreetLamps {
  /** Right before the picture. */
  light(gl: WebGLRenderer, camera: Camera): void;
  /** Right after it: rooms and other pictures have no light of the streets. */
  rest(): void;
}
