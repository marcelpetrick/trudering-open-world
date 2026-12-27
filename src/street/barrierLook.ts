// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059, REQ-033: what a fence or a hedge looks like. Every piece is one box of five faces in
 * the mesh of the street furniture. The fragment shader draws the boards, the pickets, the wires
 * or the leaves on it, in metres along the piece and up from the ground, and leaves out the gaps.
 * So nothing is loaded, and a fence costs neither a draw call nor a triangle more than a plain box.
 */
import { MeshStandardMaterial, type BufferAttribute, type BufferGeometry } from "three";
import { plainBatching } from "../look/plainBatching";
import type { BarrierPiece, Stretch } from "./barriers";
import type { Rgb } from "./geometry";

/** A box without its bottom: five faces. */
export const BOX_VERTICES = 20;
export const BOX_INDICES = 30;

export interface BarrierLook {
  readonly kind: "boards" | "pickets" | "mesh" | "hedge";
  readonly color: Rgb;
  /** From 0 to 1: it shifts the pattern, so that two lines do not show the same leaves. */
  readonly seed: number;
}

/** The numbers of the kinds in the shader; 0 is everything that is no barrier. */
const PATTERN = { boards: 1, pickets: 2, mesh: 3, hedge: 4 } as const;
/** The torn inside of a hedge. */
const INSIDE = 5;
/** An end that was not torn is this far away (m), for the shader. */
export const NO_CUT = 1000;
/** The foot goes so far into the ground (m), which is not straight between the two ends. */
const FOOT = 0.3;
/** Leaves stand up to this far (m) over the solid top of a hedge, which is a little lower. */
const FRINGE = 0.14;
const HEDGE_SINK = 0.04;
/** Half the width of a hedge at its foot is its halfWidth; at the top it is narrower by this. */
const HEDGE_LEAN = 0.07;
/** The dark inside of a torn hedge starts this far (m) behind the torn leaves. */
const INSET = 0.18;
/** Half the width of a barrier that is too low to stop a car (m). */
const HALF_WIDTH = { fence: 0.025, hedge: 0.4 } as const;

const WOOD: readonly Rgb[] = [
  [0.2, 0.115, 0.055],
  [0.13, 0.095, 0.07],
  [0.25, 0.155, 0.08],
];
const PICKET: readonly Rgb[] = [
  [0.62, 0.6, 0.55],
  [0.36, 0.25, 0.14],
  [0.25, 0.2, 0.15],
];
const WIRE: readonly Rgb[] = [
  [0.02, 0.085, 0.045],
  [0.05, 0.055, 0.06],
  [0.24, 0.26, 0.27],
];
/** Fresh green (hornbeam, privet) and dark green (yew, thuja), in linear colour. */
const LIGHT_GREEN: Rgb = [0.09, 0.16, 0.026];
const DARK_GREEN: Rgb = [0.03, 0.078, 0.02];

/** The colours of each fence; bars are pickets of metal. */
const FENCE_COLOURS = { boards: WOOD, pickets: PICKET, mesh: WIRE, bars: WIRE } as const;

const pick = <T>(list: readonly T[], share: number) =>
  list[Math.min(list.length - 1, Math.floor(share * list.length))] as T;

/** The look of a piece; the pieces of one mapped line look alike. Where the map does not tell the
 * kind of a fence, the seed chooses it. */
export function barrierLook({ kind, seed, look }: BarrierPiece): BarrierLook {
  // The later digits of the seed choose the colour, so that every kind has all of its colours.
  const second = (seed * 97) % 1;
  if (kind === "hedge") {
    const [r, g, b] = LIGHT_GREEN.map(
      (light, i) => light + ((DARK_GREEN[i] as number) - light) * second,
    ) as [number, number, number];
    return { kind, color: [r, g, b], seed };
  }
  const fence = look ?? (seed < 0.4 ? "boards" : seed < 0.75 ? "pickets" : "mesh");
  const color = pick(FENCE_COLOURS[fence], second);
  return { kind: fence === "bars" ? "pickets" : fence, color, seed };
}

/** One corner of the box: its end (0 or 1), its side (-1 or 1) and whether it is at the top. */
type Corner = readonly [end: 0 | 1, side: -1 | 1, up: 0 | 1];
type FaceName = "sideA" | "sideB" | "top" | "end" | "start";
/** The corners run anticlockwise seen from outside. */
const FACES: readonly (readonly [FaceName, readonly Corner[]])[] = [
  [
    "sideA",
    [
      [0, 1, 0],
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
  ],
  [
    "sideB",
    [
      [0, -1, 0],
      [1, -1, 0],
      [1, -1, 1],
      [0, -1, 1],
    ],
  ],
  [
    "top",
    [
      [0, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
  ],
  [
    "end",
    [
      [1, -1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, -1, 1],
    ],
  ],
  [
    "start",
    [
      [0, -1, 0],
      [0, -1, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
  ],
];

/**
 * Writes the box of a stretch of a piece at the vertex `first`, or a point without a stretch. The
 * box follows the ground at the ends of the whole piece.
 */
export function writeBarrier(
  geometry: BufferGeometry,
  first: number,
  piece: BarrierPiece,
  { kind, color, seed }: BarrierLook,
  groundAt: (x: number, z: number) => number,
  stretch?: Stretch,
) {
  const [position, normal, colors, uv, barrier] = (
    ["position", "normal", "color", "uv", "barrier"] as const
  ).map((name) => geometry.getAttribute(name) as BufferAttribute) as [
    BufferAttribute,
    BufferAttribute,
    BufferAttribute,
    BufferAttribute,
    BufferAttribute,
  ];
  const { a, b, length, height } = piece;
  const [ux, uz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const [groundA, groundB] = [groundAt(...a), groundAt(...b)];
  const hedge = kind === "hedge";
  const half = piece.halfWidth ?? HALF_WIDTH[piece.kind];
  const [from, to] = stretch ?? [0, 0];
  const torn = [from > 0, to < length] as const;
  const cuts = [torn[0] ? from : -NO_CUT, torn[1] ? to : NO_CUT] as const;
  let vertex = first;
  for (const [face, corners] of FACES) {
    const cap = face === "end" || face === "start";
    const cut = cap && torn[face === "end" ? 1 : 0];
    const hidden =
      !stretch || (face === "top" || cap ? kind === "pickets" || kind === "mesh" : false);
    const gone = hidden || (cut && !hedge);
    for (const [end, side, up] of corners) {
      const inset = cut ? INSET * (end === 0 ? 1 : -1) : 0;
      const along = gone ? from : (end === 0 ? from : to) + inset;
      // The leaves of the sides stand over the top; the solid top lies a little lower.
      const over = !hedge ? 0 : face === "sideA" || face === "sideB" ? FRINGE : -HEDGE_SINK;
      const rise = gone ? 0 : up === 1 ? height + over : -FOOT;
      const aside = gone ? 0 : side * (hedge && up === 1 ? half - HEDGE_LEAN : half);
      const ground = groundA + ((groundB - groundA) * along) / length;
      position.setXYZ(
        vertex,
        a[0] + ux * along + uz * aside,
        ground + rise,
        a[1] + uz * along - ux * aside,
      );
      // Rounded shoulders: the light goes over the upper edge of a hedge without a sharp line.
      const flat = face === "top" ? (hedge ? 0.5 * side : 0) : cap ? 0 : side;
      const tall = face === "top" ? 1 : hedge && up === 1 && !cap ? 1 : 0;
      const ahead = face === "end" ? 1 : face === "start" ? -1 : 0;
      const size = Math.hypot(flat, tall, ahead);
      normal.setXYZ(
        vertex,
        (uz * flat + ux * ahead) / size,
        tall / size,
        (-ux * flat + uz * ahead) / size,
      );
      colors.setXYZ(vertex, ...color);
      // On top and at the ends the pattern goes on across the thickness.
      const across = face === "top" || cap ? aside : 0;
      uv.setXY(vertex, along + (cap ? across : 0), face === "top" ? height + across : rise);
      const pattern = (cut ? INSIDE : PATTERN[kind]) + seed * 0.99;
      // The fringe ends at the height; the top of a hedge has none.
      const limit = face === "top" ? NO_CUT : height;
      barrier.setXYZW(vertex, pattern, limit, cap ? -NO_CUT : cuts[0], cap ? NO_CUT : cuts[1]);
      vertex += 1;
    }
  }
}

const VERTEX_HEADER = /* glsl */ `
attribute vec4 barrier;
varying vec2 vPlace;
flat varying vec4 vBarrier;
`;

const FRAGMENT_HEADER = /* glsl */ `
varying vec2 vPlace;
flat varying vec4 vBarrier;
float barrierHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float barrierNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(barrierHash(i), barrierHash(i + vec2(1.0, 0.0)), u.x),
    mix(barrierHash(i + vec2(0.0, 1.0)), barrierHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// The nearest of the leaves that are scattered around a spot, one in every cell and each turned its
// own way: the middle of the leaf in xy, and how far the spot is from it in z (1 at its edge).
vec3 barrierLeaf(vec2 spot) {
  vec2 cell = floor(spot);
  vec3 found = vec3(cell, 99.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 other = cell + vec2(float(x), float(y));
      vec2 middle = other + 0.15 + 0.7 * vec2(barrierHash(other + 0.5), barrierHash(other + 9.5));
      float turn = 6.2832 * barrierHash(other + 21.5);
      vec2 way = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * (spot - middle);
      float far = length(way * vec2(1.35, 2.3));
      if (far < found.z) found = vec3(middle, far);
    }
  }
  return found;
}
// The share of a pixel, px metres wide, that bars of this width cover, one in every period.
float barrierBars(float x, float period, float width, float px) {
  vec2 edge = x + vec2(-0.5, 0.5) * px;
  vec2 count = floor(edge / period);
  vec2 sum = count * width + min(edge - count * period, vec2(width));
  return clamp((sum.y - sum.x) / px, 0.0, 1.0);
}
// The share of a pixel below a limit.
float barrierBelow(float limit, float x, float px) {
  return clamp((limit - x) / px + 0.5, 0.0, 1.0);
}
`;

/** Metres: `place` is along the piece and up, `px` the size of a pixel, `ends` the way to a cut. */
const FRAGMENT = /* glsl */ `
int kind = int(vBarrier.x);
vec2 barrierTilt = vec2(0.0);
if (kind > 0) {
  float seed = fract(vBarrier.x) * 61.0;
  vec2 place = vPlace;
  vec2 px = max(fwidth(place), vec2(1e-5));
  float tall = vBarrier.y;
  float cover = 1.0;
  vec3 tint = diffuseColor.rgb;
  float close = 1.0 - smoothstep(0.003, 0.009, px.x);
  float near = 1.0 - smoothstep(0.01, 0.04, px.x);
  if (kind <= 2) {
    // Boards of 14 cm side by side, or pickets of 7 cm with gaps of 6 cm.
    float period = kind == 1 ? 0.14 : 0.13;
    float id = floor(place.x / period);
    float middle = (id + 0.5) * period;
    float ends = min(middle - vBarrier.z, vBarrier.w - middle);
    float chance = barrierHash(vec2(id + 3.0, seed));
    // Near a cut the wood is broken off at any height, with splinters.
    float stump = tall * mix(0.12, 0.95, chance) - 0.09 * barrierNoise(vec2((place.x - middle) * 70.0 + 50.0 * chance, 0.5));
    float broken = 1.0 - step(0.5, ends);
    float limit = mix(tall, stump, broken);
    float tone = mix(1.0, 0.72 + 0.5 * barrierHash(vec2(id, seed + 1.7)), 1.0 - smoothstep(0.05, 0.2, px.x));
    float grain = barrierNoise(vec2((place.x - middle) * 85.0 + 40.0 * chance, place.y * 4.0 + 90.0 * chance));
    float knots = barrierNoise(vec2((place.x - middle) * 22.0 + 70.0 * chance, place.y * 1.7 + 30.0 * chance));
    tint *= tone * mix(1.0, 0.72 + 0.5 * grain, close) * mix(1.0, 0.72 + 0.5 * knots, near);
    float dirt = mix(0.62, 1.0, smoothstep(0.0, 0.3, place.y));
    if (kind == 1) {
      float groove = barrierBars(place.x + 0.007, period, 0.014, px.x);
      tint *= 1.0 - 0.8 * groove;
      // A lath covers the ends of the boards.
      float lath = barrierBelow(place.y, tall - 0.05, px.y) * (1.0 - broken);
      tint = mix(tint, diffuseColor.rgb * 1.2, lath);
      cover = barrierBelow(limit, place.y, px.y);
    } else {
      float wide = 0.07;
      float across = abs(place.x - middle);
      float point = mix(limit - across * 0.9, limit, broken);
      float picket = barrierBars(place.x - 0.5 * (period - wide), period, wide, px.x)
        * barrierBelow(point, place.y, px.y);
      // Two rails and a post in every 2.08 m stand behind the pickets, in their shade.
      float reach = min(place.x - vBarrier.z, vBarrier.w - place.x);
      float lower = barrierBelow(0.035, abs(place.y - 0.22 * tall), px.y);
      float upper = barrierBelow(0.035, abs(place.y - 0.74 * tall), px.y);
      float rail = lower * step(0.3 * barrierHash(vec2(seed, 1.0)), reach)
        + upper * step(0.45 * barrierHash(vec2(seed, 2.0)), reach);
      float post = barrierBars(place.x + 0.045, 2.08, 0.09, px.x) * step(0.1, reach)
        * barrierBelow(tall - 0.06, place.y, px.y);
      float behind = max(clamp(rail, 0.0, 1.0), post);
      float edge = mix(1.0, 0.7 + 0.3 * barrierBelow(0.027, across, px.x), close);
      cover = max(picket, behind);
      tint = mix(diffuseColor.rgb * 0.45, tint * edge, picket / max(cover, 1e-3));
    }
    tint *= dirt;
    // Fresh wood shows at the break.
    float fresh = broken * barrierBelow(place.y, limit - 0.07, px.y);
    tint = mix(tint, vec3(0.5, 0.36, 0.2), 0.7 * fresh);
  } else if (kind == 3) {
    // A mat of steel rods, 5 cm by 20 cm, on posts that stand 2.5 m apart. From afar the rods are
    // much thinner than a pixel and would be lost, so their share counts for more there.
    float reach = min(place.x - vBarrier.z, vBarrier.w - place.x);
    float row = floor(place.y / 0.2 + 0.5);
    float bent = step(0.05 + 0.4 * barrierHash(vec2(row, seed)), reach);
    float upright = barrierBars(place.x + 0.004, 0.05, 0.008, px.x) * step(0.12, reach);
    float level = barrierBars(place.y + 0.005, 0.2, 0.01, px.y) * bent;
    float post = barrierBars(place.x + 0.03, 2.5, 0.06, px.x) * step(0.06, reach);
    float mat = pow(1.0 - (1.0 - upright) * (1.0 - level), 0.6);
    cover = max(post, mat) * barrierBelow(tall, place.y, px.y);
    tint *= mix(1.35, 0.9, post);
  } else {
    // Two layers of leaves, the second one deeper and darker, and the dark inside behind them.
    float size = 0.055;
    vec2 spot = place / size + seed;
    vec3 leaf = barrierLeaf(spot);
    float front = step(leaf.z, 1.0);
    if (front < 0.5) leaf = barrierLeaf(spot * 0.93 + 37.0);
    float back = step(leaf.z, 1.0) * (1.0 - front);
    vec2 centre = (front > 0.5 ? leaf.xy - seed : (leaf.xy - 37.0) / 0.93 - seed) * size;
    float fine = 1.0 - smoothstep(0.012, 0.05, max(px.x, px.y));
    float coarse = 1.0 - smoothstep(0.1, 0.5, max(px.x, px.y));
    float chance = barrierHash(leaf.xy);
    float twigs = barrierNoise(place * vec2(6.5, 7.5) + seed);
    float bulge = barrierNoise(place * vec2(1.7, 2.3) + seed);
    float depth = 0.55 * bulge + 0.45 * twigs;
    if (kind == 5) {
      // Torn open: brown twigs in the dark.
      float wood = barrierNoise(vec2(place.x * 9.0, place.y * 55.0) + seed);
      tint = mix(tint * 0.16, vec3(0.13, 0.085, 0.045), smoothstep(0.55, 0.8, wood));
    } else {
      // A leaf is lighter at its tip and on the half that is turned to the light.
      vec2 off = place - centre;
      float shine = (0.7 + 0.6 * chance) * (1.0 + 7.0 * off.y);
      float layer = front * 1.18 + back * 0.5 + (1.0 - front - back) * 0.1;
      float shade = mix(0.72, mix(0.34, 1.2, smoothstep(0.2, 0.7, depth)), coarse);
      tint *= mix(0.78, shine * layer, fine) * shade;
      // Some leaves are yellower, as they are on every hedge.
      tint = mix(tint, tint * vec3(1.5, 1.12, 0.7), 0.5 * fine * step(0.8, chance));
      tint *= mix(0.42, 1.0, smoothstep(0.0, 0.55, place.y));
      barrierTilt = off * 9.0 * fine + (vec2(twigs, bulge) - 0.5) * 0.9 * coarse;
      // Whole leaves stand over the top and hang over a torn end.
      float fringe = -0.02 + 0.15 * barrierNoise(vec2(place.x * 2.4 + seed, 1.0))
        * (0.4 + 0.6 * barrierNoise(vec2(place.x * 13.0, seed)));
      float over = mix(place.y, centre.y, fine);
      // Between the leaves that stand over the solid top one sees through.
      float leafy = mix(1.0, max(front, back), fine * step(tall - 0.05, place.y));
      cover = barrierBelow(tall + fringe, over, px.y) * leafy;
      float along = mix(place.x, centre.x, fine);
      float ends = min(along - vBarrier.z, vBarrier.w - along);
      cover *= step(0.3 * barrierNoise(vec2(place.y * 6.0, seed)), ends);
      tint = mix(tint, vec3(0.1, 0.07, 0.035), 0.55 * (1.0 - smoothstep(0.1, 0.45, ends)));
    }
  }
  // The samples of a pixel take the share; the noise fills the steps between them.
  cover += (barrierHash(gl_FragCoord.xy * 0.37) - 0.5) * 0.25 * step(0.01, cover) * step(cover, 0.99);
  if (cover < 0.05) discard;
  diffuseColor = vec4(tint, clamp(cover, 0.0, 1.0));
}
`;

/** The material of the street furniture: plain colours, and the patterns of the barriers. */
export function createBarrierMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  // The gaps are as smooth as an edge, without blending and without sorting.
  material.alphaToCoverage = true;
  material.onBeforeCompile = (shader) => {
    plainBatching(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${VERTEX_HEADER}`)
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvPlace = uv;\nvBarrier = barrier;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${FRAGMENT_HEADER}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAGMENT}`)
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(barrierTilt, 0.0));",
      );
  };
  material.customProgramCacheKey = () => "Street furniture";
  return material;
}
