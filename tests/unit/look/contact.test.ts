// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the dark contact on the ground below what stands and what moves.
import { Matrix4, type InterleavedBufferAttribute } from "three";
import { describe, expect, it, vi } from "vitest";
import { createContactShade, MOVERS } from "../../../src/look/contact";

const HOUSE = [
  { x: 10, z: 10 },
  { x: 10, z: 20 },
  { x: 20, z: 20 },
  { x: 20, z: 10 },
];

function shade(places: Partial<Parameters<typeof createContactShade>[0]> = {}) {
  const contact = createContactShade({
    ...{ trees: [], outlines: [], hedges: [], heightAt: (x: number) => x / 100, ...places },
  });
  const geometry = contact.mesh.geometry;
  const read = (name: string, slot: number) => {
    const made = geometry.getAttribute(name);
    return Array.from(
      { length: made.itemSize },
      (_, at) => Math.round(made.getComponent(slot, at) * 1000) / 1000,
    );
  };
  const slot = (at: number) => ({
    place: read("place", at),
    shape: read("shape", at),
    look: read("look", at),
  });
  return {
    contact,
    slot,
    /** All numbers of all slots are in it, so a picture has one upload. */
    buffer: (geometry.getAttribute("place") as InterleavedBufferAttribute).data,
    /** What stands still and is drawn. */
    still: () =>
      Array.from({ length: geometry.instanceCount - MOVERS }, (_, at) => slot(MOVERS + at)),
  };
}
const EYE = { x: 0, y: 2, z: 0 };

describe("REQ-079 the contact with the ground", () => {
  it("is one draw call between the paint of the streets and the tyre marks", () => {
    const { mesh } = shade().contact;
    expect(mesh.renderOrder).toBe(-1.5);
    expect(mesh.material).toMatchObject({ transparent: true, depthWrite: false });
  });

  it("lies round the trunk of a tree, wider for a taller one", () => {
    const trees = [
      { x: 4, z: 5, height: 10 },
      { x: 8, z: 5, height: 2 },
      { x: 12, z: 5, height: 40 },
    ];
    const { contact, still } = shade({ trees });
    contact.begin(EYE);
    expect(still().map(({ shape }) => shape[2])).toEqual([0.22, 0.12, 0.5]);
    expect(still()[0]).toEqual({
      // The ground slopes: its height at both ends.
      ...{ place: [4, 5, 0.029, 0.051], shape: [1, 0, 0.22, 0.22], look: [0.9, 0.5, 0] },
    });
  });

  it("runs along each wall of a house", () => {
    const { contact, still } = shade({ outlines: [HOUSE] });
    contact.begin(EYE);
    expect(still().map(({ place: [x, z] }) => [x, z])).toEqual([
      [10, 15],
      [15, 20],
      [20, 15],
      [15, 10],
    ]);
    expect(still()[1]?.shape).toEqual([1, 0, 5, 0]);
    expect(still()[1]?.look).toEqual([1, 0.42, 1]);
  });

  it("runs along a very long wall also far from its ends", () => {
    const outlines = [
      [
        { x: -100, z: 5 },
        { x: 100, z: 5 },
      ],
    ];
    const { contact, still } = shade({ outlines });
    contact.begin(EYE);
    const pieces = still().filter(({ shape }) => shape[0] === 1);
    const ends = pieces.map(({ place: [x = 0], shape }) => [
      x - (shape[2] ?? 0),
      x + (shape[2] ?? 0),
    ]);
    // Without a gap, and each corner of the piece below the player is near enough to be seen.
    ends.slice(1).forEach(([from], i) => expect(from).toBeCloseTo(ends[i]?.[1] as number, 6));
    expect(Math.min(...ends.flat())).toBeLessThanOrEqual(-60);
    expect(Math.max(...ends.flat())).toBeGreaterThanOrEqual(60);
    expect(Math.max(...pieces.map(({ shape }) => shape[2] as number))).toBeLessThanOrEqual(10);
  });

  it("cuts a hedge into short pieces, and lets go of those in an opening", () => {
    const hedges = [
      { a: [0, 5], b: [0, 6], length: 1 },
      { a: [0, 0], b: [12, 0], length: 12 },
    ] as const;
    const { contact, still } = shade({ hedges });
    contact.begin(EYE);
    const middles = () => still().map(({ place: [x] }) => x);
    expect(middles()).toEqual([0, 1.5, 4.5, 7.5, 10.5]);
    expect(still()[1]?.shape).toEqual([1, 0, 1.5, 0.35]);
    contact.open(1, [
      [0, 4],
      [7, 12],
    ]);
    contact.begin(EYE);
    expect(middles()).toEqual([0, 1.5, 7.5, 10.5]);
    // A fence comes after the hedges and has no shade.
    contact.open(2, []);
    contact.begin(EYE);
    expect(middles()).toHaveLength(4);
  });

  it("goes with a felled tree", () => {
    const trees = [
      { x: 4, z: 5, height: 10 },
      { x: 4, z: 6, height: 10 },
    ];
    const { contact, still } = shade({ trees });
    contact.begin(EYE);
    expect(still()).toHaveLength(2);
    contact.fell(4, 6);
    contact.fell(400, 6);
    contact.begin(EYE);
    expect(still().map(({ place }) => place[1])).toEqual([5]);
  });

  it("follows the eye in steps of 8 m, and holds what is within 60 m", () => {
    const trees = [
      { x: 59, z: 0, height: 10 },
      { x: 64, z: 0, height: 10 },
      { x: -59, z: 0, height: 10 },
      { x: 300, z: 0, height: 10 },
    ];
    const { contact, still } = shade({ trees });
    const seen = () => still().map(({ place }) => place[0]);
    contact.begin(EYE);
    expect(seen()).toEqual([-59, 59]);
    contact.begin({ ...EYE, x: 8 });
    expect(seen()).toEqual([-59, 59]);
    contact.begin({ ...EYE, x: 8.1 });
    expect(seen()).toEqual([59, 64]);
  });

  it("asks for the ground below what stands only once", () => {
    const heightAt = vi.fn((x: number) => x / 100);
    const trees = [{ x: 5, z: 0, height: 10 }];
    const { contact, still } = shade({ trees, heightAt });
    contact.begin(EYE);
    const [first] = still();
    // Below the eye, and at both ends of the place.
    expect(heightAt).toHaveBeenCalledTimes(3);
    contact.begin({ ...EYE, x: 9 });
    expect(heightAt).toHaveBeenCalledTimes(4);
    expect(still()).toEqual([first]);
  });

  it("holds the first ones when a place has too many", () => {
    const trees = Array.from({ length: 3000 }, (_, i) => ({ x: i / 100, z: 0, height: 10 }));
    const { contact, still } = shade({ trees });
    contact.begin(EYE);
    expect(still()).toHaveLength(1400);
  });

  it("is not drawn high above the ground, where nobody sees it", () => {
    const { contact } = shade();
    contact.begin({ ...EYE, y: 61 });
    expect(contact.mesh.visible).toBe(false);
    contact.begin({ ...EYE, y: 59 });
    expect(contact.mesh.visible).toBe(true);
  });

  describe("below what moves", () => {
    const flat = { heightAt: () => 3 };

    it("lies below the vehicle in its direction, for this picture only", () => {
      const { contact, slot } = shade(flat);
      contact.begin(EYE);
      contact.vehicle({ x: 1, y: 3, z: 2 }, Math.PI, { length: 4.5, width: 1.8 });
      contact.update();
      expect(slot(0)).toEqual({
        ...{ place: [1, 2, 3, 3], shape: [0, -1, 2, 0.75], look: [0.45, 0.75, 0] },
      });
      contact.update();
      expect(slot(0).look[1]).toBe(0);
      contact.update();
      expect(slot(0).look[1]).toBe(0);
    });

    it("lies below the player, the cats and the people of the street", () => {
      const { contact, slot } = shade(flat);
      contact.begin(EYE);
      contact.person({ x: 1, y: 3, z: 2 });
      contact.cat({ x: 4, y: 3, z: 5 });
      const people = [new Matrix4().setPosition(6, 3, 7), new Matrix4().setPosition(8, 3, 9)];
      const matrices = people.flatMap(({ elements }) => elements);
      contact.crowd([...matrices, ...matrices], 2);
      contact.update();
      expect([0, 1, 2, 3].map((at) => slot(at).place)).toEqual([
        [1, 2, 3, 3],
        [4, 5, 3, 3],
        [6, 7, 3, 3],
        [8, 9, 3, 3],
      ]);
      expect([0, 1, 2].map((at) => slot(at).look)).toEqual([
        [0.4, 0.6, 0],
        [0.24, 0.6, 0],
        [0.4, 0.6, 0],
      ]);
      expect(slot(4).shape).toEqual([0, 0, 0, 0]);
    });

    it("fades while it is up to 1 m above the ground", () => {
      const { contact, slot } = shade(flat);
      contact.begin(EYE);
      for (const y of [3.25, 2.9, 4]) contact.person({ x: 0, y, z: 0 });
      contact.update();
      expect([0, 1, 2].map((at) => slot(at).look[1])).toEqual([0.45, 0.6, 0]);
    });

    it("leaves out who comes after the last slot", () => {
      const { contact, slot, still } = shade({ ...flat, trees: [{ x: 4, z: 5, height: 10 }] });
      contact.begin(EYE);
      for (let i = 0; i <= MOVERS; i++) contact.cat({ x: 9, y: 3, z: 9 });
      contact.update();
      expect(slot(MOVERS - 1).look[1]).toBe(0.6);
      expect(still().map(({ place }) => place[0])).toEqual([4]);
    });

    it("leaves the slots to those near the camera", () => {
      const { contact, slot, buffer } = shade(flat);
      contact.begin(EYE);
      buffer.clearUpdateRanges();
      const { elements } = new Matrix4().setPosition(0, 3, 60.1);
      contact.crowd(Array.from({ length: MOVERS }, () => elements).flat(), MOVERS);
      contact.person({ x: 0, y: 3, z: 60 });
      contact.update();
      expect(slot(0).place).toEqual([0, 60, 3, 3]);
      expect(buffer.updateRanges).toEqual([{ start: 0, count: 11 }]);
    });

    it("does nothing while the camera is too high to see it", () => {
      const { contact, slot, buffer } = shade(flat);
      contact.begin({ ...EYE, y: 63 });
      contact.person({ x: 0, y: 3, z: 0 });
      contact.update();
      expect(slot(0).look).toEqual([0, 0, 0]);
      expect(buffer.updateRanges).toEqual([]);
    });
  });
});
