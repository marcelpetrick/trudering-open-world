// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-079: relief in the bark and light through the leaves. Only high quality loads this file. */
import type { ShaderDetail } from "./material";

/** Ridges of the bark around a trunk or a limb. */
const RIDGES = "22.0";

/**
 * REQ-079: the bark has furrows and ridges, and leaves between the eye and the sun
 * glow. Only bark runs the noise. It fades where a ridge gets as small as a pixel, so it cannot
 * flicker, and the glow ends before the far trees (impostor.ts), which have none.
 */
export const treeDetail: ShaderDetail = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vTreeBark;")
    .replace(
      "#include <uv_vertex>",
      // Around, upwards, and how rough: beech and birch, the light ones, are smoother.
      `#include <uv_vertex>
      vTreeBark = vec3( ( uv.x * 2.0 - 1.0 ) * ${RIDGES}, position.y * 28.0, 1.0 - 0.75 * smoothstep( 0.42, 0.5, color.g ) );`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      varying vec3 vTreeBark;
      float treeHash( vec2 p ) { return fract( sin( dot( mod( p, vec2( ${RIDGES}, 289.0 ) ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
      float treeNoise( vec2 p ) {
        vec2 i = floor( p ), f = smoothstep( 0.0, 1.0, p - i ), e = vec2( 1.0, 0.0 );
        return mix( mix( treeHash( i ), treeHash( i + e ), f.x ), mix( treeHash( i + e.yx ), treeHash( i + 1.0 ), f.x ), f.y );
      }`,
    )
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      if ( vTreeLeaf < 0.25 ) {
        vec2 spot = vTreeBark.xy;
        vec2 pixel = fwidth( spot );
        float relief = vTreeBark.z * ( 1.0 - smoothstep( 0.3, 1.0, max( pixel.x, pixel.y ) ) );
        // Close by, thin cracks take over from the wide furrows.
        float close = 1.0 - smoothstep( 0.08, 0.3, max( pixel.x, pixel.y ) );
        float furrow = 1.0 - smoothstep( 0.0, 0.45, abs( 2.0 * treeNoise( spot ) - 1.0 ) );
        float crack = 1.0 - smoothstep( 0.0, 0.5, abs( 2.0 * treeNoise( spot * vec2( 4.0, 3.0 ) ) - 1.0 ) );
        float ridge = 0.9 - mix( 0.7, 0.28, close ) * furrow - 0.5 * close * crack;
        diffuseColor.rgb *= mix( 1.0, mix( 0.38, 1.15, ridge ), relief );
        vec3 right = dFdx( - vViewPosition ), up = dFdy( - vViewPosition );
        vec3 a = cross( up, normal ), b = cross( normal, right );
        float area = dot( right, a );
        normal = normalize( abs( area ) * normal - 0.04 * relief * sign( area ) * ( dFdx( ridge ) * a + dFdy( ridge ) * b ) );
      }`,
    )
    .replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        reflectedLight.indirectDiffuse += min( vTreeLeaf * 2.0, 1.0 ) * diffuseColor.rgb * vec3( 0.5, 0.55, 0.15 )
          * directionalLights[ 0 ].color * pow( max( - dot( geometryViewDir, directionalLights[ 0 ].direction ), 0.0 ), 3.0 )
          * ( 1.0 - smoothstep( 120.0, 230.0, length( vViewPosition ) ) );
      #endif`,
    );
};
