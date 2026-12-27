// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: the street names on the big map run along their streets, upright and without overlap.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { readWorldArea, type WorldShape } from "../../../src/game/worldArea";
import { layoutLabels, type LabelOptions } from "../../../src/map/labels";
import { plateSize, stopSize } from "../../../src/map/markPen";
import { markFactor, spreadMarks, thinOut } from "../../../src/map/marks";
import { parseShops } from "../../../src/missions/places";
import { parseStreetLife } from "../../../src/street";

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
    const labels = layout([line("Weg", [0, 0], [60, 0])], 2, [{ name: "Bäckerei", x: 30, z: -8 }]);
    // 21 pixels below; the street name has no room beside it.
    expect(labels).toEqual([{ name: "Bäckerei", x: 30, z: 2.5, angle: 0 }]);
  });

  it("moves a street name along its street when something is in the way", () => {
    const street = [line("Weg", [0, 0], [200, 0])];
    const marks = (...xs: number[]) => xs.map((x) => ({ x, z: 0, half: 13 }));
    const xs = (...blocked: number[]) =>
      layoutLabels({
        ...{ streets: street, places: [], scale: 1, height: 12, measure: () => 21 },
        marks: marks(...blocked),
      }).map(({ x }) => x);
    expect(xs()).toEqual([100]);
    expect(xs(100)).toEqual([40]);
    expect(xs(100, 40)).toEqual([160]);
    // The next places lie beyond the ends of the street.
    expect(xs(100, 40, 160)).toEqual([]);
  });

  it("puts the name of a place above or beside its mark when there is no room below", () => {
    const place = { name: "Apotheke", x: 0, z: 0 };
    const at = (...others: [x: number, z: number][]) =>
      layoutLabels({
        ...{ streets: [], places: [place], scale: 1, height: 12, measure: () => 56 },
        marks: [[0, 0], ...others].map(([x = 0, z = 0]) => ({ x, z, half: 13 })),
      }).map(({ x, z }) => [x, z]);
    // Its own mark leaves room for it.
    expect(at()).toEqual([[0, 21]]);
    expect(at([0, 26])).toEqual([[0, -21]]);
    // 21 pixels and half of the name.
    expect(at([0, 26], [0, -26])).toEqual([[49, 0]]);
    expect(at([0, 26], [0, -26], [49, 0])).toEqual([[-49, 0]]);
    expect(at([0, 26], [0, -26], [49, 0], [-49, 0])).toEqual([]);
  });

  it("covers no mark of the shipped town", () => {
    const world = (name: string): unknown =>
      JSON.parse(
        readFileSync(
          new URL(`../../../web/public/world/turnerschule/${name}.json`, import.meta.url),
          "utf8",
        ),
      );
    const { streets } = world("signs") as Pick<LabelOptions, "streets">;
    const places = parseShops(world("shops"));
    const stops = parseStreetLife(world("streetlife")).busStops;
    const { bounds } = readWorldArea(world("manifest") as WorldShape);
    for (const scale of [0.8, 1, 2, 4]) {
      const size = plateSize(markFactor(scale));
      const plates = spreadMarks(places, scale, size + 0.5, bounds).map(([dx, dy], index) => {
        const { x, z, name } = places[index] as (typeof places)[number];
        return { name, x: x + dx / scale, z: z + dy / scale, half: size / 2 };
      });
      const shown = thinOut(stops, scale, size, plates);
      const marks = [
        ...plates,
        ...shown.map(({ x, z }) => ({ x, z, half: stopSize(markFactor(scale)) / 2 })),
      ];
      const labels = layoutLabels({
        ...{ streets, places: plates, marks, scale, height: 12 },
        measure: (text) => 7 * text.length,
      });
      const names = new Set(places.map(({ name }) => name));
      // Nearly every one of the 46 shops keeps its name.
      expect(labels.filter(({ name }) => names.has(name)).length).toBeGreaterThanOrEqual(44);
      for (const { name, x, z, angle } of labels) {
        const [right, down] = [Math.cos(angle), Math.sin(angle)];
        for (let along = -3.5 * name.length; along <= 3.5 * name.length; along++) {
          const [px, py] = [x * scale + along * right, z * scale + along * down];
          const covered = marks.some(
            (mark) =>
              Math.max(Math.abs(px - mark.x * scale), Math.abs(py - mark.z * scale)) <
              mark.half + 3,
          );
          if (covered) throw new Error(`${name} covers a mark at ${scale} pixels per metre`);
        }
      }
    }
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
            const [one, two] = labels;
            if (one && two && Math.abs(one.z - two.z) < gap)
              covered.push(`${height} px, row ${row}`);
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
