// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059, A-60: repairs of the world data while the houses load. The data puts each house on one
 * level base, so on a slope its plinth ends in the air and its door in the ground. Some buildings
 * lie inside a bigger one, and some are shafts too small for a room.
 */
import { BufferAttribute, type BufferGeometry, type Mesh } from "three";
import type { HouseStyles } from "./houseStyle";

/** Height of the drawn ground at x, z. */
export type GroundAt = (x: number, z: number) => number;

type Edge = readonly [ax: number, az: number, bx: number, bz: number];

/** The outline of a building as its walls draw it; the edges come in no order. */
export interface Footprint {
  readonly edges: readonly Edge[];
  readonly area: number;
  readonly top: number;
  /** Height of the walls above the base. */
  readonly height: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** A wall corner this close to the base (m) belongs to the outline. */
const FOOT = 0.05;

/** World coordinates of all vertices, three numbers each. */
function worldPositions({ geometry, matrixWorld }: Mesh): Float32Array {
  const position = geometry.getAttribute("position").clone();
  return position.applyMatrix4(matrixWorld).array as Float32Array;
}

/** What is known of a building while its vertices are read, and the wall read last. */
interface Outline {
  base: number;
  top: number;
  wall: number;
  from: number;
  to: number;
  readonly edges: [number, number, number, number][];
}

/** The outlines of all buildings of format 2 walls; empty for data without the attributes. */
export function readFootprints(walls: readonly Mesh[]): Map<number, Footprint> {
  const outlines = new Map<number, Outline>();
  for (const mesh of walls) {
    const { attributes } = mesh.geometry;
    const uv = attributes.uv as BufferAttribute | undefined;
    const ids = attributes._building as BufferAttribute | undefined;
    const numbers = attributes._wall as BufferAttribute | undefined;
    if (!uv || !ids || !numbers) continue;
    const points = worldPositions(mesh);
    for (let i = 0; i < ids.count; i++) {
      const wall = numbers.getX(i);
      // The number -1 marks the parapets.
      if (wall < 0) continue;
      const [x, y, z] = [points[3 * i], points[3 * i + 1], points[3 * i + 2]] as [
        number,
        number,
        number,
      ];
      const [id, u, v] = [ids.getX(i), uv.getX(i), uv.getY(i)];
      let outline = outlines.get(id);
      if (!outline) {
        outline = { base: y - v, top: y, wall: -1, from: 0, to: 0, edges: [] };
        outlines.set(id, outline);
      }
      outline.top = Math.max(outline.top, y);
      if (v > FOOT) continue;
      // The vertices of a wall follow each other in the data.
      if (outline.wall !== wall) {
        outline.wall = wall;
        outline.from = outline.to = u;
        outline.edges.push([x, z, x, z]);
        continue;
      }
      const edge = outline.edges.at(-1) as [number, number, number, number];
      if (u < outline.from) {
        outline.from = u;
        [edge[0], edge[1]] = [x, z];
      } else if (u > outline.to) {
        outline.to = u;
        [edge[2], edge[3]] = [x, z];
      }
    }
  }
  return new Map(
    [...outlines]
      .filter(([, { edges }]) => edges.length > 0)
      .map(([id, outline]) => [id, footprintOf(outline)]),
  );
}

function footprintOf({ edges, top, base }: Outline): Footprint {
  const [[x0, z0]] = edges as unknown as [Edge];
  const xs = edges.flatMap(([ax, , bx]) => [ax, bx]);
  const zs = edges.flatMap(([, az, , bz]) => [az, bz]);
  // All walls run the same way round, so the area needs no order.
  const twice = edges.reduce(
    (sum, [ax, az, bx, bz]) => sum + (ax - x0) * (bz - z0) - (bx - x0) * (az - z0),
    0,
  );
  return {
    edges,
    area: Math.abs(twice) / 2,
    top,
    height: top - base,
    minX: Math.min(...xs),
    minZ: Math.min(...zs),
    maxX: Math.max(...xs),
    maxZ: Math.max(...zs),
  };
}

/** Even-odd test of a point against an outline. */
function contains({ edges }: Footprint, x: number, z: number): boolean {
  const crossed = edges.filter(
    ([ax, az, bx, bz]) => az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az),
  );
  return crossed.length % 2 === 1;
}

/** True when the box of `inner`, less a margin (m), lies in the box of `outer`. */
const boxHolds = (outer: Footprint, inner: Footprint, margin: number) =>
  outer.minX <= inner.minX + margin &&
  outer.minZ <= inner.minZ + margin &&
  outer.maxX >= inner.maxX - margin &&
  outer.maxZ >= inner.maxZ - margin;

/**
 * The buildings that lie inside a bigger and higher one. Their walls fall together with walls of
 * the bigger one, so the picture flickers between the two.
 */
export function nestedBuildings(footprints: ReadonlyMap<number, Footprint>): Set<number> {
  const CELL = 100;
  const cell = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  const middle = ({ minX, minZ, maxX, maxZ }: Footprint) =>
    [(minX + maxX) / 2, (minZ + maxZ) / 2] as const;
  const cells = new Map<string, Footprint[]>();
  for (const footprint of footprints.values()) {
    for (let x = Math.floor(footprint.minX / CELL); x * CELL <= footprint.maxX; x++) {
      for (let z = Math.floor(footprint.minZ / CELL); z * CELL <= footprint.maxZ; z++) {
        const key = cell(x * CELL, z * CELL);
        const list = cells.get(key);
        if (list) list.push(footprint);
        else cells.set(key, [footprint]);
      }
    }
  }
  const nested = new Set<number>();
  for (const [id, inner] of footprints) {
    const [x, z] = middle(inner);
    const held = (cells.get(cell(x, z)) as Footprint[]).some(
      (outer) =>
        outer.area > inner.area &&
        outer.top >= inner.top &&
        boxHolds(outer, inner, FOOT) &&
        contains(outer, x, z),
    );
    if (held) nested.add(id);
  }
  return nested;
}

/** Takes the triangles of some buildings out of an indexed geometry. */
export function withoutBuildings(geometry: BufferGeometry, gone: ReadonlySet<number>): void {
  const ids = geometry.attributes._building as BufferAttribute | undefined;
  const index = geometry.getIndex();
  if (gone.size === 0 || !ids || !index) return;
  const hidden = Uint8Array.from({ length: ids.count }, (_, vertex) =>
    Number(gone.has(ids.getX(vertex))),
  );
  if (!hidden.includes(1)) return;
  const kept = index.array.filter((vertex) => hidden[vertex] === 0);
  geometry.setIndex(new BufferAttribute(kept, 1));
}

/** A building below this area (m²) and from this height (m) is a shaft: no room fits in it. */
const SHAFT_AREA = 3;
const SHAFT_HEIGHT = 3.5;
/** A shaft belongs to a house whose wall is this close to one of its corners (m). */
const TOUCH = 0.3;

function edgeDistance([ax, az, bx, bz]: Edge, x: number, z: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const share = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
  const t = Math.max(0, Math.min(1, share));
  return Math.hypot(ax + t * dx - x, az + t * dz - z);
}

/**
 * The styles with plain shafts: a shaft or a sliver of the survey gets no windows and no door, and
 * the wall of the house it touches with the most corners, so it no longer looks like a tower of its own.
 */
export function isolateShafts(
  footprints: ReadonlyMap<number, Footprint>,
  styles: HouseStyles,
): HouseStyles {
  const shafts = [...footprints].filter(
    ([id, { area, height }]) => area < SHAFT_AREA && height >= SHAFT_HEIGHT && styles[id],
  );
  const plain = shafts.map(([id, shaft]) => {
    const near = (house: Footprint) =>
      house.maxX > shaft.minX - TOUCH &&
      house.minX < shaft.maxX + TOUCH &&
      house.maxZ > shaft.minZ - TOUCH &&
      house.minZ < shaft.maxZ + TOUCH;
    const contacts = (house: Footprint) =>
      shaft.edges.filter(([x, z]) => house.edges.some((edge) => edgeDistance(edge, x, z) < TOUCH))
        .length;
    const [host] = [...footprints]
      .filter(([other, house]) => house.area >= SHAFT_AREA && styles[other] && near(house))
      .map(([other, house]) => ({ other, area: house.area, corners: contacts(house) }))
      .filter(({ corners }) => corners > 0)
      .sort((a, b) => b.corners - a.corners || b.area - a.area);
    const [material, colour, roof] = styles[host?.other ?? id] as HouseStyles[string];
    return [id, [material, colour, roof, 0, 0, false, null]] as const;
  });
  return { ...styles, ...Object.fromEntries(plain) };
}

/** The lower edge of a plinth ends this far below the ground (m). */
const BURIED = 0.05;

/**
 * Pulls the lower edges of the plinths down to the lowest drawn ground along them, so that no
 * house floats above a slope. The geometry must still have its index.
 */
export function sinkPlinth(mesh: Mesh, groundAt: GroundAt): void {
  const position = mesh.geometry.getAttribute("position");
  const { array } = mesh.geometry.getIndex() as BufferAttribute;
  const points = worldPositions(mesh);
  const drop = new Float32Array(position.count);
  const at = (vertex: number, axis: 0 | 1 | 2) => points[3 * vertex + axis] as number;
  /** Lowers the edge from a to b when c lies above it. */
  function sink(a: number, b: number, c: number) {
    if (at(c, 1) - FOOT <= Math.max(at(a, 1), at(b, 1))) return;
    const [ax, az] = [at(a, 0), at(a, 2)];
    const [dx, dz] = [at(b, 0) - ax, at(b, 2) - az];
    const steps = Math.ceil(Math.hypot(dx, dz)) || 1;
    let ground = Infinity;
    for (let step = 0; step <= steps; step++) {
      ground = Math.min(ground, groundAt(ax + (dx * step) / steps, az + (dz * step) / steps));
    }
    for (const vertex of [a, b]) {
      drop[vertex] = Math.max(drop[vertex] as number, at(vertex, 1) - ground + BURIED);
    }
  }
  for (let i = 0; i < array.length; i += 3) {
    const [a, b, c] = [array[i], array[i + 1], array[i + 2]] as [number, number, number];
    sink(a, b, c);
    sink(b, c, a);
    sink(c, a, b);
  }
  for (const [vertex, down] of drop.entries()) {
    if (down > 0) position.setY(vertex, position.getY(vertex) - down);
  }
}

/** Ground this high above the base (m) only hides the step below a door. */
const HIDDEN_STEP = 0.3;
/** The casing above a door (facadeMaterial.ts), in m. */
const CASING = 0.08;

/**
 * How far a door moves up the wall when the ground in front of it lies `ground` metres above the
 * base and the wall is `top` metres high there. Undefined when more than half of the door would
 * still be in the ground.
 */
export function doorLift(
  ground: number,
  top: number,
  { sill, height }: { readonly sill: number; readonly height: number },
): number | undefined {
  const room = Math.max(0, top - sill - height - CASING);
  const lift = Math.min(room, Math.max(0, ground - HIDDEN_STEP));
  return ground - lift - sill > height / 2 ? undefined : lift;
}
