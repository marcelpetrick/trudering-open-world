// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: the sky of the night: dark blue, with the light of Munich above the horizon and the moon
 * with its phase. It is drawn in the colours of the screen, so the tone curve does not touch it.
 */
import { Color, Vector2, Vector3 } from "three";
import { createDome, onScreen } from "../look/dome";
import {
  equatorToWorld,
  gridNorth,
  mix,
  dot,
  NIGHT,
  times,
  TRUDERING,
  type Vector,
} from "./directions";
import type { Moon } from "./moon";

/** Half the angle of the moon (rad), three times as wide as the real one. */
export const MOON_RADIUS = 3 * 0.00452;
/** The Marienplatz from Trudering, in degrees from true north over east. */
const MUNICH = 285;

const FRAGMENT = `
uniform vec3 skyHorizon;
uniform vec2 cityWay;
uniform vec3 moonWay;
uniform vec3 moonLit;
uniform vec3 moonNorth;
uniform vec2 moonSun;
varying vec3 vWay;
// One of the dark seas: its middle on the disc and its size.
float sea( vec2 at, vec3 place ) {
	vec2 off = ( at - place.xy ) / place.z;
	return exp( - dot( off, off ) );
}
void main() {
	vec3 way = normalize( vWay );
	float up = max( way.y, 0.0 );
	vec3 sky = mix( vec3( 0.088, 0.125, 0.225 ), vec3( 0.02, 0.034, 0.085 ), sqrt( up ) );
	float city = max( dot( way.xz, cityWay ), 0.0 ) / max( length( way.xz ), 0.001 );
	sky += vec3( 0.25, 0.165, 0.1 ) * ( 0.12 + 0.88 * city * city * city ) * exp( - 6.5 * up );
	float near = max( dot( way, moonWay ), 0.0 );
	sky += vec3( 0.75, 0.85, 1.0 ) * ( 0.07 * pow( near, 30.0 ) + 0.2 * pow( near, 900.0 ) );
	if ( near > ${Math.cos(1.1 * MOON_RADIUS).toFixed(8)} ) {
		vec2 at = vec2( dot( way, moonLit ), dot( way, moonNorth ) ) / ${MOON_RADIUS.toFixed(6)};
		float middle = dot( at, at );
		float seas = sea( at, vec3( 0.36, 0.42, 0.24 ) ) + sea( at, vec3( 0.48, 0.12, 0.25 ) )
			+ sea( at, vec3( 0.8, 0.28, 0.12 ) ) + sea( at, vec3( 0.72, - 0.12, 0.18 ) )
			+ sea( at, vec3( - 0.22, 0.52, 0.32 ) ) + sea( at, vec3( - 0.12, - 0.32, 0.24 ) );
		// The disc is a ball: where the sun stands high above it, it is bright.
		float sun = at.x * moonSun.x + sqrt( max( 1.0 - middle, 0.0 ) ) * moonSun.y;
		vec3 ball = vec3( 1.0, 0.98, 0.92 ) * smoothstep( - 0.03, 0.3, sun ) * ( 1.0 - 0.3 * min( seas, 1.0 ) );
		// The air shines in front of the dark side too, so it is never darker than the sky.
		sky = max( sky, ball * ( 1.0 - smoothstep( 0.88, 1.0, middle ) ) );
	}
	// A grain of less than one step of the screen, or the dark sky would have bands.
	float grain = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5;
	gl_FragColor = vec4( mix( skyHorizon, sky, smoothstep( 0.0, 0.1, way.y ) ) + grain / 255.0, 1.0 );
}`;

/** The line across the disc to the north of the moon, near enough: across the line to its lit side. */
function northOf({ direction, litSide }: Moon): Vector {
  const [[ax, ay, az], [bx, by, bz]] = [direction, litSide];
  const across: Vector = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const pole = times(equatorToWorld(NIGHT, TRUDERING), [0, 0, 1]);
  return mix(Math.sign(dot(across, pole)), across, 0, across);
}

export function createNightDome(moon: Moon, haze: Color) {
  const bearing = ((MUNICH - gridNorth(TRUDERING)) * Math.PI) / 180;
  const towards = 2 * moon.lit - 1;
  return createDome("night sky", FRAGMENT, {
    skyHorizon: { value: onScreen(haze) },
    cityWay: { value: new Vector2(Math.sin(bearing), -Math.cos(bearing)) },
    moonWay: { value: new Vector3(...moon.direction) },
    moonLit: { value: new Vector3(...moon.litSide) },
    moonNorth: { value: new Vector3(...northOf(moon)) },
    moonSun: { value: new Vector2(Math.sqrt(1 - towards * towards), towards) },
  });
}
