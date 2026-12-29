// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: the gates as things in the world: where they stand, how each shows, and the arrow.
import {
  Color,
  InstancedMesh,
  Matrix4,
  PerspectiveCamera,
  Vector3,
  type BufferGeometry,
  type Group,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import {
  buildGates,
  CLEAR_HEIGHT,
  GATE_COLOURS,
  gateGeometry,
  gateMaterial,
  inPicture,
  lookOf,
  startGeometry,
  type GateLook,
} from "../../../src/race/gates";
import type { Track } from "../../../src/race/tracks";

const track: Track = {
  id: "short",
  metres: 400,
  width: 10,
  gates: [
    { x: 0, z: 0, heading: 0 },
    { x: 50, z: 50, heading: Math.PI / 2 },
    { x: 100, z: 0, heading: Math.PI },
    { x: 50, z: -50, heading: -Math.PI / 2 },
  ],
};
/** Points of a geometry between two heights. */
function pointsOf(geometry: BufferGeometry) {
  const { array } = geometry.getAttribute("position");
  return Array.from({ length: array.length / 3 }, (_, i) => new Vector3().fromArray(array, 3 * i));
}

/** The three meshes of the gates: the line, the start and the arrow. */
function meshesOf({ children }: Group) {
  const [line, start, arrow, ...more] = children.filter((child) => child instanceof InstancedMesh);
  if (!line || !start || !arrow || more.length > 0) throw new Error("not three meshes");
  return [line, start, arrow] as const;
}

function built() {
  const material = gateMaterial();
  const made = buildGates(track, (x) => x / 10, material);
  const [line, start, arrow] = meshesOf(made.group);
  const matrix = new Matrix4();
  /** Where a gate stands and its colour; undefined while it is hidden. */
  function gate(number: number) {
    const [mesh, index] = number === 4 ? [start, 0] : [line, number - 1];
    mesh.getMatrixAt(index, matrix);
    if (matrix.elements[5] === 0) return undefined;
    const colour = new Color();
    mesh.getColorAt(index, colour);
    const look = Object.entries(GATE_COLOURS).find(([, hex]) => hex === colour.getHex())?.[0];
    const { x, y, z } = new Vector3().setFromMatrixPosition(matrix);
    return { look: look as GateLook, x, y, z };
  }
  return { ...made, material, line, start, arrow, gate };
}

describe("a gate", () => {
  it("is higher than every vehicle, and its way through is free", () => {
    for (const { height } of VEHICLES) expect(height).toBeLessThan(CLEAR_HEIGHT - 0.5);
    for (const make of [gateGeometry, startGeometry]) {
      const points = pointsOf(make(12));
      const high = points.filter(({ x }) => Math.abs(x) < 5.5);
      expect(high.every(({ y }) => y >= CLEAR_HEIGHT - 1e-6)).toBe(true);
      // The posts stand at the ends of the width, and go into a slope.
      expect(Math.min(...points.map(({ y }) => y))).toBe(-2);
      expect(Math.max(...points.map(({ x }) => x))).toBeCloseTo(6.16, 5);
      expect(Math.max(...points.map(({ y }) => y))).toBeCloseTo(CLEAR_HEIGHT + 1.3, 5);
    }
  });

  it("has a dark banner at its back, and a start line with light and dark cells", () => {
    const greys = (geometry: BufferGeometry, wanted: (point: Vector3) => boolean) => {
      const { array } = geometry.getAttribute("color");
      return new Set(
        pointsOf(geometry).flatMap((point, i) =>
          wanted(point) ? [Number((array[3 * i] as number).toFixed(2))] : [],
        ),
      );
    };
    const middle = ({ x }: Vector3) => Math.abs(x) < 5.8;
    expect(greys(startGeometry(10), middle)).toEqual(new Set([1, 0.03]));
    expect(greys(gateGeometry(10), ({ y }) => y < 0)).toEqual(new Set([1]));
    expect(greys(gateGeometry(10), ({ y }) => y > CLEAR_HEIGHT + 1.2)).toEqual(new Set([1, 0.12]));
  });

  it.each<[gate: number, next: number, look: GateLook]>([
    [1, 1, "next"],
    [2, 1, "after"],
    [3, 1, "hidden"],
    [4, 1, "plain"],
    [1, 2, "passed"],
    [4, 3, "after"],
    [4, 4, "next"],
    [3, 4, "passed"],
  ])("number %d shows %d as %s", (gate, next, look) => {
    expect(lookOf(gate, next, 4)).toBe(look);
  });
});

describe("the gates of a race", () => {
  it("stand on the ground in their colours, in three draw calls with one material", () => {
    const { group, show, gate, material } = built();
    show(1);
    expect(group.children).toHaveLength(3);
    for (const mesh of meshesOf(group)) {
      expect(mesh.material).toBe(material);
      expect(mesh.castShadow).toBe(false);
    }
    expect([1, 2, 3, 4].map(gate)).toEqual([
      { look: "next", x: 50, y: 5, z: 50 },
      { look: "after", x: 100, y: 10, z: 0 },
      undefined,
      { look: "plain", x: 0, y: 0, z: 0 },
    ]);
    show(3);
    expect([1, 2, 3, 4].map((number) => gate(number)?.look)).toEqual([
      ...["passed", "passed", "next", "after"],
    ]);
  });

  it("turn towards their way", () => {
    const { line, show } = built();
    show(1);
    const matrix = new Matrix4();
    line.getMatrixAt(0, matrix);
    const way = new Vector3(0, 0, 1).transformDirection(matrix);
    expect([way.x, way.z].map((part) => Number(part.toFixed(6)))).toEqual([1, 0]);
    expect(line.count).toBe(3);
  });

  it("have an arrow that points the way, or hides", () => {
    const { arrow, point } = built();
    point({ x: 1, y: 2, z: 3 }, 0.5, 0);
    expect([arrow.visible, arrow.position.toArray()]).toEqual([true, [1, 2, 3]]);
    point(undefined);
    expect(arrow.visible).toBe(false);
  });

  it.each([
    ["ahead", 0, 0, [0, 0.8, 0.6]],
    ["behind", Math.PI, 0, [0, -0.8, -0.6]],
    ["beside", Math.PI / 2, 0, [1, 0, 0]],
    ["ahead of a camera that has turned", Math.PI / 2, Math.PI / 2, [0.6, 0.8, 0]],
  ])("tilt the arrow for the eye: a gate %s", (_name, way, view, wanted) => {
    const { arrow, point } = built();
    point({ x: 0, y: 0, z: 0 }, way, view);
    const tip = new Vector3(0, 0, 1).applyQuaternion(arrow.quaternion);
    tip.toArray().forEach((part, axis) => {
      expect(part).toBeCloseTo(wanted[axis] ?? NaN, 5);
    });
  });

  it("free what they made, but not the material", () => {
    const { group, free, line, start, arrow, material } = built();
    const freed = vi.fn();
    for (const mesh of [line, start, arrow]) mesh.addEventListener("dispose", freed);
    for (const { geometry } of [line, start, arrow] as readonly { geometry: BufferGeometry }[])
      geometry.addEventListener("dispose", freed);
    const kept = vi.fn();
    material.addEventListener("dispose", kept);
    const scene = built().group;
    scene.add(group);
    free();
    expect([freed.mock.calls.length, kept.mock.calls.length, group.parent]).toEqual([6, 0, null]);
  });
});

it("knows what the camera sees", () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
  camera.lookAt(0, 0, 1);
  camera.updateMatrixWorld();
  expect(inPicture(camera, 0, 0, 50)).toBe(true);
  expect(inPicture(camera, 40, 0, 50)).toBe(false);
  expect(inPicture(camera, 0, 40, 50)).toBe(false);
  expect(inPicture(camera, 0, 0, -50)).toBe(false);
});
