// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { buildFurniture, emptyStreetLife } from "../../../src/street/furniture";
import type { StreetLifeData } from "../../../src/street/furniture";

const ground = () => 1;
const only = (part: Partial<StreetLifeData>) =>
  buildFurniture({ ...emptyStreetLife(), ...part }, ground);

describe("street furniture", () => {
  it("builds a lamp: pole, arm and head with a warm lens facing down at the road", () => {
    const { solid, lenses } = only({ lamps: [[0, 0, 0]] });
    // A square pole, an arm open at both ends (they sit inside pole and head) and a closed head.
    expect(solid.triangles).toBe(8 + 8 + 12);
    expect(lenses).toHaveLength(1);
    expect(lenses[0]).toMatchObject({ kind: "lamp", down: true, radius: 0.22, z: 0 });
    expect(lenses[0]?.x).toBeCloseTo(1.35, 12);
    expect(lenses[0]?.y).toBeCloseTo(7.295, 12);
  });

  it("builds a car signal with red over amber over green, facing traffic", () => {
    const { solid, lenses } = only({
      signals: [{ x: 0, z: 0, heading: Math.PI / 2, kind: "car", group: 1 }],
    });
    // Pole, contrast board (black, white edge, black) and housing.
    expect(solid.triangles).toBe(16 + 3 * 12 + 12);
    expect(lenses.map((lens) => lens.kind)).toEqual(["red", "amber", "green"]);
    expect(lenses.map((lens) => lens.radius)).toEqual([0.15, 0.15, 0.15]);
    expect(lenses.map((lens) => +lens.y.toFixed(6))).toEqual([4.62, 4.25, 3.88]);
    expect(lenses[0]).toMatchObject({ group: 1, heading: Math.PI / 2, down: false });
    expect(lenses[0]?.z).toBeCloseTo(0.305, 12);
  });

  it("builds a pedestrian signal with a push button", () => {
    const { solid, lenses } = only({
      signals: [{ x: 0, z: 0, heading: 0, kind: "ped", group: 0 }],
    });
    expect(solid.triangles).toBe(16 + 12 + 12);
    expect(lenses.map((lens) => [lens.kind, +lens.y.toFixed(6)])).toEqual([
      ["pedRed", 3.61],
      ["pedGreen", 3.29],
    ]);
  });

  it("builds a sign post with a front and a grey back face", () => {
    const { solid, faces } = only({ signs: [[0, 0, 0, "274-50"]] });
    expect(solid.triangles).toBe(8);
    expect(faces.triangles).toBe(4);
  });

  it("builds a freestanding bench with a seat, back and two feet", () => {
    const { solid } = only({ benches: [[3, 5]] });
    expect(solid.triangles).toBe(48);
    const geometry = solid.geometry();
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.toArray()).toEqual([Math.fround(2.1), 1, Math.fround(4.78)]);
  });

  it("builds a bus shelter with bench and bin only where tagged", () => {
    const stop = { x: 0, z: 0, heading: 0, shelter: true, bench: true, bin: true };
    expect(only({ busStops: [stop] }).solid.triangles).toBe(4 * 12 + 12 + 16);
    const bare = { ...stop, shelter: false, bench: false, bin: false };
    expect(only({ busStops: [bare] }).solid.triangles).toBe(0);
  });

  it("builds one hedge box per segment without a bottom, skipping repeated points", () => {
    const { solid } = only({
      hedges: [
        {
          p: [
            [0, 0],
            [3, 0],
            [3, 0],
          ],
          h: 1.5,
        },
      ],
    });
    expect(solid.triangles).toBe(10);
    const geometry = solid.geometry();
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.max.y).toBeCloseTo(2.5, 6);
    expect(geometry.boundingBox?.min.x).toBeCloseTo(0, 6);
  });

  it("builds thin fences, bollards and litter bins where mapped", () => {
    const fence = only({
      fences: [
        {
          p: [
            [0, 0],
            [0, 4],
          ],
          h: 1,
        },
      ],
    });
    expect(fence.solid.triangles).toBe(10);
    const geometry = fence.solid.geometry();
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.max.toArray().map((v) => +v.toFixed(6))).toEqual([0.025, 2, 4]);
    const posts = only({ bollards: [[0, 0]], bins: [[3, 0]] }).solid.geometry();
    expect(posts.getIndex()?.count).toBe(2 * 6 * 2 * 3);
    posts.computeBoundingBox();
    // Hexagonal posts: the bin (radius 0.2 m, 0.8 m tall at x = 3) reaches z = 0.2 * sin 60°.
    expect(posts.boundingBox?.max.toArray().map((v) => +v.toFixed(6))).toEqual([
      3.2, 1.9, 0.173205,
    ]);
  });

  it("builds the speed camera with a flash lens facing oncoming cars", () => {
    const trap = { x: 0, z: 0, heading: 0, limit: 50, reach: 3.75, camera: [0, 4.05] as const };
    const { solid, lenses } = only({ speedTraps: [trap, trap] });
    expect(solid.triangles).toBe(2 * (16 + 12));
    expect(lenses.map((lens) => [lens.kind, lens.group])).toEqual([
      ["flash", 0],
      ["flash", 1],
    ]);
    expect(lenses[0]?.heading).toBeCloseTo(Math.PI, 12);
    expect(lenses[0]?.x).toBeCloseTo(-0.23, 12);
  });
});
