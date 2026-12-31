// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the arches of the city race and the chequered line on the road below the first one.
import {
  Color,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
  type BufferGeometry,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { VEHICLES } from "../../../../../src/car/spec";
import {
  archMaterials,
  buildArches,
  CLEAR_HEIGHT,
  LINE_LIFT,
} from "../../../../../src/modes/cityRace/view/arches";
import { CITY_COURSE } from "../../../../../src/modes/cityRace/course";
import type { ArchPlace } from "../../../../../src/modes/cityRace/view/contract";

const GATES: readonly ArchPlace[] = [
  { x: 0, z: 0, heading: 0, width: 6, road: 4 },
  { x: 100, z: 0, heading: Math.PI / 2, width: 4.8 },
  { x: 100, z: 200, heading: Math.PI, width: 5.4 },
];
/** A slope: the ground rises by 10 cm for each metre to the east. */
const groundAt = (x: number) => x / 10;

function built(gates = GATES) {
  const materials = archMaterials();
  const arches = buildArches(gates, groundAt, materials);
  const [frame, line] = arches.group.children.filter(
    (child): child is Mesh => child instanceof Mesh,
  );
  if (!frame || !line) throw new Error("not two meshes");
  return { materials, arches, frame, line };
}

const points = (geometry: BufferGeometry) => {
  const { array } = geometry.getAttribute("position");
  return Array.from({ length: array.length / 3 }, (_, i) => new Vector3().fromArray(array, 3 * i));
};

/** The colour that somebody sees who looks along a way at a place of the frame. */
function seen(frame: Mesh, from: Vector3, to: Vector3): string | undefined {
  const [hit] = new Raycaster(from, to.clone().sub(from).normalize()).intersectObject(frame);
  if (!hit?.face) return undefined;
  const colours = frame.geometry.getAttribute("color");
  return new Color().fromBufferAttribute(colours, hit.face.a).getHexString();
}
describe("the arches", () => {
  it("are two draw calls for the whole course, and need no more for more gates", () => {
    const { arches, frame, line, materials } = built();
    expect(arches.group.children).toEqual([frame, line]);
    expect([frame.material, line.material]).toEqual([materials.frame, materials.line]);
    for (const mesh of [frame, line]) {
      expect(mesh).toBeInstanceOf(Mesh);
      expect([mesh.castShadow, mesh.frustumCulled]).toEqual([false, false]);
    }
  });

  it("have square fields on the banner at each width of the course, and a whole number of them", () => {
    for (const { width, road } of CITY_COURSE.gates) {
      const { frame } = built([{ x: 0, z: 0, heading: 0, width, road }]);
      const banner = points(frame.geometry).filter(({ y }) => y > CLEAR_HEIGHT + 0.01);
      const lines = (axis: "x" | "y") =>
        [...new Set(banner.map((point) => point[axis].toFixed(3)))]
          .map(Number)
          .toSorted((one, other) => one - other);
      const across = lines("x");
      expect([across[0], across.at(-1)]).toEqual([-(width / 2 + 0.5), width / 2 + 0.5]);
      for (const [index, x] of across.slice(1).entries())
        expect(x - (across[index] as number)).toBeCloseTo(0.5, 2);
      expect(lines("y")).toEqual([5.7, 6.2, 6.7]);
    }
  });

  it("stand beside the way on the ground, and every vehicle fits below", () => {
    for (const { height } of VEHICLES) expect(height).toBeLessThan(CLEAR_HEIGHT - 0.5);
    const { frame } = built();
    // The first gate crosses the way +z, so its posts stand at x = -3 and 3.
    const first = points(frame.geometry).filter(({ x }) => x < 50);
    const between = first.filter(({ x }) => Math.abs(x) < 2.9);
    expect(Math.min(...between.map(({ y }) => y))).toBeGreaterThan(CLEAR_HEIGHT - 0.01);
    expect(Math.min(...first.map(({ x }) => x))).toBeCloseTo(-3.5, 5);
    expect(Math.max(...first.map(({ x }) => x))).toBeCloseTo(3.5, 5);
    // A post goes into the slope, so none hangs in the air.
    expect(Math.min(...first.map(({ y }) => y))).toBeLessThan(-1);
  });

  it("have a chequered banner, and the checkpoints their number in the middle of it, from both sides", () => {
    const { frame } = built();
    /** Rows of the board as somebody reads it who stands on that side; `span` is its middle part. */
    const colours = (gate: number, side: number, span: number) => {
      const { x, z, heading } = GATES[gate] as ArchPlace;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      return [0.3, 0.52, 0.75, 0.98, 1.2].map((up) =>
        Array.from({ length: 21 }, (_, column) => {
          const across = side * (column / 20 - 0.5) * span;
          const y = groundAt(x) + CLEAR_HEIGHT + up;
          const at = new Vector3(x + across * cos, y, z - across * sin);
          const from = at.clone().add(new Vector3(side * sin * 5, 0, side * cos * 5));
          return seen(frame, from, at);
        }),
      );
    };
    const start = colours(0, 1, 5.9);
    expect(new Set(start.flat()).size).toBe(2);
    // One cell is as dark as its neighbour is light.
    expect(start[0]?.[1]).not.toBe(start[2]?.[1]);
    for (const gate of [1, 2]) {
      // Beside the number the banner is that of the start.
      const banner = colours(gate, 1, 4.6);
      for (const end of [0, 20]) {
        expect(new Set(banner.map((row) => row[end])).size).toBe(2);
        expect(banner[0]?.[end]).not.toBe(banner[2]?.[end]);
      }
      expect(new Set(banner[0]?.slice(0, 6)).size).toBe(2);
      // The plate behind the number is dark up to its rim.
      const plate = colours(gate, 1, 0.7);
      expect(new Set(plate.flatMap((row) => [row[0], row[20]])).size).toBe(1);
      const front = colours(gate, 1, 1);
      expect(new Set(front.flat()).size).toBe(2);
      // Read from the left to the right, both sides are the same.
      expect(colours(gate, -1, 1)).toEqual(front);
    }
    expect(colours(1, 1, 1)).not.toEqual(colours(2, 1, 1));
  });

  it("are black and white all over, also the posts, and show no other colour", () => {
    const { frame } = built();
    const { array } = frame.geometry.getAttribute("color");
    for (let i = 0; i < array.length; i += 3) {
      const [r, g, b] = [array[i], array[i + 1], array[i + 2]] as [number, number, number];
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.1);
    }
    // Up a post of the first gate, and across it.
    const post = (x: number, y: number) =>
      seen(frame, new Vector3(x, groundAt(0) + y, 5), new Vector3(x, groundAt(0) + y, 0));
    for (const side of [-1, 1]) {
      const [inner, outer] = [side * 3.12, side * 3.38];
      expect(post(inner, 0.1)).not.toBe(post(inner, 0.4));
      expect(post(inner, 0.1)).not.toBe(post(outer, 0.1));
      expect(post(inner, 0.1)).toBe(post(outer, 0.4));
    }
  });

  it("say where a racer has to go: the board above the middle of the way", () => {
    const { arches } = built();
    const { x, y, z } = arches.aimOf(1);
    expect([x, z]).toEqual([100, 0]);
    expect(y).toBeCloseTo(10 + CLEAR_HEIGHT + 0.75, 6);
  });

  it("free what they made, but not the materials", () => {
    const { arches, frame, line, materials } = built();
    const freed = vi.fn();
    const kept = vi.fn();
    for (const { geometry } of [frame, line]) geometry.addEventListener("dispose", freed);
    for (const material of Object.values(materials)) material.addEventListener("dispose", kept);
    new Mesh().add(arches.group);
    arches.free();
    expect([freed.mock.calls.length, kept.mock.calls.length, arches.group.parent]).toEqual([
      ...[2, 0, null],
    ]);
  });
});

describe("the chequered line", () => {
  it("lies on the road from kerb to kerb, not on the sidewalks below the arch, and follows the ground", () => {
    const { line } = built();
    const all = points(line.geometry);
    expect(Math.min(...all.map(({ x }) => x))).toBeCloseTo(-2, 5);
    expect(Math.max(...all.map(({ x }) => x))).toBeCloseTo(2, 5);
    for (const { x, y } of all) expect(y).toBeCloseTo(groundAt(x) + LINE_LIFT, 5);
    // No cell is wider than half a metre, so a bent road does not come through.
    expect(new Set(all.map(({ x }) => x.toFixed(3))).size).toBeGreaterThanOrEqual(9);
  });

  it("reaches from post to post when nobody says where the kerbs are", () => {
    const { line } = built([{ x: 0, z: 0, heading: 0, width: 6 }]);
    const across = points(line.geometry).map(({ x }) => x);
    expect([Math.min(...across), Math.max(...across)]).toEqual([-3, 3]);
  });

  it("is black and white in turns, and faces up", () => {
    const { line } = built();
    const down = new Vector3(0, -1, 0);
    const colourAt = (x: number, z: number) => {
      const [hit] = new Raycaster(new Vector3(x, 9, z), down).intersectObject(line);
      const colours = line.geometry.getAttribute("color");
      return hit?.face && Number(colours.getX(hit.face.a).toFixed(2));
    };
    const row = [0, 1, 2, 3].map((cell) => colourAt(-1.75 + cell * 0.5, 0.25));
    const next = [0, 1, 2, 3].map((cell) => colourAt(-1.75 + cell * 0.5, -0.25));
    expect(row).toEqual([next[1], next[0], next[1], next[0]]);
    expect(row[0]).not.toBe(row[1]);
    const camera = new PerspectiveCamera();
    expect(camera.layers.test(line.layers)).toBe(true);
  });

  it("lies over the road without flicker", () => {
    const { line } = archMaterials();
    expect([line.polygonOffset, line.polygonOffsetFactor < -2, line.transparent]).toEqual([
      ...[true, true, true],
    ]);
    expect(archMaterials().frame).toBeInstanceOf(MeshBasicMaterial);
  });
});
