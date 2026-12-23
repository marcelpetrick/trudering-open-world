// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-033, A-60: repairs of the world data while the houses load. The data puts each house on one
 * level base, so on a slope its plinth ends in the air and its door in the ground. Some buildings
 * lie inside a bigger one, and some are shafts too small for a room.
 */
import { BufferAttribute, Matrix4, Triangle, Vector4, type BufferGeometry, type Mesh } from "three";
import { ACCESSORY_ALPHA } from "./buildingLod";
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

const IDENTITY = new Matrix4();

/** World coordinates of all vertices, three numbers each; only to read. */
function worldPositions({ geometry, matrixWorld }: Mesh): Float32Array {
  const position = geometry.getAttribute("position");
  // The parts of the shipped model stand at the origin, so they need no copy.
  if (matrixWorld.equals(IDENTITY)) return position.array as Float32Array;
  return position.clone().applyMatrix4(matrixWorld).array as Float32Array;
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
    let id = NaN;
    let outline: Outline | undefined;
    for (let i = 0; i < ids.count; i++) {
      const wall = numbers.getX(i);
      // The number -1 marks the parapets.
      if (wall < 0) continue;
      const y = points[3 * i + 1] as number;
      const v = uv.getY(i);
      // The vertices of a building follow each other too, so most need no search.
      if (!outline || ids.getX(i) !== id) {
        id = ids.getX(i);
        outline = outlines.get(id);
        if (!outline) {
          outline = { base: y - v, top: y, wall: -1, from: 0, to: 0, edges: [] };
          outlines.set(id, outline);
        }
      }
      if (y > outline.top) outline.top = y;
      if (v > FOOT) continue;
      const x = points[3 * i] as number;
      const z = points[3 * i + 2] as number;
      const u = uv.getX(i);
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
        edge[0] = x;
        edge[1] = z;
      } else if (u > outline.to) {
        outline.to = u;
        edge[2] = x;
        edge[3] = z;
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
  let [minX, minZ, maxX, maxZ, twice] = [x0, z0, x0, z0, 0];
  for (const [ax, az, bx, bz] of edges) {
    minX = Math.min(minX, ax, bx);
    minZ = Math.min(minZ, az, bz);
    maxX = Math.max(maxX, ax, bx);
    maxZ = Math.max(maxZ, az, bz);
    // All walls run the same way round, so the area needs no order.
    twice = twice + (ax - x0) * (bz - z0) - (bx - x0) * (az - z0);
  }
  return {
    edges,
    area: Math.abs(twice) / 2,
    top,
    height: top - base,
    minX,
    minZ,
    maxX,
    maxZ,
  };
}

/** Even-odd test of a point against an outline. */
function contains({ edges }: Footprint, x: number, z: number): boolean {
  const crossed = edges.filter(
    ([ax, az, bx, bz]) => az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az),
  );
  return crossed.length % 2 === 1;
}

/** Walls this close to each other (m) count as one wall when a building may lie inside another. */
const SAME_WALL = 0.05;

/** True when the box of `inner` lies in the box of `outer`. */
const boxHolds = (outer: Footprint, inner: Footprint) =>
  outer.minX <= inner.minX + SAME_WALL &&
  outer.minZ <= inner.minZ + SAME_WALL &&
  outer.maxX >= inner.maxX - SAME_WALL &&
  outer.maxZ >= inner.maxZ - SAME_WALL;

/**
 * True when every wall of `inner` lies in or on the outline of `outer`. The test follows each wall
 * a little inside the building, so that a wall on the outline counts and a courtyard does not.
 */
function holds(outer: Footprint, inner: Footprint): boolean {
  return inner.edges.every(([ax, az, bx, bz]) => {
    const length = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
    // Seen from outside the walls run to the right, so the building lies on this side.
    const [x, z] = [ax + uz * SAME_WALL, az - ux * SAME_WALL];
    const start = Math.min(SAME_WALL, length / 2);
    const end = length - start;
    // Between two places where it meets the lines of the outer walls, a wall lies in or out.
    const stops = outer.edges
      .map(([cx, cz, dx, dz]) => {
        const [ex, ez] = [dx - cx, dz - cz];
        return ((cx - x) * ez - (cz - z) * ex) / (ux * ez - uz * ex);
      })
      .filter((stop) => stop > start && stop < end)
      .sort((a, b) => a - b);
    return [...stops, end].every((stop, i) => {
      const middle = (stop + (stops[i - 1] ?? start)) / 2;
      return contains(outer, x + ux * middle, z + uz * middle);
    });
  });
}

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
        boxHolds(outer, inner) &&
        holds(outer, inner),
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
  const hidden = new Uint8Array(ids.count);
  let found = false;
  for (let vertex = 0; vertex < ids.count; vertex++) {
    if (!gone.has(ids.getX(vertex))) continue;
    hidden[vertex] = 1;
    found = true;
  }
  if (!found) return;
  const kept = index.array.slice();
  let count = 0;
  for (const vertex of index.array) if (hidden[vertex] === 0) kept[count++] = vertex;
  geometry.setIndex(new BufferAttribute(kept.slice(0, count), 1));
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
 * The shafts and slivers of the survey, each with the house that it touches with the most corners;
 * a shaft that stands alone belongs to itself.
 */
export function shaftHosts(
  footprints: ReadonlyMap<number, Footprint>,
  styles: HouseStyles,
): Map<number, number> {
  const hosts = new Map<number, number>();
  for (const [id, shaft] of footprints) {
    if (shaft.area >= SHAFT_AREA || shaft.height < SHAFT_HEIGHT || !styles[id]) continue;
    let [host, corners, area] = [id, 0, 0];
    for (const [other, house] of footprints) {
      if (
        house.maxX <= shaft.minX - TOUCH ||
        house.minX >= shaft.maxX + TOUCH ||
        house.maxZ <= shaft.minZ - TOUCH ||
        house.minZ >= shaft.maxZ + TOUCH ||
        house.area < SHAFT_AREA ||
        !styles[other]
      )
        continue;
      const contacts = shaft.edges.filter(([x, z]) =>
        house.edges.some((edge) => edgeDistance(edge, x, z) < TOUCH),
      ).length;
      if (contacts > corners || (contacts === corners && contacts > 0 && house.area > area))
        [host, corners, area] = [other, contacts, house.area];
    }
    hosts.set(id, host);
  }
  return hosts;
}

/**
 * The styles with plain shafts: a shaft gets no windows and no door, and the wall and the roof
 * material of its house, so it no longer looks like a tower of its own.
 */
export function isolateShafts(
  hosts: ReadonlyMap<number, number>,
  styles: HouseStyles,
): HouseStyles {
  const fitted: Record<string, HouseStyles[string]> = { ...styles };
  for (const [shaft, host] of hosts) {
    const [material, colour, roof] = styles[host] as HouseStyles[string];
    fitted[shaft] = [material, colour, roof, 0, 0, false, null];
  }
  return fitted;
}

/**
 * Gives the roof of each shaft the colour of the largest part of the roof of its house. The meshes
 * must still have their index; chimneys, gutters and other details keep their colours.
 */
export function matchShaftRoofs(roofs: readonly Mesh[], hosts: ReadonlyMap<number, number>): void {
  const parts = roofs.flatMap(({ geometry }) => {
    const {
      position,
      color,
      _building: ids,
    } = geometry.attributes as Partial<Record<string, BufferAttribute>>;
    const index = geometry.getIndex();
    // Plain arrays, because these loops read every corner of every roof while the game loads.
    return position && color && ids && index
      ? [{ position, color, ids: ids.array, index: index.array }]
      : [];
  });
  const areas = new Map([...hosts.values()].map((host) => [host, new Map<string, number>()]));
  const triangle = new Triangle();
  const colour = new Vector4();
  // The vertices of a building follow each other, so its number is looked up only when it changes.
  for (const { position, color, ids, index } of parts) {
    let id = NaN;
    let colours: Map<string, number> | undefined;
    for (let i = 0; i < index.length; i += 3) {
      const vertex = index[i] as number;
      if (ids[vertex] !== id) {
        id = ids[vertex] as number;
        colours = areas.get(id);
      }
      if (!colours || color.getW(vertex) < ACCESSORY_ALPHA) continue;
      triangle.setFromAttributeAndIndices(
        position,
        vertex,
        index[i + 1] as number,
        index[i + 2] as number,
      );
      const key = colour.fromBufferAttribute(color, vertex).toArray().join();
      colours.set(key, (colours.get(key) ?? 0) + triangle.getArea());
    }
  }
  const paints = new Map<number, Vector4>();
  for (const [shaft, host] of hosts) {
    const [largest] = [...(areas.get(host) as Map<string, number>)].sort(([, a], [, b]) => b - a);
    if (host !== shaft && largest)
      paints.set(shaft, new Vector4().fromArray(largest[0].split(",").map(Number)));
  }
  for (const { color, ids } of parts) {
    let id = NaN;
    let paint: Vector4 | undefined;
    for (let vertex = 0; vertex < ids.length; vertex++) {
      if (ids[vertex] !== id) {
        id = ids[vertex] as number;
        paint = paints.get(id);
      }
      if (paint && color.getW(vertex) >= ACCESSORY_ALPHA)
        color.setXYZW(vertex, paint.x, paint.y, paint.z, paint.w);
    }
  }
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
  /** Lowers the edge from a to b when it is the lower one of its triangle. */
  function sink(a: number, b: number) {
    const ax = at(a, 0);
    const az = at(a, 2);
    const dx = at(b, 0) - ax;
    const dz = at(b, 2) - az;
    const steps = Math.ceil(Math.hypot(dx, dz)) || 1;
    let ground = Infinity;
    for (let step = 0; step <= steps; step++) {
      ground = Math.min(ground, groundAt(ax + (dx * step) / steps, az + (dz * step) / steps));
    }
    drop[a] = Math.max(drop[a] as number, at(a, 1) - ground + BURIED);
    drop[b] = Math.max(drop[b] as number, at(b, 1) - ground + BURIED);
  }
  for (let i = 0; i < array.length; i += 3) {
    const a = array[i] as number;
    const b = array[i + 1] as number;
    const c = array[i + 2] as number;
    const ay = at(a, 1);
    const by = at(b, 1);
    const cy = at(c, 1);
    // An edge is a lower one when the third corner lies above both of its ends.
    if (cy - FOOT > Math.max(ay, by)) sink(a, b);
    if (ay - FOOT > Math.max(by, cy)) sink(b, c);
    if (by - FOOT > Math.max(cy, ay)) sink(c, a);
  }
  for (const [vertex, down] of drop.entries()) {
    if (down > 0) position.setY(vertex, position.getY(vertex) - down);
  }
}

/** The casing above a door (facadeMaterial.ts), in m. */
const CASING = 0.08;

/**
 * How far a door moves up the wall when the ground in front of it lies `ground` metres above the
 * base and the wall is `top` metres high there. Ground up to `hidden` metres above the base hides no
 * part of the door. Undefined when more than half of the door would still be in the ground.
 */
export function doorLift(
  ground: number,
  top: number,
  { sill, height, hidden }: Readonly<Record<"sill" | "height" | "hidden", number>>,
): number | undefined {
  const room = Math.max(0, top - sill - height - CASING);
  const lift = Math.min(room, Math.max(0, ground - hidden));
  return ground - lift - sill > height / 2 ? undefined : lift;
}
