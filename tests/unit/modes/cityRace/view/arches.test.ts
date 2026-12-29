// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the arches of the city race and the chequered line on the road below the first one.
import {
  Color,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { VEHICLES } from "../../../../../src/car/spec";
import {
  archMaterials,
  buildArches,
  CLEAR_HEIGHT,
  LAMP_COLOURS,
  LINE_LIFT,
} from "../../../../../src/modes/cityRace/view/arches";
import type { ArchPlace } from "../../../../../src/modes/cityRace/view/contract";

const GATES: readonly ArchPlace[] = [
  { x: 0, z: 0, heading: 0, width: 6 },
  { x: 100, z: 0, heading: Math.PI / 2, width: 4.8 },
  { x: 100, z: 200, heading: Math.PI, width: 5.4 },
];
/** A slope: the ground rises by 10 cm for each metre to the east. */
const groundAt = (x: number) => x / 10;

function built() {
  const materials = archMaterials();
  const arches = buildArches(GATES, groundAt, materials);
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
const hex = (colour: number) => new Color(colour).getHexString();

/** What the lamps of an arch show, from the front and from the back: the upper and the lower strip. */
function lampsOf(frame: Mesh, gate: number) {
  const { x, z, heading } = GATES[gate] as ArchPlace;
  const way = new Vector3(Math.sin(heading), 0, Math.cos(heading));
  const heights = [CLEAR_HEIGHT + 1.35, CLEAR_HEIGHT + 0.1];
  return [-1, 1].map((side) =>
    heights.map((height) => {
      const at = new Vector3(x, groundAt(x) + height, z);
      return seen(frame, at.clone().addScaledVector(way, side * 5), at);
    }),
  );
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

  it("stand from kerb to kerb on the ground, and every vehicle fits below", () => {
    for (const { height } of VEHICLES) expect(height).toBeLessThan(CLEAR_HEIGHT - 0.5);
    const { frame } = built();
    // The first gate crosses the way +z, so its posts stand at x = -3 and 3.
    const first = points(frame.geometry).filter(({ x }) => x < 50);
    const between = first.filter(({ x }) => Math.abs(x) < 2.9);
    expect(Math.min(...between.map(({ y }) => y))).toBeGreaterThan(CLEAR_HEIGHT - 0.4);
    expect(Math.min(...first.map(({ x }) => x))).toBeCloseTo(-3.32, 5);
    expect(Math.max(...first.map(({ x }) => x))).toBeCloseTo(3.32, 5);
    // A post goes into the slope, so none hangs in the air.
    expect(Math.min(...first.map(({ y }) => y))).toBeLessThan(-1);
  });

  it("have a chequered banner at the start, and their number at the others, from both sides", () => {
    const { frame } = built();
    /** Rows of the board as somebody reads it who stands on that side; `span` is its middle part. */
    const colours = (gate: number, side: number, span: number) => {
      const { x, z, heading } = GATES[gate] as ArchPlace;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      return [0.32, 0.52, 0.72, 0.92, 1.12].map((up) =>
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
    expect(start[0]?.[1]).not.toBe(start.at(-1)?.[1]);
    for (const gate of [1, 2]) {
      const front = colours(gate, 1, 1);
      expect(new Set(front.flat()).size).toBe(2);
      // Read from the left to the right, both sides are the same.
      expect(colours(gate, -1, 1)).toEqual(front);
    }
    expect(colours(1, 1, 1)).not.toEqual(colours(2, 1, 1));
  });

  it("light the strip of each racer at their next arch, on both sides", () => {
    const { arches, frame } = built();
    const { red, blue, off } = LAMP_COLOURS;
    const at = (gate: number) => lampsOf(frame, gate);
    const both = (upper: number, lower: number) => [
      [hex(upper), hex(lower)],
      [hex(upper), hex(lower)],
    ];
    arches.show([1, 2]);
    expect([0, 1, 2].map(at)).toEqual([both(off, off), both(red, off), both(off, blue)]);
    // Both racers want the same arch.
    arches.show([1, 1]);
    expect([0, 1, 2].map(at)).toEqual([both(off, off), both(red, blue), both(off, off)]);
    // One has finished, and the other goes on.
    arches.show([undefined, 0]);
    expect([0, 1, 2].map(at)).toEqual([both(off, blue), both(off, off), both(off, off)]);
  });

  it("send new colours to the graphics card only when an arch changes", () => {
    const { arches, frame } = built();
    const version = () => (frame.geometry.getAttribute("color") as BufferAttribute).version;
    arches.show([1, 1]);
    const before = version();
    arches.show([1, 1]);
    expect(version()).toBe(before);
    arches.show([1, 2]);
    expect(version()).toBeGreaterThan(before);
  });

  it("say where a racer has to go: the board above the middle of the way", () => {
    const { arches } = built();
    const { x, y, z } = arches.aimOf(1);
    expect([x, z]).toEqual([100, 0]);
    expect(y).toBeCloseTo(10 + CLEAR_HEIGHT + 0.725, 6);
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
  it("lies on the road from kerb to kerb and follows the ground", () => {
    const { line } = built();
    const all = points(line.geometry);
    expect(Math.min(...all.map(({ x }) => x))).toBeCloseTo(-3, 5);
    expect(Math.max(...all.map(({ x }) => x))).toBeCloseTo(3, 5);
    for (const { x, y } of all) expect(y).toBeCloseTo(groundAt(x) + LINE_LIFT, 5);
    // No cell is wider than half a metre, so a bent road does not come through.
    expect(new Set(all.map(({ x }) => x.toFixed(3))).size).toBeGreaterThanOrEqual(13);
  });

  it("is black and white in turns, and faces up", () => {
    const { line } = built();
    const down = new Vector3(0, -1, 0);
    const colourAt = (x: number, z: number) => {
      const [hit] = new Raycaster(new Vector3(x, 9, z), down).intersectObject(line);
      const colours = line.geometry.getAttribute("color");
      return hit?.face && Number(colours.getX(hit.face.a).toFixed(2));
    };
    const row = [0, 1, 2, 3].map((cell) => colourAt(-2.75 + cell * 0.5, 0.25));
    const next = [0, 1, 2, 3].map((cell) => colourAt(-2.75 + cell * 0.5, -0.25));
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
