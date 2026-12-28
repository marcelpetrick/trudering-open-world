// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The decals on the vehicles (REQ-083). The paint draws them in its own shader, so they cost no draw
 * call, and dents, lost doors, scratches, soot and reflections treat them as the paint.
 *
 * Each corner of the painted body keeps its place in a flat plan of the vehicle, in metres, made
 * from the shape before any dent. The shader finds the distance from there to the edge of the
 * decal, so the edge is smooth at every size. A new choice sets uniforms and compiles nothing.
 */
import {
  Color,
  Float32BufferAttribute,
  Vector2,
  Vector3,
  Vector4,
  type BufferGeometry,
  type MeshStandardMaterial,
} from "three";
import { DECAL_IDS, type DecalId } from "./decalChoice";
import { COAT } from "./reflections";
import type { LateVehicleId, VehicleId } from "./spec";

/** A side of the vehicle. The roof is a second top: that of the red car, or the turret of the tank. */
type Face = "top" | "roof" | "front" | "rear" | "left" | "right";
/**
 * A heart or a disc on a side: its middle (z and y on the left and the right, x and z on a top, x and y
 * at the ends), its size (m) and its turn (radians, against the clock).
 */
export type Mark = readonly [face: Face, across: number, up: number, size: number, turn?: number];

export interface DecalPlaces {
  /** The two stripes: from the middle of the vehicle to the middle of one, and half its width (m). */
  readonly stripe: readonly [middle: number, half: number];
  /** From the rear window to the windscreen (z in m): below the glass the body is the inside. */
  readonly cabin?: readonly [rear: number, front: number];
  readonly hearts: readonly Mark[];
  readonly number: readonly Mark[];
}

/** The middle of the vehicle in the plan. The place 0, 0 is empty: what has no plan stays bare. */
export const STRIPE_MIDDLE = 10;
/** The most hearts or discs of one vehicle. */
export const MOST_MARKS = 24;

/** The place in the plan. Each side reads as seen from outside, the tops as seen from behind. */
export function planOf(face: Face, across: number, up: number): [u: number, v: number] {
  switch (face) {
    case "left":
      return [30 - across, 80 + up];
    case "right":
      return [50 + across, 80 + up];
    case "front":
      return [STRIPE_MIDDLE + across, 40 + up];
    case "rear":
      return [STRIPE_MIDDLE - across, 60 + up];
    default:
      return [STRIPE_MIDDLE - across, face === "roof" ? 20 + up : up];
  }
}

/** The same marks on the left and on the right side. */
export const bothSides = (...marks: readonly (readonly [number, number, number, number?])[]) =>
  marks.flatMap(([z, y, size, turn = 0]): Mark[] => [
    ["left", z, y, size, turn],
    ["right", z, y, size, -turn],
  ]);

/** The bus and the bicycle have theirs beside their late models. */
export const DECAL_PLACES: Readonly<Record<Exclude<VehicleId, LateVehicleId>, DecalPlaces>> = {
  hatchback: {
    stripe: [0.22, 0.13],
    cabin: [-1.83, 0.81],
    hearts: [
      ...bothSides([0.3, 0.6, 0.3, 0.15], [-0.62, 0.62, 0.2, -0.2], [-0.12, 0.5, 0.11, -0.1]),
      ["top", 0.1, 1.2, 0.42, 0.1],
      ["top", -0.4, 1.05, 0.2, -0.25],
      ["roof", 0, -0.5, 0.55],
      ["roof", 0.32, -0.95, 0.2, 0.3],
      ["rear", 0, 0.7, 0.14],
    ],
    number: [
      ...bothSides([0.27, 0.6, 0.19]),
      ["top", 0, 1.2, 0.27, Math.PI],
      ["roof", 0, -0.5, 0.38],
    ],
  },
  buggy: {
    stripe: [0.115, 0.065],
    hearts: [
      ...bothSides([0.22, 0.52, 0.22, 0.15], [-0.22, 0.5, 0.15, -0.2], [-0.48, 0.53, 0.1, 0.1]),
      ["top", -0.07, -0.22, 0.32],
      ["top", 0.28, -0.06, 0.13, -0.2],
      ["top", 0, 1.15, 0.2],
    ],
    number: [
      ...bothSides([-0.1, 0.51, 0.13]),
      ["top", 0, -0.2, 0.2],
      ["top", 0, 1.1, 0.13, Math.PI],
    ],
  },
  tank: {
    stripe: [0.44, 0.24],
    hearts: [
      ...bothSides(
        [1.92, 1.18, 0.46, 0.12],
        [0.3, 1.22, 0.32, -0.15],
        [-1.3, 1.22, 0.48, 0.1],
        [-2.9, 1.22, 0.36, -0.1],
        [0.2, 2.3, 0.34, 0.12],
        [-1.72, 2.26, 0.3, -0.1],
      ),
      ["top", 0, 2.65, 0.6],
      ["top", 1.1, 2.6, 0.32, 0.25],
      ["top", -1.1, 2.6, 0.32, -0.25],
      ["roof", 0.35, 0.35, 0.44, 0.15],
      ["roof", 0.75, -1.75, 0.4, -0.15],
      ["roof", -0.75, -1.75, 0.4, 0.15],
    ],
    number: [
      ...bothSides([-0.5, 1.22, 0.27], [0.2, 2.3, 0.17]),
      ["top", 0, 2.65, 0.34, Math.PI],
      ["roof", 0.4, 0.35, 0.3],
    ],
  },
};

/**
 * Gives each corner of a painted part, made of separate triangles, its place in the plan by the
 * side that the triangle looks at. A top is a roof from the height `roof` on. The bottom, the inner
 * faces of the sides and all corners from `count` on stay bare.
 */
export function unfold(
  geometry: BufferGeometry,
  { roof = Infinity, count = Infinity } = {},
): BufferGeometry {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const plan = new Float32Array(position.count * 2);
  const [point, way] = [new Vector3(), new Vector3()];
  for (let first = 0; first < Math.min(count, position.count); first += 3) {
    way.set(0, 0, 0);
    for (let i = first; i < first + 3; i++) way.add(point.fromBufferAttribute(normal, i));
    const { x, y, z } = way;
    const [wide, high, long] = [Math.abs(x), Math.abs(y), Math.abs(z)];
    const top = position.getY(first) >= roof ? "roof" : "top";
    const outside = x * position.getX(first) > 0;
    for (let i = first; i < first + 3; i++) {
      point.fromBufferAttribute(position, i);
      if (high >= wide && high >= long) {
        if (y > 0) plan.set(planOf(top, point.x, point.z), i * 2);
      } else if (wide >= long) {
        if (outside) plan.set(planOf(x > 0 ? "left" : "right", point.z, point.y), i * 2);
      } else plan.set(planOf(z > 0 ? "front" : "rear", point.x, point.y), i * 2);
    }
  }
  return geometry.setAttribute("uv", new Float32BufferAttribute(plan, 2));
}

const FRAGMENT_HEADER = `varying vec2 vDecal;
uniform int decalKind;
uniform int decalCount;
uniform vec2 decalStripe;
uniform vec2 decalCabin;
uniform vec4 decalMarks[${MOST_MARKS}];
uniform vec3 decalInk;
uniform vec3 decalRim;
// A square on its tip with a half disc on each upper side; 1.2 wide and 1.1 high.
float decalHeart(vec2 p) {
  p = vec2(abs(p.x), p.y + 0.55);
  return p.x + p.y > 1.0
    ? length(p - vec2(0.25, 0.75)) - 0.35355
    : max((p.x - p.y) * 0.70711, -length(p - vec2(0.0, 1.0)));
}
float decalBar(vec2 p, vec2 way) {
  return length(p - way * clamp(dot(p, way) / dot(way, way), 0.0, 1.0)) - 0.12;
}
// A disc that leaves out a 7.
float decalSeven(vec2 p) {
  p -= vec2(0.33, 0.48);
  return max(length(p + vec2(0.33, 0.48)) - 1.0,
    -min(decalBar(p, vec2(-0.7, 0.0)), decalBar(p, vec2(-0.45, -1.03))));
}
`;

const FRAGMENT_DRAW = `
float decalFar = 9.0;
float decalEdge = 0.0;
if (decalKind == 1)
  decalFar = abs(abs(vDecal.x - ${STRIPE_MIDDLE}.0) - decalStripe.x) - decalStripe.y;
for (int i = 0; i < decalCount; i++) {
  vec4 mark = decalMarks[i];
  vec2 p = mat2(mark.z, -mark.w, mark.w, mark.z) * (vDecal - mark.xy);
  float size = 1.0 / length(mark.zw);
  float far = (decalKind == 2 ? decalHeart(p) : decalSeven(p)) * size;
  if (far < decalFar) {
    decalFar = far;
    decalEdge = 0.09 * size;
  }
}
decalFar = max(decalFar, min(vDecal.y - decalCabin.x, decalCabin.y - vDecal.y));
// The edge is as wide as a pixel, near and far.
float decalSoft = max(fwidth(decalFar), 0.00001);
float decalShare = gl_FrontFacing ? clamp(0.5 - decalFar / decalSoft, 0.0, 1.0) : 0.0;
diffuseColor.rgb = mix(diffuseColor.rgb,
  mix(decalInk, decalRim, clamp(0.5 + (decalFar + decalEdge) / decalSoft, 0.0, 1.0)), decalShare);
`;

const WHITE = 0xffffff;
/** In place of white on light paint. */
const NAVY = 0x16233f;
const HEART = 0xd3123f;
/** Paint that differs less from the red of the hearts (sum of the three parts) gets white ones. */
const RED_PAINT = 0.22;
/** Paint brighter than this (0 to 1) hides white. */
const LIGHT_PAINT = 0.35;

/** The clear coat mirrors the street (REQ-079). The tank has none. */
const COAT_SURFACE = `
#ifdef USE_CLEARCOAT
material.clearcoatF0 = vec3( ${COAT} );
#endif`;

/** Lets the paint of a vehicle draw its decals. Its body needs a plan (unfold). */
export function addDecals(material: MeshStandardMaterial, places: DecalPlaces) {
  const { hearts, number } = places;
  const marks = Array.from({ length: MOST_MARKS }, () => new Vector4());
  const uniforms = {
    decalKind: { value: 0 },
    decalCount: { value: 0 },
    decalStripe: { value: new Vector2(...places.stripe) },
    decalCabin: { value: new Vector2(...(places.cabin ?? [99, -99])) },
    decalMarks: { value: marks },
    decalInk: { value: new Color() },
    decalRim: { value: new Color() },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const add = (text: string, chunk: string, code: string) =>
      text.replace(`#include <${chunk}>`, (line) => `${line}\n${code}`);
    shader.vertexShader = add(
      add(shader.vertexShader, "common", "varying vec2 vDecal;"),
      "uv_vertex",
      "vDecal = uv;",
    );
    // Before the vertex colours, which are the dirt of the tank.
    let fragment = add(shader.fragmentShader, "common", FRAGMENT_HEADER);
    fragment = add(fragment, "map_fragment", FRAGMENT_DRAW);
    fragment = add(fragment, "metalnessmap_fragment", "metalnessFactor *= 1.0 - decalShare;");
    shader.fragmentShader = add(fragment, "lights_physical_fragment", COAT_SURFACE);
  };
  material.customProgramCacheKey = () => "decals";

  let shown: DecalId = "none";
  let plain = WHITE;
  let heart = HEART;
  let [burnt, char] = [0, new Color()];
  const tint = () => {
    uniforms.decalInk.value.setHex(shown === "hearts" ? heart : plain).lerp(char, burnt);
    uniforms.decalRim.value.setHex(shown === "hearts" ? WHITE : plain).lerp(char, burnt);
  };
  tint();
  return {
    get shown() {
      return shown;
    },
    show(id: DecalId) {
      shown = id;
      const list = { none: [], stripes: [], hearts, number }[id];
      uniforms.decalKind.value = DECAL_IDS.indexOf(id);
      uniforms.decalCount.value = list.length;
      list.forEach(([face, across, up, size, turn = 0], i) =>
        marks[i]?.set(...planOf(face, across, up), Math.cos(turn) / size, Math.sin(turn) / size),
      );
      tint();
    },
    /** The paint under the decals has this colour now. */
    paint(colour: Color) {
      const { r, g, b } = colour;
      plain = 0.2126 * r + 0.7152 * g + 0.0722 * b > LIGHT_PAINT ? NAVY : WHITE;
      const red = new Color(HEART);
      const off = Math.abs(r - red.r) + Math.abs(g - red.g) + Math.abs(b - red.b);
      heart = off < RED_PAINT ? WHITE : HEART;
      tint();
    },
    /** Darkens them as the paint: 0 is new, 1 is as black as `to`. */
    burn(amount: number, to: Color) {
      [burnt, char] = [amount, to];
      tint();
    },
  };
}

export type Decals = ReturnType<typeof addDecals>;
