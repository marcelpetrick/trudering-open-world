// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Color,
  Float32BufferAttribute,
  Uint8BufferAttribute,
  Vector3,
  type BufferAttribute,
  type Mesh,
} from "three";
import { facadeColor, windowGrid } from "./facade";
import { doorLift, type GroundAt } from "./houseFit";
import { buildingSeed } from "./houseRules";
import { BALCONIES, PUBLIC_USE, SHUTTERS, WALL_MATERIALS, type HouseStyles } from "./houseStyle";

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

/** Height of the lower edge of a house door and of a garage door above the base, in metres. */
export const DOOR_SILL = 0.4;
export const GARAGE_SILL = 0.04;

/** The step is this much wider than the door on each side, and this deep, in metres. */
const STEP_ASIDE = 0.15;
const STEP_DEPTH = 0.43;

/** The ground up to this height above the base (m) is hidden by the step below a house door. */
const HIDDEN_STEP = 0.3;

/** A public building has this much more than its whole storeys, for its windows at night (REQ-075). */
export const PUBLIC_MARK = 0.25;

/** A downpipe runs this far from the end of its wall (REQ-079), in metres. */
export const PIPE_ASIDE = 0.16;
/** Half the width of a downpipe with its clips, in metres. */
export const PIPE_HALF = 0.062;
/** The shortest and the lowest wall with a downpipe, in metres. */
const PIPE_WALL = { width: 4, height: 2.4 };
/** The ends and the ridge of a level eave differ by less than this, in metres. */
const LEVEL = 0.15;

/**
 * How far the windows reach from the middle of their bay with their sills, rails and shutters, in
 * metres: the widths that facadeMaterial.ts draws, for the bays of a wall with a downpipe.
 */
function windowReach(style: HouseStyles[string], bay: number, seed: number): number {
  const [material, , , storeys, details] = style;
  const pick = (seed * 0.618034 + 0.7548777) % 1;
  const large = material === "concrete";
  const half = large ? Math.min(1.3, bay * 0.41) : Math.min(0.5 + 0.2 * pick, bay * 0.3);
  if (details & SHUTTERS) return 2 * Math.min(half, bay * 0.25 - 0.05) + 0.03;
  return half + (details & BALCONIES && storeys > 1 ? 0.07 : 0.06);
}

/**
 * REQ-079: the place of the downpipe along a wall, or 0 without one. A gutter ends only above a wall
 * with a level eave: below a gable and a slope there is none. It needs `free` metres of plain wall
 * at the end, or it would run across a window, a rail or a shutter.
 */
function downpipe(
  corners: readonly (readonly [u: number, y: number])[],
  seed: number,
  free: number,
): number {
  if (free < PIPE_ASIDE + PIPE_HALF) return 0;
  const along = corners.map(([u]) => u);
  const [start, end] = [Math.min(...along), Math.max(...along)];
  const topAt = (at: number) =>
    Math.max(...corners.filter(([u]) => Math.abs(u - at) < 0.01).map(([, y]) => y));
  const heights = corners.map(([, y]) => y);
  const top = Math.max(...heights);
  const tall = top - Math.min(...heights) >= PIPE_WALL.height;
  if (!tall || end - start < PIPE_WALL.width) return 0;
  if (top - Math.min(topAt(start), topAt(end)) > LEVEL) return 0;
  return seed % 2 ? end - start - PIPE_ASIDE : PIPE_ASIDE;
}

/** The step below a door at `origin`, 40 cm high; its front and sides go down to `foot`. */
function doorstep(steps: number[], origin: Vector3, tangent: Vector3, width: number, foot: number) {
  const offset = tangent.clone().multiplyScalar(width / 2 + STEP_ASIDE);
  const out = new Vector3(-tangent.z, 0, tangent.x).multiplyScalar(STEP_DEPTH);
  const left = origin.clone().sub(offset);
  const right = origin.clone().add(offset);
  const backLeft = left.clone().setY(left.y + 0.4);
  const backRight = right.clone().setY(right.y + 0.4);
  const frontLeft = backLeft.clone().add(out);
  const frontRight = backRight.clone().add(out);
  const wallLeft = left.clone().setY(foot);
  const wallRight = right.clone().setY(foot);
  const bottomLeft = wallLeft.clone().add(out);
  const bottomRight = wallRight.clone().add(out);
  for (const point of [
    backLeft,
    frontLeft,
    frontRight,
    backLeft,
    frontRight,
    backRight,
    frontLeft,
    bottomLeft,
    bottomRight,
    frontLeft,
    bottomRight,
    frontRight,
    backLeft,
    wallLeft,
    bottomLeft,
    backLeft,
    bottomLeft,
    frontLeft,
    backRight,
    bottomRight,
    wallRight,
    backRight,
    frontRight,
    bottomRight,
  ]) {
    steps.push(point.x, point.y, point.z);
  }
}

/**
 * Prepares a static indexed wall mesh before it is flattened for normals.
 * Format 2 supplies per-wall UV and per-building IDs/storeys. For legacy data,
 * shared triangle indices recover each wall. Common corners share a colour
 * anchor, while window heights come from each wall's own vertical extent.
 * With `groundAt`, a door on a slope moves up to the ground in front of it (A-60).
 */
export function prepareFacadeGeometry(
  mesh: Mesh,
  styles: HouseStyles = {},
  steps: number[] = [],
  groundAt?: GroundAt,
) {
  const geometry = mesh.geometry;
  const index = geometry.getIndex();
  if (!index) throw new Error("Prepare facade coordinates before removing wall indices.");
  const vertices = geometry.getAttribute("position");
  // Legacy data lacks these attributes; getAttribute then returns undefined.
  const uv = geometry.getAttribute("uv") as BufferAttribute | undefined;
  const ids = geometry.getAttribute("_building") as BufferAttribute | undefined;
  const wallIds = geometry.getAttribute("_wall") as BufferAttribute | undefined;
  const storeys = geometry.getAttribute("_storeys") as BufferAttribute | undefined;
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

  // The direction of a wall comes from the normals of all its triangles, the larger ones counting
  // more: the places of the world file are rounded, and that can turn a splinter by many degrees.
  const edgeA = new Vector3();
  const edgeB = new Vector3();
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    const first = index.getX(triangle);
    const { tangent } = walls.get(faces.root(first)) as Wall;
    const origin = points[first] as Vector3;
    edgeA.subVectors(points[index.getX(triangle + 1)] as Vector3, origin);
    edgeB.subVectors(points[index.getX(triangle + 2)] as Vector3, origin);
    const normal = edgeA.cross(edgeB);
    tangent.x += normal.z;
    tangent.z -= normal.x;
  }
  for (const { tangent } of walls.values()) tangent.normalize();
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
  // Finish, shutters, balcony and seed: whole numbers, so the shader can round them safely.
  const finish = new Uint8BufferAttribute(new Uint8Array(points.length * 4), 4);
  // Middle along the wall, width, height (negative for a garage) and lift above the usual place.
  // A wall without a door has the place of its downpipe and three times 0.
  const opening = new Float32BufferAttribute(new Float32Array(points.length * 4), 4);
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
    const style = ids && styles[building];
    const seed = buildingSeed(building);
    const authoredDoor = style ? style[6] : null;
    const door = authoredDoor && wallIds?.getX(first) === authoredDoor[0] ? authoredDoor : null;
    const doorU = door ? door[1] + (uv ? 0 : start) : 0;
    let lift: number | undefined;
    if (style && door) {
      const garage = style[5];
      const heightOf = (vertex: number) =>
        uv?.getY(vertex) ?? (points[vertex] as Vector3).y - baseY;
      const point = (points[first] as Vector3).clone();
      point.y -= heightOf(first);
      point.addScaledVector(tangent, doorU - projectU(first));
      const ground = groundAt?.(point.x - tangent.z * 0.5, point.z + tangent.x * 0.5);
      // Under a gable the lower of the two sides counts.
      const top = Math.min(
        ...[-1, 1].map((side) =>
          Math.max(
            ...indices
              .filter((vertex) => side * (projectU(vertex) - doorU) >= 0)
              .map((vertex) => heightOf(vertex)),
          ),
        ),
      );
      const fit = garage
        ? { sill: GARAGE_SILL, hidden: GARAGE_SILL }
        : { sill: DOOR_SILL, hidden: HIDDEN_STEP };
      const slope = ground === undefined ? 0 : ground - point.y;
      lift = doorLift(slope, top, { ...fit, height: door[3] });
      if (lift !== undefined && !garage) {
        point.y += lift;
        // On lower ground the front and the sides of the step reach 10 cm into it.
        const around = [0, STEP_DEPTH].flatMap((out) =>
          [-1, 0, 1].map((side) => {
            const u = side * (door[2] / 2 + STEP_ASIDE);
            return groundAt?.(
              point.x + tangent.x * u - tangent.z * out,
              point.z + tangent.z * u + tangent.x * out,
            );
          }),
        );
        const foot = Math.min(point.y, ...around.map((height = Infinity) => height - 0.1));
        doorstep(steps, point, tangent, door[2], foot);
      }
    }
    const piped = style && !door && !style[5] && style[3] > 0;
    const pipe =
      piped && wallIds?.getX(first) !== -1
        ? downpipe(
            indices.map((vertex) => [projectU(vertex), (points[vertex] as Vector3).y]),
            seed,
            grid.bayWidth / 2 - windowReach(style, grid.bayWidth, seed),
          )
        : 0;
    if (style) color.setStyle(style[1]);
    else color.setHex(ids ? facadeColor(building, 0) : facadeColor(min.x, min.z));
    for (const vertex of indices) {
      const v = uv?.getY(vertex) ?? (points[vertex] as Vector3).y - baseY;
      layout.setXYZW(
        vertex,
        projectU(vertex) - start,
        v,
        grid.bayWidth,
        style
          ? wallIds?.getX(first) === -1 || style[5]
            ? 0
            : style[3] + (style[4] & PUBLIC_USE ? PUBLIC_MARK : 0)
          : (storeys?.getX(vertex) ?? grid.storeyCount),
      );
      palette.setXYZ(vertex, color.r, color.g, color.b);
      finish.setXYZW(
        vertex,
        style ? WALL_MATERIALS[style[0]] : 0,
        Number(Boolean((style?.[4] ?? 0) & SHUTTERS)),
        Number(Boolean((style?.[4] ?? 0) & BALCONIES)),
        seed,
      );
      if (door && lift !== undefined)
        opening.setXYZW(vertex, doorU - start, door[2], style?.[5] ? -door[3] : door[3], lift);
      else opening.setX(vertex, pipe);
    }
  }
  geometry.setAttribute("lookFacadeLayout", layout);
  geometry.setAttribute("lookFacadeColor", palette);
  geometry.setAttribute("lookWallStyle", finish);
  geometry.setAttribute("lookDoor", opening);
}
