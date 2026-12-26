// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: the dark contact on the ground below people, cats, the player's vehicle, trees, houses
 * and hedges; without it they float. It is one instanced mesh of soft black patches, so it costs one
 * draw call and no texture. Only the places near the camera are in it. The cars of the traffic and
 * the parked cars have theirs in their own mesh (src/cars/carParts.ts).
 */
import {
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import { uploadSlots } from "../uploadSlots";
import { cellKey } from "../worldPositions";

interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
type XZ = readonly [x: number, z: number];

export interface ContactPlaces {
  readonly trees: readonly { readonly x: number; readonly z: number; readonly height: number }[];
  /** The outlines of the houses. */
  readonly outlines: readonly (readonly { readonly x: number; readonly z: number }[])[];
  readonly hedges: readonly { readonly a: XZ; readonly b: XZ; readonly length: number }[];
  readonly heightAt: (x: number, z: number) => number;
}

/** What touches the ground: a box with round shade about it. */
interface Body {
  /** The direction of its length. */
  readonly along: XZ;
  /** Half its length and its width (m). */
  readonly half: readonly [length: number, width: number];
  /** The shade ends so far (m) outside it. */
  readonly soft: number;
  /** How dark it is below, from 0 to 1. */
  readonly strength: number;
}

/** Slots for what moves; the ones after them hold what stands. */
export const MOVERS = 96;
const STILL = 1400;
/** What stands is drawn within this of the camera, and chosen again after a way of MOVED (m). */
const REACH = 60;
const MOVED = 8;
const EAST: XZ = [1, 0];
/** Edge of a cell of the places (m). */
const CELL = 32;
/** The shade ends when a body is this high above the ground (m). */
const HIGH = 1;
/** A hedge is cut into pieces of at most this length, so it follows the ground (m). */
const PIECE = 3;

const TREE = { soft: 0.9, strength: 0.5 };
const WALL = { soft: 1, strength: 0.42 };
const PERSON = { half: [0.1, 0.1], soft: 0.4, strength: 0.6 } as const;
const CAT = { half: [0.08, 0.08], soft: 0.24, strength: 0.6 } as const;
const VEHICLE = { inside: [0.25, 0.15], soft: 0.45, strength: 0.75 } as const;
const HEDGE = { soft: 0.5, strength: 0.45, half: 0.35 };
/** So is a wall, because the shade fades between the corners of a piece (m). */
const WALL_PIECE = 20;

const VERTEX = `
attribute vec4 place;
attribute vec4 shape;
attribute vec3 look;
varying vec2 vAt;
varying vec2 vHalf;
varying vec3 vLook;
void main() {
  vAt = position.xy * (shape.zw + look.x);
  vHalf = shape.zw;
  vec2 at = place.xy + shape.xy * vAt.x + vec2(-shape.y, shape.x) * vAt.y;
  vec4 seen = viewMatrix * vec4(at.x, mix(place.z, place.w, position.x * 0.5 + 0.5), at.y, 1.0);
  float far = length(seen.xyz);
  vLook = vec3(look.x, look.y * (1.0 - smoothstep(${(REACH - 20).toFixed(1)}, ${REACH.toFixed(1)}, far)), look.z);
  // A little nearer to the camera on the same pixel: in front of the ground, behind the feet.
  seen.xyz *= 1.0 - min(0.12 / far, 0.5);
  gl_Position = projectionMatrix * seen;
}`;

/** Two pieces of one wall share the shade at their joint: their ramps add up to 1. */
const FRAGMENT = `
varying vec2 vAt;
varying vec2 vHalf;
varying vec3 vLook;
void main() {
  vec2 past = abs(vAt) - vHalf;
  float body = 1.0 - min(length(max(past, 0.0)) / vLook.x, 1.0);
  float wall = 1.0 - clamp(past.y / vLook.x, 0.0, 1.0);
  float ends = clamp(0.5 - past.x / vLook.x, 0.0, 1.0);
  gl_FragColor = vec4(vec3(0.0), vLook.y * mix(body * body, wall * wall * ends, vLook.z));
}`;

/** Numbers of a slot in the buffer of the graphics card: `place`, `shape` and `look`. */
const NUMBERS = 11;
/**
 * x, z, the direction of the length, half the length and the width, the way out, the strength, and
 * the ground at both ends once it is known.
 */
const STRIDE = 10;

export function createContactShade({ trees, outlines, hedges, heightAt }: ContactPlaces) {
  const total = MOVERS + STILL;
  const buffer = new InstancedInterleavedBuffer(new Float32Array(total * NUMBERS), NUMBERS);
  buffer.setUsage(DynamicDrawUsage);
  const place = new InterleavedBufferAttribute(buffer, 4, 0);
  const shape = new InterleavedBufferAttribute(buffer, 4, 4);
  const look = new InterleavedBufferAttribute(buffer, 3, 8);
  const geometry = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(2, 2);
  geometry.setIndex(plane.getIndex());
  geometry.setAttribute("position", plane.getAttribute("position"));
  Object.entries({ place, shape, look }).forEach(([name, made]) =>
    geometry.setAttribute(name, made),
  );
  geometry.instanceCount = MOVERS;
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      ...{ vertexShader: VERTEX, fragmentShader: FRAGMENT },
      ...{ transparent: true, depthWrite: false, side: DoubleSide },
    }),
  );
  mesh.name = "contact shade";
  mesh.frustumCulled = false;
  // After the streets and their paint, before the tyre marks (src/fx/tyreMarks.ts).
  mesh.renderOrder = -1.5;

  const places: number[] = [];
  const cells = new Map<number, number[]>();
  const cellOf = (metres: number) => Math.floor(metres / CELL);
  /** Trees have a strip of 0: their shade is round. */
  const strips: number[] = [];
  function put(x: number, z: number, strip: 0 | 1, ...rest: readonly number[]) {
    const key = cellKey(cellOf(x), cellOf(z));
    const cell = cells.get(key) ?? [];
    cells.set(key, cell);
    cell.push(strips.length);
    strips.push(strip);
    places.push(x, z, ...rest, NaN, NaN);
  }
  for (const { x, z, height } of trees) {
    const radius = Math.min(0.5, Math.max(0.12, 0.022 * height));
    put(x, z, 0, 1, 0, radius, radius, TREE.soft, TREE.strength);
  }
  for (const ring of outlines) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] as (typeof ring)[number];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const length = Math.hypot(dx, dz) || 1;
      const count = Math.ceil(length / WALL_PIECE);
      for (let piece = 0; piece < count; piece++) {
        const at = (piece + 0.5) / count;
        const middle = [a.x + dx * at, a.z + dz * at] as const;
        const along = [dx / length, dz / length] as const;
        put(...middle, 1, ...along, length / count / 2, 0, WALL.soft, WALL.strength);
      }
    });
  }
  /** The first place of each hedge, and the length of its pieces. */
  const cuts = hedges.map(({ a, b, length }) => {
    const first = strips.length;
    const count = Math.ceil(length / PIECE);
    const along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as const;
    for (let piece = 0; piece < count; piece++) {
      const at = ((piece + 0.5) / count) * length;
      const middle = [a[0] + along[0] * at, a[1] + along[1] * at] as const;
      put(...middle, 1, ...along, length / count / 2, HEDGE.half, HEDGE.soft, HEDGE.strength);
    }
    return { first, count, step: length / count };
  });

  /** Where the camera is in this picture, and where it was when the places were chosen. */
  const eye = { x: 0, z: 0 };
  const centre = { x: Infinity, z: Infinity };
  /** Slots that moved bodies take in this picture, and took in the last one. */
  let used = 0;
  let before = 0;

  /** Puts the places round the eye into the slots after those of the movers. */
  function choose(x: number, z: number) {
    Object.assign(centre, { x, z });
    let slot = MOVERS;
    const cellsAlong = (at: number) =>
      [cellOf(at - REACH - MOVED), cellOf(at + REACH + MOVED)] as const;
    const [[west, east], [north, south]] = [cellsAlong(x), cellsAlong(z)];
    for (let cx = west; cx <= east; cx++) {
      for (let cz = north; cz <= south; cz++) {
        for (const index of cells.get(cellKey(cx, cz)) ?? []) {
          const at = index * STRIDE;
          const [px, pz, dx, dz, length, width, soft, strength] = places.slice(at, at + STRIDE) as [
            ...[number, number, number, number, number, number, number, number],
          ];
          const gone = strength === 0 || Math.hypot(px - x, pz - z) > REACH + length;
          if (gone || slot === total) continue;
          if (Number.isNaN(places[at + 8])) {
            const [ex, ez] = [dx * (length + soft), dz * (length + soft)];
            places[at + 8] = heightAt(px - ex, pz - ez);
            places[at + 9] = heightAt(px + ex, pz + ez);
          }
          place.setXYZW(slot, px, pz, places[at + 8] as number, places[at + 9] as number);
          shape.setXYZW(slot, dx, dz, length, width);
          look.setXYZ(slot, soft, strength, strips[index] as number);
          slot += 1;
        }
      }
    }
    geometry.instanceCount = slot;
    uploadSlots(buffer, MOVERS, slot - MOVERS);
  }

  /** Takes a place out for good; the next picture chooses again. */
  function clear(index: number) {
    places[index * STRIDE + 7] = 0;
    centre.x = Infinity;
  }

  /** Something that touches the ground, or that is a little above it. */
  function add({ x, y, z }: Place, { along, half, soft, strength }: Body) {
    const near = mesh.visible && Math.hypot(x - eye.x, z - eye.z) <= REACH;
    if (used === MOVERS || !near) return;
    const ground = heightAt(x, z);
    const above = Math.max(0, y - ground);
    if (above >= HIGH) return;
    place.setXYZW(used, x, z, ground, ground);
    shape.setXYZW(used, ...along, ...half);
    look.setXYZ(used, soft, strength * (1 - above / HIGH), 0);
    used += 1;
  }

  return {
    mesh,
    /** Call it first for each picture: then come the bodies in it, and `update` at the end. */
    begin({ x, y, z }: Place) {
      Object.assign(eye, { x, z });
      mesh.visible = y - heightAt(x, z) < REACH;
      if (mesh.visible && Math.hypot(x - centre.x, z - centre.z) > MOVED) choose(x, z);
    },
    /** The player's vehicle in this picture. */
    vehicle(at: Place, heading: number, { length, width }: { length: number; width: number }) {
      const { inside, ...rest } = VEHICLE;
      const half = [length / 2 - inside[0], width / 2 - inside[1]] as const;
      add(at, { along: [Math.sin(heading), Math.cos(heading)], half, ...rest });
    },
    person: (at: Place) => add(at, { along: EAST, ...PERSON }),
    cat: (at: Place) => add(at, { along: EAST, ...CAT }),
    /** People by the matrices of their instanced mesh. */
    crowd(matrices: ArrayLike<number>, count: number) {
      for (let at = 12; at < 16 * count; at += 16) {
        const [x, y, z] = [matrices[at], matrices[at + 1], matrices[at + 2]] as [
          ...[number, number, number],
        ];
        add({ x, y, z }, { along: EAST, ...PERSON });
      }
    },
    update() {
      for (let slot = used; slot < before; slot++) look.setY(slot, 0);
      uploadSlots(buffer, 0, Math.max(used, before));
      before = used;
      used = 0;
    },
    /** REQ-059: the tree at this place fell. */
    fell(x: number, z: number) {
      const found = cells
        .get(cellKey(cellOf(x), cellOf(z)))
        ?.find((index) => places[index * STRIDE] === x && places[index * STRIDE + 1] === z);
      if (found !== undefined) clear(found);
    },
    /** REQ-059: only these stretches (m from the start) of a hedge still stand. */
    open(hedge: number, standing: readonly (readonly [from: number, to: number])[]) {
      const cut = cuts[hedge];
      if (!cut) return;
      for (let piece = 0; piece < cut.count; piece++) {
        const at = (piece + 0.5) * cut.step;
        if (!standing.some(([from, to]) => at >= from && at <= to)) clear(cut.first + piece);
      }
    },
  };
}

export type ContactShade = ReturnType<typeof createContactShade>;
