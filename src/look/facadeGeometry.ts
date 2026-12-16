// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, Float32BufferAttribute, Vector3, type Mesh } from "three";
import { facadeColor, windowGrid } from "./facade";

function components(count: number) {
  const parent = Int32Array.from({ length: count }, (_, index) => index);
  function root(index: number): number {
    let current = index;
    while (parent[current] !== current) {
      const next = parent[current] as number;
      parent[current] = parent[next] as number;
      current = next;
    }
    return current;
  }
  return {
    root,
    join(left: number, right: number) {
      parent[root(right)] = root(left);
    },
  };
}

interface Bounds {
  min: Vector3;
  max: Vector3;
}

interface Wall {
  indices: number[];
  tangent: Vector3;
}

/**
 * Prepares a static indexed wall mesh before it is flattened for normals.
 * Format 2 supplies per-wall UV and per-building IDs/storeys. For legacy data,
 * shared triangle indices recover each wall. Common corners share a colour
 * anchor, while window heights come from each wall's own vertical extent.
 */
export function prepareFacadeGeometry(mesh: Mesh) {
  const geometry = mesh.geometry;
  const index = geometry.getIndex();
  if (!index) throw new Error("Prepare facade coordinates before removing wall indices.");
  const vertices = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  const ids = geometry.getAttribute("_building");
  const storeys = geometry.getAttribute("_storeys");
  const points = Array.from({ length: vertices.count }, (_, vertex) =>
    new Vector3().fromBufferAttribute(vertices, vertex).applyMatrix4(mesh.matrixWorld),
  );
  const faces = components(points.length);
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    const first = index.getX(triangle);
    faces.join(first, index.getX(triangle + 1));
    faces.join(first, index.getX(triangle + 2));
  }
  const walls = new Map<number, Wall>();
  points.forEach((_, vertex) => {
    const key = faces.root(vertex);
    const wall = walls.get(key) ?? { indices: [], tangent: new Vector3() };
    wall.indices.push(vertex);
    walls.set(key, wall);
  });

  // Use the triangle normal to project legacy wall coordinates along each face.
  const edgeA = new Vector3();
  const edgeB = new Vector3();
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    const first = index.getX(triangle);
    const wall = walls.get(faces.root(first)) as Wall;
    if (wall.tangent.lengthSq() > 0) continue;
    const origin = points[first] as Vector3;
    edgeA.subVectors(points[index.getX(triangle + 1)] as Vector3, origin);
    edgeB.subVectors(points[index.getX(triangle + 2)] as Vector3, origin);
    const normal = edgeA.cross(edgeB);
    wall.tangent.set(normal.z, 0, -normal.x).normalize();
  }
  const buildings = components(points.length);
  if (!ids) {
    const cornerOwner = new Map<string, number>();
    points.forEach(({ x, y, z }, vertex) => {
      const face = faces.root(vertex);
      buildings.join(face, vertex);
      const key = `${x},${y},${z}`;
      const previous = cornerOwner.get(key);
      if (previous === undefined) cornerOwner.set(key, vertex);
      else buildings.join(previous, vertex);
    });
  }
  const buildingAt = (vertex: number) => ids?.getX(vertex) ?? buildings.root(vertex);
  const bounds = new Map<number, Bounds>();
  points.forEach((point, vertex) => {
    const building = buildingAt(vertex);
    const box = bounds.get(building);
    if (box) {
      box.min.min(point);
      box.max.max(point);
    } else {
      bounds.set(building, { min: point.clone(), max: point.clone() });
    }
  });

  const layout = new Float32BufferAttribute(new Float32Array(points.length * 4), 4);
  const palette = new Float32BufferAttribute(new Float32Array(points.length * 3), 3);
  const color = new Color();
  for (const { indices, tangent } of walls.values()) {
    const first = indices[0] as number;
    const building = buildingAt(first);
    const { min, max } = bounds.get(building) as Bounds;
    const projectU = (vertex: number) =>
      uv?.getX(vertex) ?? (points[vertex] as Vector3).dot(tangent);
    let start = Infinity;
    let end = -Infinity;
    let wallMinY = Infinity;
    let wallMaxY = -Infinity;
    for (const vertex of indices) {
      const u = projectU(vertex);
      const { y } = points[vertex] as Vector3;
      start = Math.min(start, u);
      end = Math.max(end, u);
      wallMinY = Math.min(wallMinY, y);
      wallMaxY = Math.max(wallMaxY, y);
    }
    const baseY = ids ? min.y : wallMinY;
    const height = (ids ? max.y : wallMaxY) - baseY;
    const grid = windowGrid(end - start, height);
    color.setHex(ids ? facadeColor(building, 0) : facadeColor(min.x, min.z));
    for (const vertex of indices) {
      const v = uv?.getY(vertex) ?? (points[vertex] as Vector3).y - baseY;
      layout.setXYZW(
        vertex,
        projectU(vertex) - start,
        v,
        grid.bayWidth,
        storeys?.getX(vertex) ?? grid.storeyCount,
      );
      palette.setXYZ(vertex, color.r, color.g, color.b);
    }
  }
  geometry.setAttribute("lookFacadeLayout", layout);
  geometry.setAttribute("lookFacadeColor", palette);
}
