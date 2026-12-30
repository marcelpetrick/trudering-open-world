// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Level of detail of the buildings (REQ-001, tech.md B36). Every building always draws its walls
 * and roof planes. The small parts (chimneys, dormers, gutters, eave boards, parapets, plinths
 * and steps) are drawn only near the camera.
 *
 * Each mesh keeps its vertex buffer and stays one draw call: an index sorts the triangles by map
 * square, in each square the plain ones first and then the small parts. A picture draws the squares
 * in view only (ranges.ts), and the index never changes. The shadow cells read the vertex buffer,
 * so the near shadows do not change.
 */
import { BufferAttribute, Vector3, type Mesh } from "three";
import type { BuildingMaterials } from "./buildings";
import { sortByCell, type MeshCell } from "./cells";
import { placesOf, travelled, type Eye, type Place } from "./eyes";
import { cullRanges, outside, type DrawRange } from "./ranges";

/** Edge of a square cell that is drawn, and whose small parts switch, together, in metres. */
export const DETAIL_CELL = 100;
/** The small parts of a cell are drawn when the camera is this close to its edge, in metres. */
export const DETAIL_DISTANCE = 600;
/** They stay until the camera is this much farther away, so a cell at the limit does not flicker. */
export const DETAIL_HYSTERESIS = 50;

/** The roof details carry this alpha or less in their vertex colour (pipeline/details.py). */
export const ACCESSORY_ALPHA = 253.5 / 255;
/** Height of the board below an eave, in metres (FASCIA in pipeline/details.py). */
const FASCIA = 0.12;

/** Tells whether a triangle, counted from the start of the vertex buffer, is a small part. */
type IsDetail = (triangle: number) => boolean;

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
function roofDetail({ geometry: { attributes }, matrixWorld }: Mesh): IsDetail {
  const color = attributes.color as BufferAttribute | undefined;
  const position = attributes.position as BufferAttribute;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  return (triangle) => {
    const vertex = 3 * triangle;
    if (color && color.getW(vertex) < ACCESSORY_ALPHA) return true;
    a.fromBufferAttribute(position, vertex).applyMatrix4(matrixWorld);
    b.fromBufferAttribute(position, vertex + 1).applyMatrix4(matrixWorld);
    c.fromBufferAttribute(position, vertex + 2).applyMatrix4(matrixWorld);
    const normal = edgeA.subVectors(b, a).cross(edgeB.subVectors(c, a)).normalize();
    return normal.y < -0.1 || fasciaEdge(a, b) || fasciaEdge(b, c) || fasciaEdge(c, a);
  };
}

/** The parapets of the flat roofs: the pipeline gives them the wall number -1. */
function wallDetail({ geometry: { attributes } }: Mesh): IsDetail {
  const wall = attributes._wall as BufferAttribute | undefined;
  return (triangle) => wall?.getX(3 * triangle) === -1;
}

/** The test for the small parts of a mesh; undefined for a mesh that is no building part. */
function detailTest(mesh: Mesh, materials: BuildingMaterials): IsDetail | undefined {
  if (mesh.material === materials.walls) return wallDetail(mesh);
  if (mesh.material === materials.roofs) return roofDetail(mesh);
  return mesh.material === materials.plinths ? () => true : undefined;
}

/** A square of one mesh. */
interface Square extends DrawRange {
  readonly cell: MeshCell;
  count: number;
  near: boolean;
}

/** Sorts the triangles of a mesh by square and draws the squares in view only. */
function split(mesh: Mesh, isDetail: IsDetail): Square[] {
  mesh.updateWorldMatrix(true, false);
  const position = mesh.geometry.getAttribute("position").array;
  const matrix = mesh.matrixWorld.elements;
  const { index, cells } = sortByCell(position, undefined, DETAIL_CELL, { matrix, isDetail });
  mesh.geometry.setIndex(new BufferAttribute(index, 1));
  const squares = cells.map((cell) => {
    return { cell, start: cell.start, box: cell.box, count: cell.count, near: true };
  });
  cullRanges(mesh, squares);
  return squares;
}

/** Whether the nearest edge of a cell is within `reach` of a point on the ground. */
function within(cell: MeshCell, { x, z }: Place, reach: number): boolean {
  const west = cell.x * DETAIL_CELL;
  const north = cell.z * DETAIL_CELL;
  const dx = outside(x, west, west + DETAIL_CELL);
  const dz = outside(z, north, north + DETAIL_CELL);
  return dx * dx + dz * dz <= reach * reach;
}

/**
 * Splits the flattened building meshes (prepareLookBuildings) into squares with plain and small
 * parts. Until the first update every part in view is drawn.
 */
export function createBuildingLod(meshes: readonly Mesh[], materials: BuildingMaterials) {
  const parts = meshes.flatMap((mesh) => {
    const isDetail = detailTest(mesh, materials);
    return isDetail ? [{ mesh, squares: split(mesh, isDetail) }] : [];
  });

  let last: readonly Place[] = [];
  return {
    /**
     * Shows the small parts around the camera (x, z) and around those of the `others` (REQ-104); call
     * it every frame, it is cheap.
     */
    update: (x: number, z: number, others?: readonly Eye[]) => {
      const places = placesOf(x, z, others);
      const way = travelled(last, places);
      if (way === 0) return;
      // After a jump the old view must not matter: each camera place gives one picture.
      const jumped = way > DETAIL_HYSTERESIS;
      last = places;
      for (const { mesh, squares } of parts) {
        for (const square of squares) {
          const reach = DETAIL_DISTANCE + (square.near && !jumped ? DETAIL_HYSTERESIS : 0);
          square.near = places.some((place) => within(square.cell, place, reach));
          square.count = square.near ? square.cell.count : square.cell.plain;
        }
        mesh.visible = squares.some(({ count }) => count > 0);
      }
    },
  };
}
