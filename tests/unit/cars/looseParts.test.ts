// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: bumpers, hub caps and glass lie on the road for a while, in one mesh of a fixed size.
import { Color, Group, Matrix4, Quaternion, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CRUMBS, LIE_SECONDS, MOST_PARTS, createLooseParts } from "../../../src/cars/looseParts";
import type { Loose } from "../../../src/cars/wrecks";

const DT = 1 / 60;
const at = { x: 3, y: 1.4, z: 7, heading: 0 };
const bumper: Loose = { kind: "bumper", ...at, length: 1.8 };
const cap: Loose = { kind: "cap", ...at, length: 0 };
const glass: Loose = { kind: "glass", ...at, length: 0 };
const door: Loose = { kind: "door", ...at, length: 1.1 };
const lid: Loose = { kind: "lid", ...at, length: 1.5 };
const PAINT = 0x2d5a96;
const still = { vx: 0, vz: 0 };

function road() {
  const parent = new Group();
  const parts = createLooseParts(parent, () => 1);
  const wait = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) parts.step(DT);
  };
  const part = (i: number) => {
    const matrix = new Matrix4();
    parts.mesh.getMatrixAt(i, matrix);
    const [place, turn, size] = [new Vector3(), new Quaternion(), new Vector3()];
    matrix.decompose(place, turn, size);
    // The long side of a part in the world: the prism stands on its local y axis.
    return { place, size, axis: new Vector3(0, 1, 0).applyQuaternion(turn) };
  };
  /** The colour that a look straight down meets, so far across and ahead of a place; or "road". */
  const seen = (middle: Vector3, heading: number, across: number, ahead: number) => {
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const eye = new Vector3(
      middle.x + across * cos + ahead * sin,
      9,
      middle.z - across * sin + ahead * cos,
    );
    parts.mesh.computeBoundingSphere();
    const ray = new Raycaster(eye, new Vector3(0, -1, 0));
    const [hit] = ray.intersectObject(parts.mesh);
    if (hit?.instanceId === undefined) return "road";
    const colour = new Color();
    parts.mesh.getColorAt(hit.instanceId, colour);
    return colour.getHex() === PAINT ? "paint" : "dark";
  };
  return { parent, parts, wait, part, seen };
}

describe("REQ-068 loose parts on the road", () => {
  it("is one mesh, empty at first", () => {
    const { parent, parts, wait } = road();
    wait(DT);
    expect(parent.children).toEqual([parts.mesh]);
    expect([parts.count, parts.mesh.count]).toEqual([0, 0]);
  });

  it("has its colours from the start, so the first part needs no new shader (REQ-073)", () => {
    expect(road().parts.mesh.instanceColor?.count).toBe(MOST_PARTS);
  });

  it("a bumper in the paint of the car flies on, and then lies flat on the road", () => {
    const { parts, wait, part } = road();
    parts.drop(bumper, { vx: 0, vz: 10 }, PAINT);
    // Its middle, and the two ends that go round the corners of the car.
    expect(parts.mesh.count).toBe(3);
    wait(6);
    const bars = [0, 1, 2].map(part);
    const ends = bars.flatMap(({ place, size, axis }) =>
      [-1, 1].map((side) => place.clone().addScaledVector(axis, (side * size.y) / 2)),
    );
    const far = Math.max(...ends.flatMap((a) => ends.map((b) => a.distanceTo(b))));
    expect(far).toBeCloseTo(1.8, 1);
    for (const [i, { place, axis }] of bars.entries()) {
      const colour = new Color();
      parts.mesh.getColorAt(i, colour);
      expect(colour.getHex()).toBe(PAINT);
      expect(place.y).toBeCloseTo(1.05, 2);
      expect(place.z).toBeGreaterThan(at.z + 1.5);
      expect(Math.abs(axis.y)).toBeLessThan(0.02);
    }
    // It lies still, and nothing is uploaded for it any more.
    const { version } = parts.mesh.instanceMatrix;
    wait(1);
    expect(parts.mesh.instanceMatrix.version).toBe(version);
  });

  it("a hub cap lies on its face, and a lamp gives twelve crumbs of glass", () => {
    const { parts, wait, part } = road();
    parts.drop(cap, still, 0);
    parts.drop(glass, still, 0);
    expect(CRUMBS).toBe(12);
    expect(parts.count).toBe(13);
    wait(6);
    expect(part(0).axis.y).toBeCloseTo(1, 2);
    expect(part(0).size.x).toBeCloseTo(0.38, 5);
    for (let i = 1; i <= 12; i++) {
      expect(part(i).size.x).toBeLessThanOrEqual(0.075);
      expect(part(i).size.x).toBeGreaterThanOrEqual(0.025);
    }
  });

  it("a wheel is black and lies on its side (REQ-082)", () => {
    const { parts, wait, part } = road();
    parts.drop({ kind: "wheel", ...at, length: 0.65 }, still, 0xffffff);
    expect(parts.count).toBe(1);
    const colour = new Color();
    parts.mesh.getColorAt(0, colour);
    expect(colour.getHex()).toBe(0x1b1b1d);
    wait(6);
    const wheel = part(0);
    expect(wheel.size.toArray()).toEqual(
      [0.65, 0.2, 0.65].map((v) => expect.closeTo(v, 5) as number),
    );
    expect(wheel.axis.y).toBeCloseTo(1, 2);
    // Half of its width is above the road.
    expect(wheel.place.y).toBeCloseTo(1.1, 2);
  });

  it("a door lies as a door: a panel, a window that is open, and a dark inner side (REQ-082)", () => {
    const faces = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const { parts, wait, part, seen } = road();
      // Each road starts anew, so the parts far away before it make each door fall in its own way.
      for (let k = 0; k < i; k++) parts.drop({ ...cap, x: 60 }, still, 0);
      parts.drop(door, still, PAINT);
      const count = parts.count - i;
      expect(count).toBeLessThanOrEqual(7);
      wait(6);
      const bars = Array.from({ length: count }, (_, k) => part(i + k));
      const panel = bars.reduce((most, bar) => (bar.size.z > most.size.z ? bar : most));
      const middle = new Vector3();
      for (const { place } of bars) middle.addScaledVector(place, 1 / count);
      // The panel runs along the car; the frame of the window is on one side of it.
      const heading = Math.atan2(panel.axis.x, panel.axis.z);
      const frame = middle.sub(panel.place);
      const side = Math.sign(frame.x * Math.cos(heading) - frame.z * Math.sin(heading));
      const look = (up: number, ahead: number) => seen(panel.place, heading, side * up, ahead);
      expect(panel.size.y).toBeCloseTo(1.1, 5);
      faces.add(look(0, 0));
      // The window is open, and its frame closes it at the top.
      expect([look(0.45, 0), look(0.45, 0.1), look(0.45, -0.2)]).toEqual(["road", "road", "road"]);
      const above = [0.64, 0.66, 0.68, 0.7, 0.72, 0.74].map((up) => look(up, -0.2));
      expect(above).toContain("paint");
      expect([look(-0.4, 0), look(0.9, 0)]).toEqual(["road", "road"]);
      // Nothing of it is under the road.
      for (const { place, size } of bars) expect(place.y - size.x / 2).toBeGreaterThan(0.999);
    }
    // One lies on its inner side, another on its outer side.
    expect(faces).toEqual(new Set(["paint", "dark"]));
  });

  it("a lid lies there as a folded sheet with a dark inner side (REQ-082)", () => {
    const { parts, wait, part } = road();
    parts.drop(lid, still, PAINT);
    const { count } = parts;
    expect(count).toBeLessThanOrEqual(5);
    wait(6);
    const sheets = Array.from({ length: count }, (_, i) => part(i));
    expect(Math.max(...sheets.map(({ size }) => size.y))).toBeCloseTo(1.5, 5);
    const colours = sheets.map((_, i) => {
      const colour = new Color();
      parts.mesh.getColorAt(i, colour);
      return colour.getHex() === PAINT;
    });
    expect(new Set(colours)).toEqual(new Set([true, false]));
    for (const { axis } of sheets) expect(Math.abs(axis.y)).toBeLessThan(0.02);
  });

  it("they shrink away after 40 s, and the newest take the place of the oldest", () => {
    const { parts, wait, part } = road();
    parts.drop(cap, still, 0);
    wait(LIE_SECONDS - 0.5);
    expect(part(0).size.x).toBeCloseTo(0.38 / 2, 2);
    parts.drop({ kind: "wheel", ...at, length: 0.65 }, still, 0);
    wait(0.6);
    expect(parts.count).toBe(1);
    expect(part(0).size.y).toBeCloseTo(0.2, 5);
    for (let i = 0; i < 20; i++) parts.drop(glass, still, 0);
    expect(parts.count).toBe(MOST_PARTS);
    expect(parts.mesh.count).toBe(MOST_PARTS);
  });
});
