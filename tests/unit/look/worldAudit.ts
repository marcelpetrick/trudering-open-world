// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
/**
 * REQ-033, A-60: finds what stands wrong in the shipped world. The checks are pure, so
 * worldAudit.test.ts tests each one on a small example; worldAudit.real.test.ts runs them on the
 * files of the game. The building checks run twice: on the data and on what the game draws.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  Group,
  Mesh,
  MeshBasicMaterial,
  ShapeUtils,
  Vector2,
  type BufferAttribute,
  type BufferGeometry,
  type Material,
} from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createCollider, parseCollision, type Point } from "../../../src/game/collision";
import { parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { parseTrees } from "../../../src/game/trees";
import { prepareLookBuildings } from "../../../src/look/buildings";
import { DOOR_SILL, GARAGE_SILL } from "../../../src/look/facadeGeometry";
import { repackTrees } from "../../../src/look/format2";
import { localStyles, type OsmRows } from "../../../src/look/houseRules";
import type { HouseStyles } from "../../../src/look/houseStyle";
import { parseRoadGraph, type Lane } from "../../../src/npc/graph";
import { terrainTriangleHeight } from "../../../src/roads/drape";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries } from "../../../src/roads/height";
import { parseSigns } from "../../../src/signs/data";
import { parseStreetLife } from "../../../src/street";
import type { StreetLifeData } from "../../../src/street/furniture";

type Ring = readonly Point[];
type GroundAt = (x: number, z: number) => number;

const next = <T>(list: readonly T[], index: number) => list[(index + 1) % list.length] as T;

/** Area of a ring in m²; positive for the outlines of the world data. */
export function ringArea(ring: Ring): number {
  const [origin] = ring as [Point];
  return (
    ring.reduce((sum, a, i) => {
      const b = next(ring, i);
      return sum + (a.x - origin.x) * (b.z - origin.z) - (b.x - origin.x) * (a.z - origin.z);
    }, 0) / 2
  );
}

/** The highest and the lowest ground at the corners of a building, above its base. */
export function groundRange(ring: Ring, base: number, groundAt: GroundAt) {
  const heights = ring.map(({ x, z }) => groundAt(x, z) - base);
  return { high: Math.max(...heights), low: Math.min(...heights) };
}

type Pair = readonly [number, number];
const pairArea = (points: readonly Pair[]) => ringArea(points.map(([x, z]) => ({ x, z })));

/** The part of a convex polygon inside a triangle, as an area in m². */
function sharedArea(polygon: readonly Pair[], triangle: readonly Pair[]): number {
  const turn = Math.sign(pairArea(triangle));
  let rest = polygon;
  triangle.forEach((p, i) => {
    const q = next(triangle, i);
    const side = ([x, z]: Pair) => turn * ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]));
    rest = rest.flatMap((a, k) => {
      const b = next(rest, k);
      const [sa, sb] = [side(a), side(b)];
      const cut: Pair = [
        a[0] + (sa / (sa - sb)) * (b[0] - a[0]),
        a[1] + (sa / (sa - sb)) * (b[1] - a[1]),
      ];
      return [...(sa >= 0 ? [a] : []), ...(sa * sb < 0 ? [cut] : [])];
    });
  });
  return rest.length > 2 ? Math.abs(pairArea(rest)) : 0;
}

/** Every pair of rings that share more than `least` m². */
export function overlaps(rings: readonly Ring[], least: number) {
  const CELL = 20;
  const cells = new Map<string, number[]>();
  const shapes = rings.map((ring, index) => {
    const xs = ring.map(({ x }) => x);
    const zs = ring.map(({ z }) => z);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as const;
    const [x0, z0, x1, z1] = box.map((value) => Math.floor(value / CELL)) as [
      number,
      number,
      number,
      number,
    ];
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const key = `${x},${z}`;
        cells.set(key, [...(cells.get(key) ?? []), index]);
      }
    }
    const triangles = ShapeUtils.triangulateShape(
      ring.map(({ x, z }) => new Vector2(x, z)),
      [],
    ).map((corners) => corners.map((k): Pair => [xs[k] as number, zs[k] as number]));
    return { box, triangles };
  });
  const pairs = new Set(
    [...cells.values()].flatMap((list) =>
      list.flatMap((a, k) => list.slice(k + 1).map((b) => `${a},${b}`)),
    ),
  );
  return [...pairs].flatMap((pair) => {
    const [a, b] = pair.split(",").map(Number) as [number, number];
    const [first, second] = [shapes[a], shapes[b]] as [
      (typeof shapes)[number],
      (typeof shapes)[number],
    ];
    const [ax0, az0, ax1, az1] = first.box;
    const [bx0, bz0, bx1, bz1] = second.box;
    if (ax0 > bx1 || bx0 > ax1 || az0 > bz1 || bz0 > az1) return [];
    let area = 0;
    for (const s of first.triangles) for (const t of second.triangles) area += sharedArea(s, t);
    return area > least ? [{ a, b, area }] : [];
  });
}

/** The nearest point of the centre lines of the lanes, up to `range` metres away. */
export function createLaneSearch(lanes: readonly Pick<Lane, "xs" | "zs">[], range: number) {
  type Segment = readonly [number, number, number, number];
  const cells = new Map<string, Segment[]>();
  const cell = (value: number) => Math.floor(value / range);
  for (const { xs, zs } of lanes) {
    for (let i = 1; i < xs.length; i++) {
      const [ax, az, bx, bz] = [xs[i - 1], zs[i - 1], xs[i], zs[i]] as unknown as Segment;
      for (let x = cell(Math.min(ax, bx)) - 1; x <= cell(Math.max(ax, bx)) + 1; x++) {
        for (let z = cell(Math.min(az, bz)) - 1; z <= cell(Math.max(az, bz)) + 1; z++) {
          const key = `${x},${z}`;
          const list = cells.get(key);
          if (list) list.push([ax, az, bx, bz]);
          else cells.set(key, [[ax, az, bx, bz]]);
        }
      }
    }
  }
  return (x: number, z: number) => {
    let best: (Point & { distance: number }) | undefined;
    for (const [ax, az, bx, bz] of cells.get(`${cell(x)},${cell(z)}`) ?? []) {
      const [dx, dz] = [bx - ax, bz - az];
      const along = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
      const t = Math.max(0, Math.min(1, along));
      const [px, pz] = [ax + t * dx, az + t * dz];
      const distance = Math.hypot(px - x, pz - z);
      if (distance <= (best?.distance ?? range)) best = { x: px, z: pz, distance };
    }
    return best;
  };
}
export type LaneSearch = ReturnType<typeof createLaneSearch>;

/** Points along a line, at most `step` metres apart, without its end. */
export function along(a: Point, b: Point, step: number): Point[] {
  const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
  return Array.from({ length: count }, (_, k) => ({
    x: a.x + ((b.x - a.x) * k) / count,
    z: a.z + ((b.z - a.z) * k) / count,
  }));
}

/** The smallest distance of an outline from the centre line of a lane, at most the search range. */
export function laneGap(ring: Ring, search: LaneSearch): number {
  const points = ring.flatMap((a, i) => along(a, next(ring, i), 0.25));
  return Math.min(...points.map(({ x, z }) => search(x, z)?.distance ?? Infinity));
}

/** A point on a wall with the unit direction that points away from the house. */
export interface Front extends Point {
  readonly nx: number;
  readonly nz: number;
}

/** True when a wall looks at a lane within reach and no house stands between them. */
export function facesStreet(
  { x, z, nx, nz }: Front,
  search: LaneSearch,
  inside: (x: number, z: number) => boolean,
): boolean {
  const lane = search(x, z);
  if (!lane) return false;
  if (((lane.x - x) * nx + (lane.z - z) * nz) / lane.distance <= 0.5) return false;
  const start = { x: x + nx * 0.5, z: z + nz * 0.5 };
  return along(start, lane, 0.4).every((point) => !inside(point.x, point.z));
}

/** The middles of the walls of an outline that are at least 2 m long. */
export function wallFronts(ring: Ring): Front[] {
  return ring.flatMap((a, i) => {
    const b = next(ring, i);
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 2) return [];
    const [nx, nz] = [(b.z - a.z) / length, (a.x - b.x) / length];
    return [{ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, nx, nz }];
  });
}

/** A drawn door: the middle of its wall side, its lower edge and the way it opens to. */
export interface DrawnDoor extends Front {
  readonly building: number;
  readonly garage: boolean;
  readonly bottom: number;
  readonly width: number;
}

/** The doors as the facade shader draws them (src/look/facadeMaterial.ts), by building number. */
export function drawnDoors(geometry: BufferGeometry): DrawnDoor[] {
  const read = (name: string) => geometry.getAttribute(name) as BufferAttribute;
  const [position, normal, layout, opening, ids] = [
    read("position"),
    read("normal"),
    read("lookFacadeLayout"),
    read("lookDoor"),
    read("_building"),
  ];
  const doors = new Map<number, DrawnDoor>();
  for (let i = 0; i < position.count; i += 3) {
    if (opening.getY(i) <= 0.5 || doors.has(ids.getX(i))) continue;
    // The triangle gives the metres along the wall and up for each metre of the layout.
    const [u, v] = [layout.getX(i), layout.getY(i)];
    const [du, dv] = [layout.getX(i + 1) - u, layout.getY(i + 1) - v];
    const [eu, ev] = [layout.getX(i + 2) - u, layout.getY(i + 2) - v];
    const area = du * ev - dv * eu;
    if (Math.abs(area) < 1e-3) continue;
    const step = opening.getX(i) - u;
    const at = (axis: "getX" | "getZ") =>
      position[axis](i) +
      ((position[axis](i + 1) - position[axis](i)) * ev -
        (position[axis](i + 2) - position[axis](i)) * dv) *
        (step / area);
    const garage = opening.getZ(i) < 0;
    doors.set(ids.getX(i), {
      building: ids.getX(i),
      garage,
      x: at("getX"),
      z: at("getZ"),
      nx: normal.getX(i),
      nz: normal.getZ(i),
      bottom: position.getY(i) - v + (garage ? GARAGE_SILL : DOOR_SILL) + opening.getW(i),
      width: opening.getY(i),
    });
  }
  return [...doors.values()];
}

/**
 * How deep a door stands in the ground half a metre in front of it (m, below 0 for a door above the
 * ground): at its middle and at the deeper one of its two edges.
 */
export function doorDepth(door: DrawnDoor, groundAt: GroundAt) {
  const { x, z, nx, nz, bottom, width } = door;
  const [middle, left, right] = [0, -0.5, 0.5].map((side) => {
    const shift = side * width;
    return groundAt(x + nx * 0.5 + nz * shift, z + nz * 0.5 - nx * shift) - bottom;
  }) as [number, number, number];
  return { middle, edge: Math.max(left, right) };
}

/**
 * Metres of lower plinth and step edges that hang more than 2 cm above the ground, by edge. A
 * slanted edge counts only when no other triangle goes on below it: the side of a step that is
 * a single triangle is open underneath, and the diagonal of a whole side is not.
 */
export function hangingEdges(geometry: BufferGeometry, groundAt: GroundAt) {
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const count = index?.count ?? position.count;
  const corner = (i: number) => {
    const vertex = index?.getX(i) ?? i;
    return { x: position.getX(vertex), y: position.getY(vertex), z: position.getZ(vertex) };
  };
  type Corner = ReturnType<typeof corner>;
  const place = ({ x, y, z }: Corner) => `${x},${y},${z}`;
  const nameOf = (a: Corner, b: Corner) => [place(a), place(b)].sort().join(" ");
  const slanted = new Map<string, number>();
  const lower: { a: Corner; b: Corner; name?: string }[] = [];
  for (let i = 0; i < count; i += 3) {
    const triangle = [corner(i), corner(i + 1), corner(i + 2)];
    triangle.forEach((a, k) => {
      const b = next(triangle, k);
      const top = next(triangle, k + 1);
      if (Math.hypot(b.x - a.x, b.z - a.z) < 1e-3) return;
      // Only the edges of an upright face; their ends may lie at different heights.
      const foot = [a, b].find(({ x, z }) => Math.hypot(top.x - x, top.z - z) < 1e-3);
      if (!foot) return;
      if (Math.max(a.y, b.y) <= top.y - 0.05) {
        lower.push({ a, b });
        return;
      }
      const name = nameOf(a, b);
      slanted.set(name, (slanted.get(name) ?? 0) + 1);
      if (foot.y <= top.y - 0.05) lower.push({ a, b, name });
    });
  }
  return lower.flatMap(({ a, b, name }) => {
    if (name && slanted.get(name) !== 1) return [];
    const points = along(a, b, 1);
    const gap = Math.max(
      ...points.map(({ x, z }, n) => a.y + ((b.y - a.y) * n) / points.length - groundAt(x, z)),
    );
    return gap > 0.02 ? [{ x: a.x, z: a.z, gap }] : [];
  });
}

/** What the walls of the data tell about a building. */
interface Building {
  readonly id: number;
  /** Height of its ground floor in the data. */
  readonly base: number;
  top: number;
}

const folder = new URL("../../../web/public/world/turnerschule/", import.meta.url);
const file = (name: string) => readFileSync(new URL(name, folder));
function binary(name: string) {
  const bytes = file(name);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
const json = (name: string): unknown => JSON.parse(file(name).toString("utf8"));

async function loadBuildings() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(binary("buildings.glb"), "");
  return scene;
}

function parts(scene: Group, name: string): Mesh[] {
  const found: Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof Mesh && ((object as Mesh).material as Material).name === name)
      found.push(object as Mesh);
  });
  return found;
}

/** The buildings in the order of collision.bin, which has one outline for each. */
function readBuildings(scene: Group): Building[] {
  const buildings = new Map<number, Building>();
  for (const { geometry } of parts(scene, "Walls")) {
    const [position, uv, ids] = ["position", "uv", "_building"].map((name) =>
      geometry.getAttribute(name),
    ) as [BufferAttribute, BufferAttribute, BufferAttribute];
    for (let i = 0; i < position.count; i++) {
      const id = ids.getX(i);
      const y = position.getY(i);
      const known = buildings.get(id);
      if (known) known.top = Math.max(known.top, y);
      else buildings.set(id, { id, base: y - uv.getY(i), top: y });
    }
  }
  for (const { geometry } of parts(scene, "Roofs")) {
    const position = geometry.getAttribute("position");
    const ids = geometry.getAttribute("_building");
    const color = geometry.getAttribute("color");
    for (let i = 0; i < position.count; i++) {
      // Chimneys and gutters carry a lower alpha; they do not make a building higher.
      if (color.getW(i) < 253.5 / 255) continue;
      const building = buildings.get(ids.getX(i)) as Building;
      building.top = Math.max(building.top, position.getY(i));
    }
  }
  return [...buildings.values()];
}

/** The shipped world: the data, and the houses and street furniture as the game draws them. */
export async function loadAuditWorld() {
  const manifest = json("manifest.json") as { terrain: TerrainGrid };
  const field = parseTerrain(manifest.terrain, binary("terrain.bin"));
  const groundAt: GroundAt = (x, z) => terrainTriangleHeight(field, x, z);
  const { facades, rows } = JSON.parse(
    gunzipSync(file("building-appearance-osm.json.gz")).toString("utf8"),
  ) as { facades: HouseStyles; rows: OsmRows };
  const styles = localStyles(facades, rows);
  const scene = await loadBuildings();
  const buildings = readBuildings(scene);
  const draw = (group: Group, ground?: GroundAt) => {
    const materials = {
      walls: new MeshBasicMaterial({ name: "Walls" }),
      roofs: new MeshBasicMaterial({ name: "Roofs" }),
      plinths: new MeshBasicMaterial({ name: "Plinths" }),
    };
    const meshes = prepareLookBuildings(group, materials, styles, ground);
    const [walls, plinths] = [materials.walls, materials.plinths].map(
      (material) => (meshes.find((mesh) => mesh.material === material) as Mesh).geometry,
    ) as [BufferGeometry, BufferGeometry];
    return { walls, plinths };
  };
  const rings = parseCollision(binary("collision.bin"));
  const street = json("streetlife.json");
  return {
    groundAt,
    rings,
    buildings,
    styles,
    /** The houses without and with the fit to the ground. */
    plain: draw(scene.clone()),
    drawn: draw(await loadBuildings(), groundAt),
    trees: parseTrees(repackTrees(binary("trees.bin"), binary("tree-landclass.bin"))),
    collider: createCollider(rings, []),
    lanes: parseRoadGraph(json("roadgraph.json")).lanes,
    surfaceAt: createRoadQueries(parseRoads(binary("roads.bin")).meshes, field).surfaceAt,
    streetData: street as StreetLifeData,
    street: parseStreetLife(street),
    names: parseSigns(json("signs.json")).signs,
  };
}
export type AuditWorld = Awaited<ReturnType<typeof loadAuditWorld>>;
