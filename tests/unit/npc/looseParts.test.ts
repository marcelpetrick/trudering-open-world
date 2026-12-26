// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: bumpers, hub caps and glass lie on the road for a while, in one mesh of a fixed size.
import { Color, Group, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CRUMBS, LIE_SECONDS, MOST_PARTS, createLooseParts } from "../../../src/npc/looseParts";
import type { Loose } from "../../../src/npc/wrecks";

const DT = 1 / 60;
const at = { x: 3, y: 1.4, z: 7, heading: 0 };
const bumper: Loose = { kind: "bumper", ...at, length: 1.8 };
const cap: Loose = { kind: "cap", ...at, length: 0 };
const glass: Loose = { kind: "glass", ...at, length: 0 };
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
  return { parent, parts, wait, part };
}

describe("REQ-068 loose parts on the road", () => {
  it("is one mesh, empty at first", () => {
    const { parent, parts, wait } = road();
    wait(DT);
    expect(parent.children).toEqual([parts.mesh]);
    expect([parts.count, parts.mesh.count]).toEqual([0, 0]);
  });

  it("a bumper in the paint of the car flies on, and then lies flat on the road", () => {
    const { parts, wait, part } = road();
    parts.drop(bumper, { vx: 0, vz: 10 }, 0x2d5a96);
    expect(parts.mesh.count).toBe(1);
    const colour = new Color();
    parts.mesh.getColorAt(0, colour);
    expect(colour.getHex()).toBe(0x2d5a96);
    wait(6);
    const { place, size, axis } = part(0);
    expect(size.y).toBeCloseTo(1.8, 5);
    expect(place.y).toBeCloseTo(1.03, 3);
    expect(place.z).toBeGreaterThan(at.z + 1.5);
    expect(Math.abs(axis.y)).toBeLessThan(0.02);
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

  it("a wheel is black and lies on its side, a door in the paint of the car lies flat (REQ-082)", () => {
    const { parts, wait, part } = road();
    parts.drop({ kind: "wheel", ...at, length: 0.65 }, still, 0xffffff);
    parts.drop({ kind: "door", ...at, length: 1 }, still, 0x2d5a96);
    expect(parts.count).toBe(2);
    const colours = [0, 1].map((i) => {
      const colour = new Color();
      parts.mesh.getColorAt(i, colour);
      return colour.getHex();
    });
    expect(colours).toEqual([0x1b1b1d, 0x2d5a96]);
    wait(6);
    const [wheel, door] = [part(0), part(1)];
    expect(wheel.size.toArray()).toEqual(
      [0.65, 0.2, 0.65].map((v) => expect.closeTo(v, 5) as number),
    );
    expect(door.size.toArray()).toEqual([0.62, 0.06, 1].map((v) => expect.closeTo(v, 5) as number));
    expect([wheel.axis.y, door.axis.y]).toEqual([expect.closeTo(1, 2), expect.closeTo(1, 2)]);
    // Half of its width is above the road.
    expect(wheel.place.y).toBeCloseTo(1.1, 2);
  });

  it("they shrink away after 40 s, and the newest take the place of the oldest", () => {
    const { parts, wait, part } = road();
    parts.drop(cap, still, 0);
    wait(LIE_SECONDS - 0.5);
    expect(part(0).size.x).toBeCloseTo(0.38 / 2, 2);
    parts.drop(bumper, still, 0);
    wait(0.6);
    expect(parts.count).toBe(1);
    expect(part(0).size.y).toBeCloseTo(1.8, 5);
    for (let i = 0; i < 20; i++) parts.drop(glass, still, 0);
    expect(parts.count).toBe(MOST_PARTS);
    expect(parts.mesh.count).toBe(MOST_PARTS);
  });
});
