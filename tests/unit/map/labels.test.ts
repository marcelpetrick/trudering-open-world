// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: the street names on the big map run along their streets, upright and without overlap.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { layoutLabels, type LabelOptions } from "../../../src/map/labels";

const line = (name: string, ...points: [number, number][]) => ({ name, points });
/** 7 pixels per letter, 12 pixels high. */
const layout = (
  streets: LabelOptions["streets"],
  scale: number,
  places: LabelOptions["places"] = [],
) => layoutLabels({ streets, places, scale, height: 12, measure: (text) => 7 * text.length });

describe("the street names", () => {
  it("stands in the middle of its street, along it", () => {
    const [label, ...others] = layout([line("Nord", [0, 0], [100, 0])], 1);
    expect(others).toEqual([]);
    expect(label).toEqual({ name: "Nord", x: 50, z: 0, angle: 0 });
  });

  it("is never upside down, whatever the direction of the data", () => {
    const angle = (x: number, z: number) => layout([line("Weg", [0, 0], [x, z])], 1)[0]?.angle;
    expect(angle(-100, 0)).toBeCloseTo(0, 9);
    expect(angle(100, 100)).toBeCloseTo(Math.PI / 4, 9);
    expect(angle(-100, -100)).toBeCloseTo(Math.PI / 4, 9);
    expect(angle(100, -100)).toBeCloseTo(-Math.PI / 4, 9);
    expect(angle(0, 100)).toBeCloseTo(Math.PI / 2, 9);
    expect(angle(0, -100)).toBeCloseTo(Math.PI / 2, 9);
  });

  it("leaves a name out where the street is too short or too bent for it", () => {
    const street = [line("Bajuwarenstraße", [0, 0], [100, 0])];
    // The name is 105 pixels long.
    expect(layout(street, 1)).toEqual([]);
    expect(layout(street, 1.1)).toHaveLength(1);
    const bent = [line("Bajuwarenstraße", [0, 0], [60, 0], [60, 5], [0, 5])];
    expect(layout(bent, 1)).toEqual([]);
  });

  it("fits a name that is exactly as long as its street, also with a point given twice", () => {
    expect(layout([line("Nord", [0, 0], [0, 0], [28, 0])], 1)).toEqual([
      { name: "Nord", x: 14, z: 0, angle: 0 },
    ]);
  });

  it("follows the street where it bends a little", () => {
    const [label] = layout([line("Bogen", [0, 0], [50, 0], [100, 20])], 1);
    expect(label?.angle).toBeGreaterThan(0.1);
    expect(label?.angle).toBeLessThan(0.3);
  });

  it("does not cover another name; the longer street keeps its own", () => {
    const labels = layout(
      [line("Quer", [100, -40], [100, 40]), line("Hauptstraße", [0, 0], [200, 0])],
      1,
    );
    expect(labels.map(({ name }) => name)).toEqual(["Hauptstraße"]);
  });

  it("repeats the name of a long street, but not close together", () => {
    const long = [line("Allee", [0, 0], [3000, 0])];
    const xs = layout(long, 1).map(({ x }) => x);
    expect(xs.length).toBeGreaterThan(2);
    for (const [k, x] of xs.slice(1).entries()) expect(x - (xs[k] as number)).toBeGreaterThan(400);
    // Two pieces of one street side by side share a name.
    const pieces = [line("Allee", [0, 0], [100, 0]), line("Allee", [0, 40], [90, 40])];
    expect(layout(pieces, 1)).toHaveLength(1);
  });

  it("gives the names of places room first, level and below their mark", () => {
    const labels = layout([line("Weg", [0, 0], [100, 0])], 2, [{ name: "Bäckerei", x: 50, z: -8 }]);
    expect(labels).toEqual([
      { name: "Bäckerei", x: 50, z: expect.closeTo(-0.5, 0) as number, angle: 0 },
    ]);
  });

  it("sees a name just beside it at every place and text height, whatever the rounding", () => {
    const covered: string[] = [];
    for (let height = 8; height <= 24; height++) {
      const gap = 1.2 * height;
      for (let row = -60; row < 60; row++)
        for (const beside of [-0.9, 0.3]) {
          // Both names are short, and less than the least distance apart.
          const [z, other] = [row * gap - 1.25 * height, (row + beside) * gap - 1.25 * height];
          for (const [first, second] of [
            [z, other],
            [other, z],
          ] as const) {
            const places = [
              { name: "Ab", x: 0, z: first },
              { name: "Yz", x: 0, z: second },
            ];
            const labels = layoutLabels({
              streets: [],
              places,
              scale: 1,
              height,
              measure: () => 5,
            });
            if (labels.length > 1) covered.push(`${height} px, row ${row}`);
          }
        }
    }
    expect(covered).toEqual([]);
  });

  it("lays out the shipped town at the largest scale without a hitch, and nothing overlaps", () => {
    const { streets } = JSON.parse(
      readFileSync(
        new URL("../../../web/public/world/turnerschule/signs.json", import.meta.url),
        "utf8",
      ),
    ) as { streets: LabelOptions["streets"] };
    const distances = vi.spyOn(Math, "hypot");
    const labels = layout(streets, 4);
    const checks = distances.mock.calls.length;
    distances.mockRestore();
    // Each circle of a name looks only at the ones beside it; before, it looked at all of them.
    expect(checks).toBeLessThan(60_000);
    expect(labels.length).toBeGreaterThan(300);
    const middles = labels.map(({ x, z }) => [4 * x, 4 * z] as const);
    middles.forEach(([x, y], i) =>
      middles.slice(i + 1).forEach(([ox, oy]) => {
        if (Math.hypot(x - ox, y - oy) < 12) throw new Error("two names on one place");
      }),
    );
  });
});
