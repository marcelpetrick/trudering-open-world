// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Level of detail of the buildings (REQ-001, tech.md B36). Every building always draws its walls
 * and roof planes. The small parts (chimneys, dormers, gutters, eave boards, parapets, plinths
 * and steps) are drawn only near the camera.
 *
 * Each mesh keeps its vertex buffer and stays one draw call: an index lists the plain triangles
 * first and then the small parts of the near cells. The shadow cells read the vertex buffer, so
 * the near shadows do not change.
 */
import { BufferAttribute, Vector3, type BufferGeometry, type Mesh } from "three";
import type { BuildingMaterials } from "./buildings";

/** Edge of a square cell whose small parts switch together, in metres. */
export const DETAIL_CELL = 100;
/** The small parts of a cell are drawn when the camera is this close to its edge, in metres. */
export const DETAIL_DISTANCE = 600;
/** They stay until the camera is this much farther away, so a cell at the limit does not flicker. */
export const DETAIL_HYSTERESIS = 50;

/** The roof details carry this alpha or less in their vertex colour (pipeline/details.py). */
export const ACCESSORY_ALPHA = 253.5 / 255;
/** Height of the board below an eave, in metres (FASCIA in pipeline/details.py). */
const FASCIA = 0.12;

type Corners = readonly [Vector3, Vector3, Vector3];
/** Tells whether the triangle that starts at a vertex is a small part. */
type IsDetail = (vertex: number, corners: Corners) => boolean;

/** True for an edge that runs straight up or down over the height of an eave board. */
function fasciaEdge(a: Vector3, b: Vector3): boolean {
  return (
    Math.abs(a.x - b.x) < 0.001 &&
    Math.abs(a.z - b.z) < 0.001 &&
    Math.abs(Math.abs(a.y - b.y) - FASCIA) < 0.005
  );
}

const edgeA = new Vector3();
const edgeB = new Vector3();

/** The gutters, chimneys and dormers, and the boards below the eaves. */
function roofDetail({ attributes }: BufferGeometry): IsDetail {
  const color = attributes.color as BufferAttribute | undefined;
  return (vertex, [a, b, c]) => {
    if (color && color.getW(vertex) < ACCESSORY_ALPHA) return true;
    const normal = edgeA.subVectors(b, a).cross(edgeB.subVectors(c, a)).normalize();
    return normal.y < -0.1 || fasciaEdge(a, b) || fasciaEdge(b, c) || fasciaEdge(c, a);
  };
}

/** The parapets of the flat roofs: the pipeline gives them the wall number -1. */
function wallDetail({ attributes }: BufferGeometry): IsDetail {
  const wall = attributes._wall as BufferAttribute | undefined;
  return (vertex) => wall?.getX(vertex) === -1;
}

/** The test for the small parts of a mesh; undefined for a mesh that is no building part. */
function detailTest(
  geometry: BufferGeometry,
  material: Mesh["material"],
  materials: BuildingMaterials,
): IsDetail | undefined {
  if (material === materials.walls) return wallDetail(geometry);
  if (material === materials.roofs) return roofDetail(geometry);
  return material === materials.plinths ? () => true : undefined;
}

/** A square cell and its small parts: the vertices of their triangles, for each mesh. */
interface Cell {
  x: number;
  z: number;
  near: boolean;
  details: Map<Mesh, Uint32Array>;
}

/** The mesh with its index, and the length of the plain part at the start of the index. */
interface Part {
  mesh: Mesh;
  index: BufferAttribute;
  /** The values of the index. */
  array: Uint32Array;
  plain: number;
}

/** Sorts the triangles of a flattened mesh: returns the plain ones, adds the others to cells. */
function sortTriangles(mesh: Mesh, isDetail: IsDetail, cells: Map<string, Cell>): number[] {
  const position = mesh.geometry.getAttribute("position");
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  const [a, b, c] = corners;
  const plain: number[] = [];
  const details = new Map<string, number[]>();
  for (let vertex = 0; vertex < position.count; vertex += 3) {
    a.fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(position, vertex + 1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(position, vertex + 2).applyMatrix4(mesh.matrixWorld);
    if (!isDetail(vertex, corners)) {
      plain.push(vertex, vertex + 1, vertex + 2);
      continue;
    }
    const x = Math.floor((a.x + b.x + c.x) / 3 / DETAIL_CELL);
    const z = Math.floor((a.z + b.z + c.z) / 3 / DETAIL_CELL);
    const key = `${x},${z}`;
    if (!cells.has(key)) cells.set(key, { x, z, near: true, details: new Map() });
    const own = details.get(key);
    if (own) own.push(vertex, vertex + 1, vertex + 2);
    else details.set(key, [vertex, vertex + 1, vertex + 2]);
  }
  for (const [key, vertices] of details) {
    cells.get(key)?.details.set(mesh, Uint32Array.from(vertices));
  }
  return plain;
}

/** Horizontal distance from a point to the nearest edge of a cell; 0 inside it. */
function distanceTo(cell: Cell, x: number, z: number): number {
  const west = cell.x * DETAIL_CELL;
  const north = cell.z * DETAIL_CELL;
  return Math.hypot(
    Math.max(west - x, 0, x - west - DETAIL_CELL),
    Math.max(north - z, 0, z - north - DETAIL_CELL),
  );
}

/**
 * Splits the flattened building meshes (prepareLookBuildings) into plain and small parts. Until
 * the first update everything is drawn.
 */
export function createBuildingLod(meshes: readonly Mesh[], materials: BuildingMaterials) {
  const cells = new Map<string, Cell>();
  const parts: Part[] = [];
  for (const mesh of meshes) {
    const isDetail = detailTest(mesh.geometry, mesh.material, materials);
    if (!isDetail) continue;
    mesh.updateWorldMatrix(true, false);
    const count = mesh.geometry.getAttribute("position").count;
    const array = new Uint32Array(count);
    const index = new BufferAttribute(array, 1);
    const plain = sortTriangles(mesh, isDetail, cells);
    array.set(plain);
    mesh.geometry.setIndex(index);
    parts.push({ mesh, index, array, plain: plain.length });
  }

  function draw({ mesh, index, array, plain }: Part) {
    let end = plain;
    for (const { near, details } of cells.values()) {
      const vertices = near && details.get(mesh);
      if (!vertices) continue;
      array.set(vertices, end);
      end += vertices.length;
    }
    mesh.geometry.setDrawRange(0, end);
    mesh.visible = end > 0;
    // An empty range would upload the whole index.
    if (end === plain) return;
    index.clearUpdateRanges();
    index.addUpdateRange(plain, end - plain);
    index.needsUpdate = true;
  }
  parts.forEach(draw);

  let last = { x: Infinity, z: Infinity };
  return {
    /** Shows the small parts around the camera (x, z); call it every frame, it is cheap. */
    update: (x: number, z: number) => {
      // After a jump the old view must not matter: each camera place gives one picture.
      const jumped = !(Math.hypot(x - last.x, z - last.z) <= DETAIL_HYSTERESIS);
      last = { x, z };
      let changed = false;
      for (const cell of cells.values()) {
        const reach = DETAIL_DISTANCE + (cell.near && !jumped ? DETAIL_HYSTERESIS : 0);
        const near = distanceTo(cell, x, z) <= reach;
        changed ||= near !== cell.near;
        cell.near = near;
      }
      if (changed) parts.forEach(draw);
    },
  };
}
