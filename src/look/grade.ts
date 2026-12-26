// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: how light becomes colour on the screen, and how the air veils the distance. Both are
 * patches of three.js' shader source, so every material and the sky share them.
 */
import { ShaderChunk } from "three";

/**
 * The tone curve: a photographic S. Dark places keep their contrast, and bright ones roll off. On
 * each colour channel alone it would turn red-brown roofs yellow, so half of the result keeps the
 * hue: there the curve works on the strongest channel, and the others follow in proportion. It
 * costs a few multiplications, less than AgX.
 */
export const TONE = `vec3 CustomToneMapping( vec3 color ) {
	vec4 light = toneMappingExposure * vec4( color, max( max( color.r, color.g ), color.b ) );
	vec4 seen = light * ( 2.51 * light + 0.12 ) / ( light * ( 2.43 * light + 0.59 ) + 0.14 );
	vec3 hue = light.rgb * seen.a / max( light.a, 0.0001 );
	vec3 shown = mix( seen.rgb, hue, 0.5 );
	return clamp( mix( vec3( dot( shown, vec3( 0.2126, 0.7152, 0.0722 ) ) ), shown, 0.92 ), 0.0, 1.0 );
}`;

const FLAT = "vec3 CustomToneMapping( vec3 color ) { return color; }";
const FOG = "float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );";

/**
 * The haze lies near the ground: seen from above there is less of it in the way. The second part
 * closes the view before the far plane (1,400 m) cuts it.
 */
export const HAZE = `float haze = fogDensity * vFogDepth;
		float veil = haze / ( 1.0 + 0.011 * max( cameraPosition.y - 20.0, 0.0 ) );
		float end = 0.175 * haze * haze * haze * haze;
		float fogFactor = 1.0 - exp( - veil * veil - end * end );`;

function swap(chunk: "tonemapping_pars_fragment" | "fog_fragment", old: string, next: string) {
  const source = ShaderChunk[chunk];
  if (source.includes(next)) return;
  if (!source.includes(old)) throw new Error(`${chunk} has changed: update the grade patch`);
  ShaderChunk[chunk] = source.replace(old, () => next);
}

/** Patches three.js' shader source once; call it before the first material compiles. */
export function installGrade(): void {
  swap("tonemapping_pars_fragment", FLAT, TONE);
  swap("fog_fragment", FOG, HAZE);
}
