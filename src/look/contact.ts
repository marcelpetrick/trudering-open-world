// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: the dark contact on the ground below people, dogs, wild animals, cats, the player's
 * vehicle, trees, houses and hedges; without it they float. It is soft black patches in two instanced
 * meshes, one for what stands and one for what moves, so it costs two draw calls and no texture. Only
 * the places near the camera are in them, the nearest first (REQ-091). The cars of the traffic and
 * the parked cars have theirs in their own mesh (src/cars/carParts.ts).
 */
import {
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Object3D,
} from "three";
import type { BarrierPiece } from "../street/barriers";
import { uploadSlots } from "../uploadSlots";
import { cellKey } from "../worldPositions";
import { createSunCasters } from "./sunCasters";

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
  /** Hedges and fences for the shadows of the sun, the hedges first, as the street has them. */
  readonly barriers?: readonly BarrierPiece[];
  readonly heightAt: (x: number, z: number) => number;
}

/** What touches the ground: a box with round shade about it. */
interface Body {
  /** Half its length and its width (m). */
  readonly half: readonly [length: number, width: number];
  /** The shade ends so far (m) outside it. */
  readonly soft: number;
  /** How dark it is below, from 0 to 1. */
  readonly strength: number;
}

/** The size of a vehicle and the places of its wheels (m), as src/car/spec.ts has them. */
interface Vehicle {
  readonly length: number;
  readonly width: number;
  readonly wheelBase: number;
  readonly rearAxleOffset: number;
}
interface VehicleBody extends Body {
  readonly wheels: Vehicle;
}

/** How the ground below a body is found. */
type Footing =
  /** It stands on the ground: its height is that of the ground. */
  | "stands"
  /** It can be above the ground. */
  | "over"
  /** So it can, and its shade tilts with the ground along it, or on all sides. */
  | "along"
  | "round";

/** Something that moves, in this picture. The next picture uses the record again. */
interface Mover {
  x: number;
  y: number;
  z: number;
  /** From the camera on the plane (m); Infinity while nobody has the record. */
  away: number;
  /** The direction of its length. */
  dx: number;
  dz: number;
  body: Body;
  footing: Footing;
}

/** Slots for what moves: three times the most people and dogs near and in view (REQ-091). */
export const MOVERS = 192;
/** When even more are near, the last ones fade over this share of the way to the first without. */
const LAST = 0.2;
/** Slots for what stands. */
const STILL = 1400;
/** What stands is drawn within this of the camera, and chosen again after a way of MOVED (m). */
const REACH = 60;
const MOVED = 8;
const EAST: XZ = [1, 0];
/** Edge of a cell of the places (m). */
const CELL = 32;
/** The shade ends when a body is this high above the ground, or this far below it (m). */
const HIGH = 1;
/** From so high above the ground (m) a vehicle flies. */
const FLIES = 0.05;
/** From this slope on it is an edge, and no ramp is as steep. */
const STEEP = 0.5;
/** Where the ground below a vehicle bends more than this (m), its shade is cut into slices so long (m). */
const EVEN = 0.03;
const SLICE = 1;
/** At most so many slices; each gets a second slot where an edge cuts it. */
const SLICES = 12;
/** An edge is found by halving its slice so often: to 2 cm. */
const HALVINGS = 6;
/** A hedge is cut into pieces of at most this length, so it follows the ground (m). */
const PIECE = 3;

/**
 * The streets come nearer to the camera in depth, up to 2 pixels of a surface seen from the side
 * (src/roads/materials.ts). The shade of what moves comes 3, or they hide it from about 20 m on.
 * That of trees and walls stays, or it climbs them as a dark edge.
 */
const OFFSET = -3;

const TREE = { soft: 0.9, strength: 0.5 };
const WALL = { soft: 1, strength: 0.42 };
const PERSON: Body = { half: [0.1, 0.1], soft: 0.4, strength: 0.6 };
const CAT: Body = { half: [0.08, 0.08], soft: 0.24, strength: 0.6 };
/** German shepherd, poodle and Chihuahua (src/npc/dogWalkers.ts). */
const DOGS: readonly Body[] = [
  { half: [0.25, 0.05], soft: 0.25, strength: 0.6 },
  { half: [0.12, 0.05], soft: 0.18, strength: 0.6 },
  { half: [0.07, 0.05], soft: 0.1, strength: 0.6 },
];
const ANIMAL: Body = { half: [0.25, 0.07], soft: 0.35, strength: 0.6 };
const VEHICLE = { inside: [0.25, 0.15], soft: 0.45, strength: 0.75 } as const;
const HEDGE = { soft: 0.5, strength: 0.45, half: 0.35 };
/** So is a wall, because the shade fades between the corners of a piece (m). */
const WALL_PIECE = 20;

const VERTEX = `
attribute vec4 place;
attribute vec4 shape;
attribute vec3 look;
attribute vec4 span;
varying vec2 vAt;
varying vec2 vHalf;
varying vec3 vLook;
void main() {
  float along = position.x * 0.5 + 0.5;
  vAt = vec2(mix(span.x, span.y, along), position.y) * (shape.zw + look.x);
  vHalf = shape.zw;
  vec2 at = place.xy + shape.xy * vAt.x + vec2(-shape.y, shape.x) * vAt.y;
  vec4 seen = viewMatrix * vec4(at.x, mix(place.z, place.w, along), at.y, 1.0);
  float far = length(seen.xyz);
  float dark = look.y * mix(span.z, span.w, along);
  vLook = vec3(look.x, dark * (1.0 - smoothstep(${(REACH - 20).toFixed(1)}, ${REACH.toFixed(1)}, far)), look.z);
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

/**
 * Numbers of a slot in the buffer of the graphics card: `place`, `shape`, `look` and `span`, which is
 * the part of the shade in this slot, from -1 to 1 along it, and the share of its strength at both ends.
 */
const NUMBERS = 15;
/**
 * x, z, the direction of the length, half the length and the width, the way out, the strength, and
 * the ground at both ends once it is known.
 */
const STRIDE = 10;

type BodyOf = (index: number) => Body;

/** A mesh of so many patches; `offset` brings them so many pixels nearer in depth. */
function createPatches(slots: number, offset: number) {
  const buffer = new InstancedInterleavedBuffer(new Float32Array(slots * NUMBERS), NUMBERS);
  buffer.setUsage(DynamicDrawUsage);
  const place = new InterleavedBufferAttribute(buffer, 4, 0);
  const shape = new InterleavedBufferAttribute(buffer, 4, 4);
  const look = new InterleavedBufferAttribute(buffer, 3, 8);
  const span = new InterleavedBufferAttribute(buffer, 4, 11);
  for (let slot = 0; slot < slots; slot++) span.setXYZW(slot, -1, 1, 1, 1);
  const geometry = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(2, 2);
  geometry.setIndex(plane.getIndex());
  geometry.setAttribute("position", plane.getAttribute("position"));
  Object.entries({ place, shape, look, span }).forEach(([name, made]) =>
    geometry.setAttribute(name, made),
  );
  geometry.instanceCount = 0;
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      ...{ vertexShader: VERTEX, fragmentShader: FRAGMENT },
      ...{ transparent: true, depthWrite: false, side: DoubleSide },
      ...{ polygonOffset: offset !== 0, polygonOffsetFactor: offset },
      polygonOffsetUnits: 4 * offset,
    }),
  );
  mesh.frustumCulled = false;
  // After the streets and their paint, before the tyre marks (src/fx/tyreMarks.ts).
  mesh.renderOrder = -1.5;
  return {
    ...{ mesh, place, shape, look, span },
    /** Draws the first slots, which are new in this picture. */
    show(count: number) {
      geometry.instanceCount = count;
      uploadSlots(buffer, 0, count);
    },
  };
}

export function createContactShade(all: ContactPlaces) {
  const { trees, outlines, hedges, heightAt, barriers = [] } = all;
  const casters = createSunCasters(barriers, heightAt);
  const still = createPatches(STILL, 0);
  // The shade of the player's vehicle can take many slots; nobody else loses theirs for it.
  const moving = createPatches(MOVERS + 2 * SLICES, OFFSET);
  const { mesh } = still;
  mesh.name = "contact shade";
  mesh.add(moving.mesh);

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
  /** What moves near the camera in this picture: the first `near` records. */
  const movers: Mover[] = [];
  let near = 0;

  /** Puts the places round the eye into the slots of what stands. */
  function choose(x: number, z: number) {
    Object.assign(centre, { x, z });
    let slot = 0;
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
          if (gone || slot === STILL) continue;
          if (Number.isNaN(places[at + 8])) {
            const [ex, ez] = [dx * (length + soft), dz * (length + soft)];
            places[at + 8] = heightAt(px - ex, pz - ez);
            places[at + 9] = heightAt(px + ex, pz + ez);
          }
          still.place.setXYZW(slot, px, pz, places[at + 8] as number, places[at + 9] as number);
          still.shape.setXYZW(slot, dx, dz, length, width);
          still.look.setXYZ(slot, soft, strength, strips[index] as number);
          slot += 1;
        }
      }
    }
    still.show(slot);
  }

  /** Takes a place out for good; the next picture chooses again. */
  function clear(index: number) {
    places[index * STRIDE + 7] = 0;
    centre.x = Infinity;
  }

  /** Something that touches the ground, or that is a little above it. */
  function add({ x, y, z }: Place, [dx, dz]: XZ, body: Body, footing: Footing) {
    const mover = take(x, z);
    if (mover) Object.assign(mover, { y, dx, dz, body, footing });
  }

  /** A record for something at this place; undefined where it needs no shade. */
  function take(x: number, z: number): Mover | undefined {
    const [east, south] = [x - eye.x, z - eye.z];
    // This runs for everybody in the picture: no list and no new record, they would be garbage (REQ-073).
    const square = east * east + south * south;
    if (!mesh.visible || square > REACH * REACH) return undefined;
    const mover = (movers[near] ??= {
      ...{ x, y: 0, z, away: 0, dx: 1, dz: 0, body: PERSON, footing: "stands" },
    });
    near += 1;
    mover.x = x;
    mover.z = z;
    mover.away = Math.sqrt(square);
    return mover;
  }

  const { place, shape, look, span } = moving;

  /** Lays a round shade on the slope below it. At an edge it stays level. */
  function layRound(slot: number, { x, z, body }: Mover, ground: number) {
    const { half, soft } = body;
    const reach = half[0] + soft;
    const dx = heightAt(x + reach, z) - heightAt(x - reach, z);
    const dz = heightAt(x, z + reach) - heightAt(x, z - reach);
    const rise = Math.hypot(dx, dz);
    const level = rise === 0 || rise > 2 * reach * STEEP;
    const [along, lift] = level ? [EAST, 0] : [[dx / rise, dz / rise] as const, rise / 2];
    place.setXYZW(slot, x, z, ground - lift, ground + lift);
    shape.setXYZW(slot, ...along, ...half);
  }

  /** Heights of the ground at the ends of the slices, from the rear on. */
  const ground = new Float64Array(SLICES + 1);

  /**
   * Lays a long shade on the ground below it, in slices where the ground is not even; the number of
   * slots. At the edge of a ramp a slice ends, and the next one lies on the ground below.
   */
  function layAlong(slot: number, { x, y, z, dx, dz, body }: Mover, share: number): number {
    const { half, soft, strength, wheels } = body as VehicleBody;
    const [length, width] = half;
    const reach = length + soft;
    const groundAt = (along: number) => heightAt(x + dx * along, z + dz * along);
    const over = y - groundAt(0);
    if (over <= -HIGH) return 0;
    const { wheelBase, rearAxleOffset } = wheels;
    const [rear, front] = [groundAt(-rearAxleOffset), groundAt(wheelBase - rearAxleOffset)];
    const slope = (front - rear) / wheelBase;
    /** The bottom of the vehicle: on the ground it lies on its wheels, in the air it is level. */
    const bottom = (along: number) => (over > FLIES ? y : rear + slope * (along + rearAxleOffset));
    /** The share of the shade that is left on ground of this height below a place of the vehicle. */
    const shareAt = (along: number, height: number) =>
      Math.min(1, Math.max(0, 1 - (bottom(along) - height) / HIGH));
    let used = 0;
    function put(from: number, to: number, low: number, high: number) {
      const [dark, darkest] = [shareAt(from, low), shareAt(to, high)];
      if (dark === 0 && darkest === 0) return;
      const at = slot + used;
      place.setXYZW(at, x, z, low, high);
      shape.setXYZW(at, dx, dz, length, width);
      look.setXYZ(at, soft, strength * share, 0);
      span.setXYZW(at, from / reach, to / reach, dark, darkest);
      used += 1;
    }
    const slices = Math.min(SLICES, Math.ceil((2 * reach) / SLICE));
    const step = (2 * reach) / slices;
    for (let i = 0; i <= slices; i++) ground[i] = groundAt(i * step - reach);
    const [first, last] = [ground[0] as number, ground[slices] as number];
    const even = (height: number, i: number) =>
      i > slices || Math.abs(first + ((last - first) * i) / slices - height) <= EVEN;
    if (ground.every(even)) {
      put(-reach, reach, first, last);
      return used;
    }
    for (let i = 0; i < slices; i++) {
      const [from, to] = [i * step - reach, (i + 1) * step - reach];
      const [low, high] = [ground[i] as number, ground[i + 1] as number];
      if (Math.abs(high - low) <= STEEP * step) {
        put(from, to, low, high);
        continue;
      }
      let [before, behind] = [from, to];
      let [upTo, onFrom] = [low, high];
      for (let halving = 0; halving < HALVINGS; halving++) {
        const middle = (before + behind) / 2;
        const height = groundAt(middle);
        if (Math.abs(height - upTo) < Math.abs(onFrom - height)) [before, upTo] = [middle, height];
        else [behind, onFrom] = [middle, height];
      }
      put(from, before, low, upTo);
      put(behind, to, onFrom, high);
    }
    return used;
  }

  /** Puts a mover into the slots from this one on; how many it takes: none when it is too high. */
  function lay(slot: number, mover: Mover, share: number): number {
    const { x, y, z, body, footing } = mover;
    if (footing === "along") return layAlong(slot, mover, share);
    const ground = footing === "stands" ? y : heightAt(x, z);
    const above = y - ground;
    if (Math.abs(above) >= HIGH) return 0;
    if (footing === "round") layRound(slot, mover, ground);
    else {
      place.setXYZW(slot, x, z, ground, ground);
      shape.setXYZW(slot, mover.dx, mover.dz, body.half[0], body.half[1]);
    }
    look.setXYZ(slot, body.soft, body.strength * (1 - Math.max(0, above) / HIGH) * share, 0);
    span.setXYZW(slot, -1, 1, 1, 1);
    return 1;
  }

  /** Everybody in an instanced mesh, by their matrices. */
  function addAll({ instanceMatrix, count }: InstancedMesh, footing: Footing, bodyOf: BodyOf) {
    const { array } = instanceMatrix;
    for (let i = 0; i < count; i++) {
      const at = 16 * i;
      const mover = take(array[at + 12] as number, array[at + 14] as number);
      if (!mover) continue;
      const aside = array[at + 8] as number;
      const ahead = array[at + 10] as number;
      // Shorter than 1 for an animal that leans; 0 for a matrix that hides somebody.
      const length = Math.sqrt(aside * aside + ahead * ahead) || 1;
      mover.y = array[at + 13] as number;
      mover.dx = aside / length;
      mover.dz = ahead / length;
      mover.body = bodyOf(i);
      mover.footing = footing;
    }
  }

  const person = (at: Place) => {
    add(at, EAST, PERSON, "round");
  };

  return {
    mesh,
    /** Only the shadow maps see it (sunCasters.ts). */
    casters: casters.group,
    /**
     * Call it first for each picture: then come the bodies in it, and `update` at the end. Without
     * `shade` only the shadows of the sun follow (REQ-104: two views). `due` says that this picture
     * draws a still map of the sun again (sunCasters.ts).
     */
    begin({ x, y, z }: Place, shade = true, due = true) {
      Object.assign(eye, { x, z });
      near = 0;
      casters.begin(x, z, due);
      mesh.visible = shade && y - heightAt(x, z) < REACH;
      if (mesh.visible && Math.hypot(x - centre.x, z - centre.z) > MOVED) choose(x, z);
    },
    /** The player's vehicle in this picture. */
    vehicle(at: Place, heading: number, wheels: Vehicle) {
      const { length, width } = wheels;
      const { inside, ...rest } = VEHICLE;
      const half = [length / 2 - inside[0], width / 2 - inside[1]] as const;
      const body: VehicleBody = { half, wheels, ...rest };
      add(at, [Math.sin(heading), Math.cos(heading)], body, "along");
    },
    person,
    cat: (at: Place) => {
      add(at, EAST, CAT, "round");
    },
    /**
     * The people, dogs, wild animals and the officer of a speed check among these things, and the
     * shadows of the people and the cars. They come and go while the game runs, so give all things
     * of a group for each picture.
     */
    herds(things: readonly Object3D[]) {
      for (const thing of things) {
        if (!thing.visible) continue;
        if (thing.name === "speed check") {
          const officer = thing.getObjectByName("officer");
          if (officer) person(officer.position);
        }
        if (!(thing instanceof InstancedMesh)) continue;
        const herd = thing as InstancedMesh;
        casters.cast(herd);
        if (herd.name === "NPC people") addAll(herd, "stands", () => PERSON);
        else if (herd.name === "Wild animals") addAll(herd, "over", () => ANIMAL);
        else if (herd.name === "Dogs") {
          const breeds = herd.geometry.getAttribute("dogBody");
          addAll(herd, "stands", (i) => DOGS[breeds.getW(i) - 1] as Body);
        }
      }
    },
    update() {
      const many = near > MOVERS;
      if (many) {
        // The records that nobody has go to the end.
        for (let at = near; at < movers.length; at++) (movers[at] as Mover).away = Infinity;
        movers.sort((a, b) => a.away - b.away);
      }
      // Whoever is as far as the first one without a slot has no shade, so nobody loses it at once.
      const end = many ? (movers[MOVERS] as Mover).away : undefined;
      let [used, bodies] = [0, 0];
      for (let at = 0; at < near && bodies < MOVERS; at++) {
        const mover = movers[at] as Mover;
        const share = end === undefined ? 1 : Math.min(1, (end - mover.away) / (LAST * end));
        const slots = lay(used, mover, share);
        used += slots;
        if (slots > 0) bodies += 1;
      }
      moving.show(used);
      near = 0;
    },
    /** REQ-059: the tree at this place fell. */
    fell(x: number, z: number) {
      const found = cells
        .get(cellKey(cellOf(x), cellOf(z)))
        ?.find((index) => places[index * STRIDE] === x && places[index * STRIDE + 1] === z);
      if (found !== undefined) clear(found);
    },
    /** REQ-059: only these stretches (m from the start) of a hedge or a fence still stand. */
    open(piece: number, standing: readonly (readonly [from: number, to: number])[]) {
      casters.open(piece, standing);
      const cut = cuts[piece];
      if (!cut) return;
      for (let part = 0; part < cut.count; part++) {
        const at = (part + 0.5) * cut.step;
        if (!standing.some(([from, to]) => at >= from && at <= to)) clear(cut.first + part);
      }
    },
  };
}

export type ContactShade = ReturnType<typeof createContactShade>;
