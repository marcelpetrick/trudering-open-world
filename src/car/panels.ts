// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { DOOR_FRONT_Z, DOOR_SEAM_Z, type PanelName } from "./damage";

type Axis = "x" | "y" | "z";
type Cut = readonly [Axis, number, number];
interface Vertex {
  readonly point: Vector3;
  readonly normal: Vector3;
}
type Polygon = Vertex[];

const LEFT: Cut = ["x", 0.72, 1];
const RIGHT: Cut = ["x", -0.72, -1];
const DOOR_BOTTOM: Cut = ["y", 0.36, 1];
const DOOR_FRONT: Cut = ["z", DOOR_FRONT_Z, -1];
const DOOR_REAR: Cut = ["z", -1.42, 1];

export const SHELL_REGIONS: readonly (readonly [PanelName, readonly Cut[]])[] = [
  [
    "frontBumper",
    [
      ["z", 1.77, 1],
      ["y", 0.535, -1],
    ],
  ],
  [
    "rearBumper",
    [
      ["z", -1.77, -1],
      ["y", 0.55, -1],
    ],
  ],
  [
    "bonnet",
    [
      ["z", 0.79, 1],
      ["y", 0.69, 1],
      ["x", -0.72, 1],
      ["x", 0.72, -1],
    ],
  ],
  [
    "boot",
    [
      ["z", -1.53, -1],
      ["y", 0.7, 1],
    ],
  ],
  ["frontLeft", [LEFT, DOOR_BOTTOM, DOOR_FRONT, ["z", DOOR_SEAM_Z, 1]]],
  ["frontRight", [RIGHT, DOOR_BOTTOM, DOOR_FRONT, ["z", DOOR_SEAM_Z, 1]]],
  ["rearLeft", [LEFT, DOOR_BOTTOM, DOOR_REAR, ["z", DOOR_SEAM_Z, -1]]],
  ["rearRight", [RIGHT, DOOR_BOTTOM, DOOR_REAR, ["z", DOOR_SEAM_Z, -1]]],
  ["wingLeft", [LEFT, ["z", DOOR_FRONT_Z, 1]]],
  ["wingRight", [RIGHT, ["z", DOOR_FRONT_Z, 1]]],
];

function split(polygon: Polygon, [axis, edge, sign]: Cut): [Polygon, Polygon] {
  const inside: Polygon = [];
  const outside: Polygon = [];
  for (const [i, current] of polygon.entries()) {
    const next = (polygon[i + 1] ?? polygon[0]) as Vertex;
    const a = (current.point[axis] - edge) * sign;
    const b = (next.point[axis] - edge) * sign;
    (a >= 0 ? inside : outside).push(current);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const t = a / (a - b);
      const vertex = {
        point: current.point.clone().lerp(next.point, t),
        normal: current.normal.clone().lerp(next.normal, t).normalize(),
      };
      inside.push(vertex);
      outside.push(vertex);
    } else if (a === 0 && b < 0) outside.push(current);
    else if (b === 0 && a < 0) outside.push(next);
  }
  return [inside, outside];
}

function take(polygon: Polygon, cuts: readonly Cut[], remainder: Polygon[]): Polygon {
  let inside = polygon;
  for (const cut of cuts) {
    const [passing, outside] = split(inside, cut);
    if (outside.length >= 3) remainder.push(outside);
    inside = passing;
    if (inside.length < 3) break;
  }
  return inside;
}

function pack(polygons: readonly Polygon[]): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  for (const polygon of polygons) {
    const [first, ...rest] = polygon;
    let previous: Vertex | undefined;
    if (!first) continue;
    for (const current of rest) {
      if (previous)
        for (const { point, normal: direction } of [first, previous, current]) {
          position.push(point.x, point.y, point.z);
          normal.push(direction.x, direction.y, direction.z);
          uv.push(point.z, point.y);
        }
      previous = current;
    }
  }
  return new BufferGeometry()
    .setAttribute("position", new Float32BufferAttribute(position, 3))
    .setAttribute("normal", new Float32BufferAttribute(normal, 3))
    .setAttribute("uv", new Float32BufferAttribute(uv, 2));
}

/** Slice the original curved body so the closed doors still follow its wheel arches and shoulders. */
export function splitShell(geometry: BufferGeometry) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const polygons = [];
  for (let start = 0; start < position.count; start += 3) {
    polygons.push(
      [0, 1, 2].map((offset) => ({
        point: new Vector3().fromBufferAttribute(position, start + offset),
        normal: new Vector3().fromBufferAttribute(normal, start + offset),
      })),
    );
  }
  let remaining = polygons;
  const panels = new Map<PanelName, BufferGeometry>();
  for (const [name, cuts] of SHELL_REGIONS) {
    const outside: Polygon[] = [];
    const panel = remaining.map((polygon) => take(polygon, cuts, outside));
    panels.set(name, pack(panel));
    remaining = outside;
  }
  return { fixed: pack(remaining), panels };
}
