// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: how the grass is drawn: one instanced draw call. An instance is a tuft of eight blades, and
 * a blade is one triangle. Triangles need no see-through picture, so few pixels are drawn twice. Where
 * the tufts stand is in a texture with a row for each square (plants.ts); a picture only says which
 * groups of tufts it shows. The light, the shadows and the haze are those of three.js.
 */
import {
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshLambertMaterial,
  ShaderChunk,
  Vector2,
  Vector4,
  type Texture,
} from "three";
import type { WorldBounds } from "../game/worldArea";
import { windClock } from "../trees/wind";
import { CHUNK, SPREAD, TUFT_NUMBERS, TUFTS } from "./plants";

/** Blades of a tuft. For a flower the first is a blade, the second the stem, the others the petals. */
export const BLADES = 8;
/** Triangles of a group of tufts. */
export const CHUNK_TRIANGLES = CHUNK * BLADES;
/** The grass gives way to the player and to their vehicle. */
export const PRESSES = 2;

const float = (value: number) => value.toFixed(3);

const HEAD = `
attribute float chunk;
uniform highp sampler2D meadowTufts;
uniform sampler2D meadowPhoto;
uniform vec4 meadowRect;
uniform float treeTime;
uniform vec4 meadowPress[ ${PRESSES} ];
uniform vec2 meadowPressed;
varying vec3 vMeadow;
varying float vMeadowTip;
float meadowHash( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
// The way from what presses the grass at the line a-b, and how hard: 1 below it, 0 outside.
vec3 meadowPush( vec4 line, float radius, vec2 at ) {
  vec2 along = line.zw - line.xy;
  vec2 off = at - line.xy - along * clamp( dot( at - line.xy, along ) / max( dot( along, along ), 1e-4 ), 0.0, 1.0 );
  float far = length( off );
  return vec3( off / max( far, 1e-3 ), 1.0 - smoothstep( radius, radius + 0.35, far ) );
}
`;

/** The colours of the flowers, in the order of KINDS: petals, then the middle. */
const PETALS = [
  [0, 0, 0],
  [0.9, 0.9, 0.86],
  [0.95, 0.66, 0.02],
  [0.78, 0.05, 0.02],
  [0.1, 0.17, 0.78],
  [0.92, 0.92, 0.88],
] as const;
const MIDDLES = [
  [0, 0, 0],
  [0.9, 0.55, 0.03],
  [0.85, 0.45, 0.01],
  [0.04, 0.02, 0.03],
  [0.05, 0.04, 0.3],
  [0.85, 0.5, 0.03],
] as const;
/** Half the width of the heads (m). */
const HEADS = [0, 0.018, 0.021, 0.045, 0.028, 0.034];
const colours = (list: readonly (readonly number[])[]) =>
  `vec3[ ${list.length} ]( ${list.map((rgb) => `vec3( ${rgb.map(float).join(", ")} )`).join(", ")} )`;

/** Runs in place of the normal of the mesh: everything about the vertex is known from here on. */
const PLACE = `
  int tuft = int( chunk ) * ${CHUNK} + gl_InstanceID % ${CHUNK};
  ivec2 row = ivec2( 2 * ( tuft % ${TUFTS} ), tuft / ${TUFTS} );
  vec4 foot = texelFetch( meadowTufts, row, 0 );
  vec4 look = texelFetch( meadowTufts, row + ivec2( 1, 0 ), 0 );
  float blade = position.z;
  float seed = fract( look.w ) * 91.7 + blade * 7.31;
  float far = distance( foot.xyz, cameraPosition );
  // A tuft shrinks before its end and grows after its birth, so that none comes or goes at once. A
  // clock that was set back, as in the profiling runs, shows it whole.
  float grown = smoothstep( 0.0, 1.0, ( look.y - far ) / max( 0.25 * look.y, 0.01 ) ) * max( smoothstep( 0.0, 0.8, treeTime - look.z ), step( treeTime + 0.01, look.z ) );
  vec3 press = meadowPush( meadowPress[ 0 ], meadowPressed.x, foot.xz );
  vec3 second = meadowPush( meadowPress[ 1 ], meadowPressed.y, foot.xz );
  if ( second.z > press.z ) press = second;
  float turn = 6.2832 * meadowHash( seed );
  vec2 out2 = vec2( cos( turn ), sin( turn ) );
  // The sides of a blade lie across the view, so no blade is seen from its edge.
  vec2 view2 = normalize( foot.xz - cameraPosition.xz + 1e-4 );
  vec3 across = vec3( - view2.y, 0.0, view2.x );
  float flower = step( 0.5, look.x );
  float petal = flower * step( 1.5, blade );
  float stem = flower * step( 0.5, blade ) * ( 1.0 - petal );
  float headed = max( petal, stem );
  float tall = foot.w * grown * mix( mix( 0.6 + 0.6 * meadowHash( seed + 3.1 ), 1.0, headed ), 0.18, press.z );
  // The wind of the trees (src/trees/wind.ts), quicker because grass is light.
  float gust = sin( 1.35 * treeTime + dot( foot.xz, vec2( 0.093, 0.137 ) ) * 3.0 ) + 0.4 * sin( 4.1 * treeTime + dot( foot.xz, vec2( 1.7, 1.3 ) ) + 0.3 * blade );
  vec2 lean = mix( out2 * ( 0.25 + 0.5 * meadowHash( seed + 5.7 ) ), out2 * 0.1, headed );
  vec2 bent = tall * ( lean + gust * vec2( 0.16, 0.07 ) ) + press.xy * press.z * foot.w * 0.8 * grown;
  if ( headed > 0.5 ) bent = tall * ( 0.12 * vec2( cos( look.w * 40.0 ), sin( look.w * 40.0 ) ) + gust * vec2( 0.16, 0.07 ) ) + press.xy * press.z * foot.w * 0.8 * grown;
  // Wider than real blades, and more so with the distance: a few have to cover the ground.
  float wide = mix( 0.006 + 0.013 * min( foot.w, 0.25 ), 0.002, stem ) + mix( 0.0016, 0.0006, stem ) * far;
  vec2 root = foot.xz + out2 * ${float(SPREAD)} * ( 1.0 - headed ) * sqrt( meadowHash( seed + 1.3 ) );
  float tip = position.y;
  vec3 meadowAt = vec3( root.x, foot.y - 0.01, root.y ) + tip * vec3( bent.x, tall + 0.01, bent.y ) + across * position.x * wide * step( 0.01, grown );
  vec3 objectNormal = normalize( vec3( 0.35 * ( lean.x + 0.5 * position.x * across.x ), 1.0, 0.35 * ( lean.y + 0.5 * position.x * across.z ) ) );
  // The colour of the ground below, as the photo has it, with fresher tips.
  vec2 photoAt = ( foot.xz - meadowRect.xy ) / meadowRect.zw;
  vec3 ground = textureLod( meadowPhoto, vec2( photoAt.x, 1.0 - photoAt.y ), 1.0 ).rgb;
  // A verge has a colour of its own (ROAD_MATERIALS.grass).
  if ( look.w >= 2.0 ) ground = vec3( 0.115, 0.205, 0.045 );
  float luma = clamp( dot( ground, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.09, 0.22 );
  // From fresh to dry; far away they come closer to the lawn below them.
  vec3 fresh = mix( vec3( 0.72, 1.24, 0.24 ), vec3( 1.25, 1.18, 0.42 ), meadowHash( seed + 9.2 ) ) * luma;
  float away = smoothstep( 6.0, 18.0, far );
  vec3 green = mix( ground, fresh, mix( 0.5, 0.15, away ) ) * mix( 0.85 + 0.45 * meadowHash( seed + 2.4 ), 1.05, 0.6 * away );
  vMeadow = green * mix( mix( 0.6, 1.45, tip ), 1.0, 0.7 * away );
  vMeadowTip = tip;
  if ( petal > 0.5 ) {
    int kind = int( look.x );
    float size = float[ ${HEADS.length} ]( ${HEADS.map(float).join(", ")} )[ kind ] * ( 1.0 + 0.05 * far ) * grown;
    float slice = 6.2832 * ( blade - 2.0 + 0.5 * position.x * 0.92 ) / ${float(BLADES - 2)};
    vec3 toEye = normalize( cameraPosition - foot.xyz );
    // The head looks up and a little to the eye, else it is only a line from the side.
    vec3 face = normalize( vec3( 0.0, 1.0, 0.0 ) + 0.7 * toEye );
    vec3 side = normalize( cross( face, vec3( toEye.z, 0.0, - toEye.x ) + vec3( 1e-4, 0.0, 0.0 ) ) );
    vec3 up = cross( side, face );
    float rim = 1.0 - tip;
    meadowAt = vec3( foot.x + bent.x, foot.y + tall, foot.z + bent.y ) + rim * size * ( side * cos( slice ) + up * sin( slice ) );
    objectNormal = face;
    vMeadow = mix( ${colours(MIDDLES)}[ kind ], ${colours(PETALS)}[ kind ] * ( 0.88 + 0.12 * mod( blade, 2.0 ) ), rim );
    vMeadowTip = 0.6;
  }
`;

/** Replaces a step of the shader; an update of three.js that moves one is found here. */
function put(source: string, step: string, code: string): string {
  if (!source.includes(step)) throw new Error(`Shader step ${step} not found.`);
  return source.replace(step, code);
}

const MINUS = "normal *= faceDirection;";

export interface MeadowLooks {
  /** The aerial photo of the whole world. */
  readonly photo: Texture;
  readonly bounds: WorldBounds;
  /** Squares that the texture has room for, and groups of tufts that a picture shows at most. */
  readonly cells: number;
  readonly chunks: number;
}

export function createBlades({ photo, bounds, cells, chunks }: MeadowLooks) {
  const tufts = new DataTexture(
    new Float32Array(cells * TUFTS * TUFT_NUMBERS),
    (TUFTS * TUFT_NUMBERS) / 4,
    cells,
  );
  tufts.type = FloatType;
  tufts.needsUpdate = true;
  const corners: number[] = [];
  for (let blade = 0; blade < BLADES; blade++) corners.push(-1, 0, blade, 1, 0, blade, 0, 1, blade);
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(corners, 3));
  // The shader makes its own normals; without the attribute three.js shades flat.
  geometry.setAttribute("normal", new Float32BufferAttribute(new Float32Array(corners.length), 3));
  const chunk = new InstancedBufferAttribute(new Float32Array(chunks), 1, false, CHUNK);
  chunk.setUsage(DynamicDrawUsage);
  geometry.setAttribute("chunk", chunk);
  geometry.instanceCount = 0;

  const presses = Array.from({ length: PRESSES }, () => new Vector4());
  const pressed = new Vector2();
  const { xMin, zMin, xMax, zMax } = bounds;
  const material = new MeshLambertMaterial({ side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      treeTime: windClock,
      meadowTufts: { value: tufts },
      meadowPhoto: { value: photo },
      meadowRect: { value: new Vector4(xMin, zMin, xMax - xMin, zMax - zMin) },
      meadowPress: { value: presses },
      meadowPressed: { value: pressed },
    });
    let { vertexShader, fragmentShader } = shader;
    vertexShader = put(vertexShader, "#include <common>", `#include <common>${HEAD}`);
    vertexShader = put(vertexShader, "#include <beginnormal_vertex>", PLACE);
    shader.vertexShader = put(
      vertexShader,
      "#include <begin_vertex>",
      "vec3 transformed = meadowAt;",
    );
    fragmentShader = put(
      fragmentShader,
      "#include <common>",
      "#include <common>\nvarying vec3 vMeadow;\nvarying float vMeadowTip;",
    );
    fragmentShader = put(
      fragmentShader,
      "#include <color_fragment>",
      "#include <color_fragment>\ndiffuseColor.rgb = vMeadow;",
    );
    // Both sides of a blade have the light of the lawn that it stands in.
    fragmentShader = put(
      fragmentShader,
      "#include <normal_fragment_begin>",
      put(ShaderChunk.normal_fragment_begin, MINUS, ""),
    );
    shader.fragmentShader = put(
      fragmentShader,
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        // Against the sun the tips shine.
        reflectedLight.directDiffuse *= 1.0 + 0.9 * vMeadowTip * pow( max( - dot( geometryViewDir, directionalLights[ 0 ].direction ), 0.0 ), 2.0 );
      #endif`,
    );
  };
  const mesh = new Mesh(geometry, material);
  mesh.name = "meadow";
  mesh.visible = false;
  // The squares out of view are left out by hand (meadow.ts).
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  // Before the ground, which then draws nothing below the blades.
  mesh.renderOrder = -3;
  return { mesh, tufts, chunk, presses, pressed };
}
