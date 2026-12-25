// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-066, REQ-081: what the wheels leave on the ground: dark rubber where a tyre slides on the
 * street, pressed grass where a vehicle rolls over soft ground, and brown earth where it slides
 * there. All of it is one mesh and one draw call while any mark is left. The pieces lie in a ring
 * buffer: the oldest one makes room, and the shader fades each one by its age.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  DstColorFactor,
  DynamicDrawUsage,
  EqualStencilFunc,
  IncrementStencilOp,
  Mesh,
  ShaderMaterial,
  SrcColorFactor,
  type Object3D,
} from "three";
import type { Tread } from "../car/spec";
import { uploadSlots } from "../uploadSlots";
import type { GroundHeight } from "./debris";

/** One minute behind a car at 72 km/h, with some room for the police. */
export const MAX_TYRE_MARKS = 4800;
/** Rubber on the street is gone after this time (s), and a track on soft ground after that one. */
export const MARK_SECONDS = 24;
export const TRACK_SECONDS = 60;
/** Beyond this distance from the eye (m) no mark shows. */
export const MARKS_SHOW = 120;
/** A longer jump (m) starts a new strip. */
const JUMP = 3;
const LIFT = 0.014;
/** A piece whose middle lies so far (m) above or below the ground between its corners is cut. */
const KERB = 0.03;

interface LookOfMark {
  readonly width: number;
  /** A new piece once the wheel has moved this far (m). */
  readonly piece: number;
}
/** The number of a look in the shader is its place here. */
const LOOKS = {
  rubber: { width: 0.2, piece: 0.35 },
  tyre: { width: 0.19, piece: 0.5 },
  coarse: { width: 0.32, piece: 0.5 },
  links: { width: 0.635, piece: 0.5 },
} as const satisfies Record<"rubber" | Tread, LookOfMark>;
export type MarkLook = keyof typeof LOOKS;
const NUMBERS = Object.fromEntries(Object.keys(LOOKS).map((look, i) => [look, i])) as Record<
  MarkLook,
  number
>;

/** A wheel that marks the ground in this step. */
export interface Mark {
  /** The number of the wheel: one strip follows it. */
  readonly wheel: number;
  readonly x: number;
  readonly z: number;
  readonly look: MarkLook;
  /** 0 to 1; nothing at 0. */
  readonly strength: number;
  /** On soft ground: 0 for pressed grass up to 1 for torn earth. */
  readonly torn: number;
}

/** The strip behind a wheel. It is filled anew at each piece, so driving on makes no objects. */
interface Strip {
  look: MarkLook;
  x: number;
  z: number;
  way: number;
  /** Its latest piece, or -1, and whether the wheel still marked in this step. */
  piece: number;
  rolled: boolean;
  /** How the wheel marked at its end. */
  strength: number;
  torn: number;
  /** The two corners at its end, once it has a piece: x, y, z of each. */
  readonly edge: Float64Array;
}

const VERTEX = `
uniform float time;
attribute vec4 mark;
attribute vec2 look;
varying vec2 vPlace;
varying vec2 vLook;
varying vec2 vWorld;
varying float vShare;
void main() {
  vPlace = mark.xy;
  vLook = look;
  vWorld = position.xz;
  float age = time - mark.z;
  vShare = mark.w * (look.x < 0.5
    ? max(0.0, 1.0 - age / ${MARK_SECONDS.toFixed(1)})
    : 1.0 - smoothstep(0.6, 1.0, age / ${TRACK_SECONDS.toFixed(1)}));
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  float away = length(view.xyz);
  vShare *= 1.0 - smoothstep(70.0, ${MARKS_SHOW.toFixed(1)}, away);
  // It is drawn where it lies, but wins against what lies up to 6.5 cm higher: the pitches of the
  // sports ground are drawn 3 to 5 cm above the ground that the wheels touch.
  float raise = look.x < 0.5 ? 0.006 : 0.065;
  float above = max(0.01, cameraPosition.y - position.y);
  view.xyz *= 1.0 - min(raise / above, min(0.5, 1.2 / away));
  gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = `
varying vec2 vPlace;
varying vec2 vLook;
varying vec2 vWorld;
varying float vShare;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Bars of the length 1; far away only their mean is left, so they do not flicker.
float bars(float at) {
  float blur = fwidth(at);
  float wave = abs(fract(at) - 0.5) * 2.0;
  return mix(smoothstep(0.3 - blur, 0.5 + blur, wave), 0.6, smoothstep(0.25, 0.6, blur));
}
void main() {
  float rubber = 1.0 - step(0.5, vLook.x);
  float coarse = step(1.5, vLook.x) * (1.0 - step(2.5, vLook.x));
  float links = step(2.5, vLook.x);
  float width = ${LOOKS.tyre.width.toFixed(3)} + coarse * ${(LOOKS.coarse.width - LOOKS.tyre.width).toFixed(3)} +
    links * ${(LOOKS.links.width - LOOKS.tyre.width).toFixed(3)} + rubber * ${(LOOKS.rubber.width - LOOKS.tyre.width).toFixed(3)};
  float side = abs(vPlace.x) * 2.0 / width;
  float ragged = noise(vWorld * 9.0);
  float edge = 1.0 - smoothstep(mix(0.62, 0.9, rubber), 1.0, side + 0.22 * (ragged - 0.5) * (1.0 - rubber));
  // What is left out here stays free for an older mark below.
  if (edge < 0.2 || vShare < 0.01) discard;
  float tread = 1.0;
  tread -= coarse * 0.5 * bars(vPlace.y / 0.17 + 0.55 * side);
  tread -= links * 0.62 * max(bars(vPlace.y / 0.17), 1.0 - smoothstep(0.08, 0.16, side));
  tread -= (1.0 - rubber - coarse - links) * 0.18 * bars(side * 1.5);
  float patches = mix(0.72 + 0.5 * noise(vWorld * 1.3), 1.0, rubber);
  float torn = vLook.y * (0.75 + 0.25 * ragged);
  vec3 pressed = mix(vec3(0.84, 0.76, 0.69), vec3(0.76, 0.68, 0.6), max(coarse, links));
  vec3 tint = mix(mix(pressed, vec3(0.82, 0.6, 0.5), torn), vec3(0.504, 0.504, 0.51), rubber);
  float share = clamp(vShare * edge * mix(tread, 1.0, 0.7 * torn) * patches, 0.0, 1.0);
  // The blending multiplies the picture by twice this colour: shade stays shade.
  gl_FragColor = vec4(0.5 * mix(vec3(1.0), tint, share), 1.0);
}`;

function createMaterial(time: { value: number }) {
  return new ShaderMaterial({
    uniforms: { time },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: DstColorFactor,
    blendDst: SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    // Only the first mark darkens a point, so two tracks are not darker where they cross.
    stencilWrite: true,
    stencilRef: 0,
    stencilFunc: EqualStencilFunc,
    stencilZPass: IncrementStencilOp,
  });
}

/** The renderer needs a stencil buffer; without one the marks add up where they cross. */
export function createTyreMarks(parent: Object3D, groundAt: GroundHeight) {
  const geometry = new BufferGeometry();
  const dynamic = (name: string, size: number) => {
    const attribute = new BufferAttribute(new Float32Array(MAX_TYRE_MARKS * 4 * size), size);
    attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  const position = dynamic("position", 3);
  /** Metres across and along the strip, time of birth (s) and strength. */
  const mark = dynamic("mark", 4);
  /** The number of the look, and how far the earth is torn. */
  const look = dynamic("look", 2);
  const attributes = [position, mark, look];
  // The newest piece is drawn first and wins, so the slots fill from the last one down. The index
  // has them twice: the pieces on the ground are always one range of it.
  geometry.setIndex(
    Array.from({ length: 2 * MAX_TYRE_MARKS }, (_, i) =>
      [0, 2, 1, 1, 2, 3].map((k) => (i % MAX_TYRE_MARKS) * 4 + k),
    ).flat(),
  );
  const time = { value: 0 };
  const mesh = new Mesh(geometry, createMaterial(time));
  mesh.name = "tyre marks";
  mesh.frustumCulled = false;
  mesh.visible = false;
  // After the ground, and before the smoke and the glass.
  mesh.renderOrder = -1;
  parent.add(mesh);

  const strips = new Map<number, Strip>();
  const born = new Float64Array(MAX_TYRE_MARKS);
  /** The pieces first to next - 1 are on the ground. */
  let first = 0;
  let next = 0;
  const slotOf = (piece: number) => MAX_TYRE_MARKS - 1 - (piece % MAX_TYRE_MARKS);
  /** The corners at the start of the new piece, then those at its end. */
  const corners = new Float64Array(12);

  function putEdge(at: number, x: number, z: number, aside: number, ahead: number) {
    for (const side of [0, 3] as const) {
      const sign = side === 0 ? -1 : 1;
      const [px, pz] = [x + sign * aside, z - sign * ahead];
      corners[at + side] = px;
      corners[at + side + 1] = groundAt(px, pz) + LIFT;
      corners[at + side + 2] = pz;
    }
  }

  /** True when a kerb or a wall runs between the corners of the new piece. */
  function overKerb(x: number, z: number) {
    let height = -LIFT;
    for (let i = 1; i < 12; i += 3) height += (corners[i] as number) / 4;
    return Math.abs(groundAt(x, z) - height) > KERB;
  }

  /** Sets the strength of a piece at its start or its end to 0. */
  function soften(piece: number, corner: 0 | 2) {
    const vertex = slotOf(piece) * 4 + corner;
    mark.setW(vertex, 0);
    mark.setW(vertex + 1, 0);
    uploadSlots(mark, vertex, 2);
  }

  /** Lays the next piece of the strip up to the wheel. */
  function addPiece(strip: Strip, wheel: Mark, moved: number) {
    const half = LOOKS[strip.look].width / 2;
    const [aside, ahead] = [
      ((wheel.z - strip.z) / moved) * half,
      ((wheel.x - strip.x) / moved) * half,
    ];
    if (strip.piece < 0) putEdge(0, strip.x, strip.z, aside, ahead);
    else corners.set(strip.edge);
    putEdge(6, wheel.x, wheel.z, aside, ahead);
    if (overKerb((strip.x + wheel.x) / 2, (strip.z + wheel.z) / 2)) {
      end(strip);
      return;
    }
    const slot = slotOf(next);
    for (let corner = 0; corner < 4; corner++) {
      const [vertex, at] = [slot * 4 + corner, corner * 3];
      position.setXYZ(
        vertex,
        corners[at] as number,
        corners[at + 1] as number,
        corners[at + 2] as number,
      );
      const way = corner < 2 ? strip.way : strip.way + moved;
      const { strength, torn } = corner < 2 ? strip : wheel;
      mark.setXYZW(vertex, corner % 2 === 0 ? -half : half, way, time.value, strength);
      look.setXY(vertex, NUMBERS[strip.look], torn);
    }
    for (const attribute of attributes) uploadSlots(attribute, slot * 4, 4);
    born[slot] = time.value;
    if (strip.piece < 0) soften(next, 0);
    strip.edge.set(corners.subarray(6));
    strip.way += moved;
    strip.piece = next;
    next += 1;
    first = Math.max(first, next - MAX_TYRE_MARKS);
  }

  /** The strip runs out softly; the next piece of its wheel begins a new one. */
  function end(strip: Strip) {
    if (strip.piece >= first) soften(strip.piece, 2);
    strip.piece = -1;
  }

  function endOfStep(strip: Strip, wheel: number) {
    if (!strip.rolled) {
      end(strip);
      strips.delete(wheel);
    }
    strip.rolled = false;
  }

  const count = (counts: (kind: number, torn: number) => boolean, seconds: number) => {
    // The part of the effects hides the mesh after an error (REQ-080).
    if (!mesh.visible) return 0;
    let found = 0;
    for (let piece = first; piece < next; piece++) {
      const slot = slotOf(piece);
      const young = time.value - (born[slot] as number) < seconds;
      if (young && counts(look.getX(slot * 4), look.getY(slot * 4 + 2))) found += 1;
    }
    return found;
  };

  return {
    mesh,
    /** Pieces of a slide on the ground: rubber on the street, torn earth on soft ground. */
    get slides() {
      return (
        count((kind) => kind === NUMBERS.rubber, MARK_SECONDS) +
        count((kind, torn) => kind !== NUMBERS.rubber && torn > 0, TRACK_SECONDS)
      );
    },
    /** Pieces of a track on soft ground. */
    get tracks() {
      return count((kind) => kind !== NUMBERS.rubber, TRACK_SECONDS);
    },
    /** A wheel marks the ground here. Call it for each such wheel in each step, before `step`. */
    roll(wheel: Mark) {
      if (wheel.strength <= 0) return;
      let strip = strips.get(wheel.wheel);
      if (!strip) {
        strip = {
          ...{ look: wheel.look, x: wheel.x, z: wheel.z, way: 0, piece: -1, rolled: true },
          ...{ strength: wheel.strength, torn: wheel.torn },
          edge: new Float64Array(6),
        };
        strips.set(wheel.wheel, strip);
        return;
      }
      strip.rolled = true;
      const moved = Math.hypot(wheel.x - strip.x, wheel.z - strip.z);
      const same = strip.look === wheel.look && moved <= JUMP;
      if (same && moved < LOOKS[strip.look].piece) return;
      if (same) addPiece(strip, wheel, moved);
      else end(strip);
      strip.look = wheel.look;
      strip.x = wheel.x;
      strip.z = wheel.z;
      strip.strength = wheel.strength;
      strip.torn = wheel.torn;
    },
    /** The end of a step: the strips of the wheels that did not roll end, and all marks age. */
    step(dt: number) {
      time.value += dt;
      strips.forEach(endOfStep);
      while (first < next && time.value - (born[slotOf(first)] as number) >= TRACK_SECONDS) first++;
      mesh.visible = next > first;
      if (mesh.visible) geometry.setDrawRange(6 * slotOf(next - 1), 6 * (next - first));
    },
  };
}
