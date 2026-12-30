// SPDX-License-Identifier: GPL-3.0-or-later
import { AdditiveBlending, Group, LineSegments, Mesh, Points } from "three";
import { expect, test } from "vitest";
import type { ScrapeSource } from "../../../src/car/scrape";
import {
  MAX_MARKS,
  MAX_SPARKS,
  burstSpark,
  createScrapeEffects,
  launchSpark,
  sparkColor,
  stepSpark,
} from "../../../src/fx/sparks";
import { createRandom } from "../../../src/fx/random";

const source = (extra: Partial<ScrapeSource> = {}): ScrapeSource => ({
  panel: "frontBumper",
  x: 0,
  z: 0,
  heading: 0,
  speed: 20,
  surface: "carriageway",
  rate: 360,
  ...extra,
});

test("REQ-038 sparks cool from hot yellow to orange and fade out", () => {
  expect(sparkColor(0)).toEqual([1, 0.92, 0.55]);
  const half = sparkColor(0.5);
  expect(half[0]).toBeCloseTo(0.75, 12);
  expect(half[1]).toBeCloseTo(0.5025, 12);
  expect(half[2]).toBeCloseTo(0.22875, 12);
  expect(sparkColor(1)).toEqual([0, 0, 0]);
});

test("REQ-038 a spark falls, slows in the air, bounces off the road and loses speed there", () => {
  const spark = { x: 0, y: 1, z: 0, vx: 10, vy: 0, vz: 0, age: 0, life: 0.5 };
  stepSpark(spark, 0.1, () => 0);
  expect(spark.vy).toBeCloseTo(-0.981, 12);
  expect(spark.y).toBeCloseTo(1 - 0.0981, 12);
  expect(spark.vx).toBeCloseTo(10 * Math.exp(-0.15), 12);
  expect(spark.age).toBeCloseTo(0.1, 12);
  const low = { x: 0, y: 0.01, z: 0, vx: 10, vy: -2, vz: 4, age: 0, life: 0.5 };
  stepSpark(low, 0.01, () => 0);
  expect(low.y).toBe(0);
  expect(low.vy).toBeCloseTo((2 + 0.0981) * 0.35, 12);
  expect(low.vx).toBeCloseTo(10 * Math.exp(-0.015) * 0.6, 12);
  expect(low.vz).toBeCloseTo(4 * Math.exp(-0.015) * 0.6, 12);
});

test("REQ-038 sparks leave the corner backwards relative to the car, up and to the sides", () => {
  const random = createRandom(5);
  const sparks = Array.from({ length: 200 }, () =>
    launchSpark(source({ heading: Math.PI / 2, x: 3, z: 4 }), random, 0.5),
  );
  for (const spark of sparks) {
    expect(spark).toMatchObject({ x: 3, y: 0.52, z: 4, age: 0 });
    // Heading +x: the car moves at 20 m/s along x; a spark keeps 5 to 45 % of that.
    expect(spark.vx).toBeGreaterThanOrEqual(1);
    expect(spark.vx).toBeLessThanOrEqual(9);
    expect(Math.abs(spark.vz)).toBeLessThanOrEqual(1.6);
    expect(spark.vy).toBeGreaterThanOrEqual(0.5);
    expect(spark.vy).toBeLessThanOrEqual(2.6);
    expect(spark.life).toBeGreaterThanOrEqual(0.35);
    expect(spark.life).toBeLessThanOrEqual(0.7);
  }
  const reverse = launchSpark(source({ speed: -20 }), createRandom(5), 0);
  expect(reverse.vz).toBeLessThan(0);
});

function run(
  effects: ReturnType<typeof createScrapeEffects>,
  steps: number,
  sources: ScrapeSource[],
) {
  for (let step = 0; step < steps; step++) effects.step(1 / 60, sources);
}

test("REQ-038 more sparks at higher speed, the same ones each run, none after the scrape ends", () => {
  const counts = [360, 360, 810].map((rate) => {
    const effects = createScrapeEffects(new Group(), () => 0);
    run(effects, 60, [source({ rate })]);
    return effects.sparks;
  });
  expect(counts[0]).toBe(counts[1]);
  expect(counts[0]).toBeGreaterThan(100);
  expect(counts[2]).toBeGreaterThan((counts[0] ?? 0) * 2);
  expect(counts[2]).toBeLessThanOrEqual(MAX_SPARKS);

  const parent = new Group();
  const effects = createScrapeEffects(parent, () => 0);
  const [points, trails, marks] = parent.children;
  expect(points).toBeInstanceOf(Points);
  expect(trails).toBeInstanceOf(LineSegments);
  expect(marks).toBeInstanceOf(Mesh);
  expect(parent.children.map(({ visible }) => visible)).toEqual([false, false, false]);
  expect((points as Points).material).toMatchObject({
    blending: AdditiveBlending,
    depthWrite: false,
  });
  run(effects, 30, [source()]);
  expect(effects.sparks).toBeGreaterThan(0);
  expect([points?.visible, trails?.visible]).toEqual([true, true]);
  expect((points as Points).geometry.drawRange.count).toBe(effects.sparks);
  expect((trails as LineSegments).geometry.drawRange.count).toBe(effects.sparks * 2);
  run(effects, 30, [source({ rate: 0 })]);
  run(effects, 13, []);
  expect(effects.sparks).toBe(0);
  expect([points?.visible, trails?.visible]).toEqual([false, false]);
});

test("REQ-038 the corner scratches a line on the asphalt; the oldest marks go first", () => {
  const parent = new Group();
  const effects = createScrapeEffects(parent, (x) => x * 0.01);
  const marks = parent.children[2] as Mesh;
  const along = (z: number, extra: Partial<ScrapeSource> = {}) =>
    effects.step(1 / 60, [source({ z, ...extra })]);
  for (let step = 0; step < 10; step++) along(step * 0.5);
  expect(effects.marks).toBe(9);
  expect(marks.visible).toBe(true);
  expect(marks.geometry.drawRange.count).toBe(9 * 6);
  const position = marks.geometry.getAttribute("position");
  // The first mark runs from z 0 to 0.5 m, 8 cm wide, just above the road.
  expect([position.getX(0), position.getY(0), position.getZ(0)]).toEqual([
    expect.closeTo(-0.04, 6),
    expect.closeTo(0.0116, 6),
    0,
  ]);
  expect(position.getZ(2)).toBeCloseTo(0.5, 6);
  // A short move adds nothing; off the asphalt the line breaks and starts again later.
  along(4.6);
  expect(effects.marks).toBe(9);
  along(6, { rate: 0, surface: "other" });
  along(7);
  expect(effects.marks).toBe(9);
  along(7.5);
  expect(effects.marks).toBe(10);
  // Another dragging corner keeps a line of its own.
  effects.step(1 / 60, [source({ z: 8 }), source({ panel: "rearBumper", x: 5, z: 0 })]);
  effects.step(1 / 60, [source({ z: 8.5 }), source({ panel: "rearBumper", x: 5, z: 0.5 })]);
  expect(effects.marks).toBe(13);
  // A jump of more than 2 m in one step (a teleport) starts a new line.
  along(100);
  expect(effects.marks).toBe(13);
  for (let step = 0; step < MAX_MARKS; step++) along(100 + step);
  expect(effects.marks).toBe(MAX_MARKS);
  // Slot 0 now holds a new mark far down the line.
  expect(position.getZ(0)).toBeGreaterThan(100);
});

test("REQ-104 the bumpers of two vehicles scratch a line each, and none from one to the other", () => {
  const effects = createScrapeEffects(new Group(), () => 0);
  const both = (z: number) => {
    effects.step(1 / 60, [source({ z })], [source({ x: 1.5, z: z + 0.2 })]);
  };
  both(0);
  expect(effects.marks).toBe(0);
  both(0.5);
  expect(effects.marks).toBe(2);
  // The first one stops; the other line goes on.
  effects.step(1 / 60, [], [source({ x: 1.5, z: 1.2 })]);
  expect(effects.marks).toBe(3);
});

test("REQ-041 a post hit throws a burst of sparks along the hit, up and to all sides", () => {
  const random = createRandom(5);
  const sparks = Array.from({ length: 200 }, () =>
    burstSpark({ x: 1, y: 0.5, z: 2 }, [10, 0], random),
  );
  for (const spark of sparks) {
    expect(spark).toMatchObject({ x: 1, y: 0.5, z: 2, age: 0 });
    expect(spark.vy).toBeGreaterThanOrEqual(1);
    expect(spark.vy).toBeLessThan(4);
    expect(spark.life).toBeGreaterThanOrEqual(0.3);
    expect(spark.life).toBeLessThan(0.8);
    // 20 to 60 % of the push plus at most 3.5 m/s to any side.
    expect(spark.vx).toBeGreaterThanOrEqual(2 - 3.5);
    expect(spark.vx).toBeLessThan(6 + 3.5);
    expect(Math.abs(spark.vz)).toBeLessThan(3.5);
  }
  const mean = sparks.reduce((sum, { vx }) => sum + vx, 0) / sparks.length;
  expect(mean).toBeGreaterThan(3);
  expect(Math.min(...sparks.map(({ vz }) => vz))).toBeLessThan(-2);
  expect(Math.max(...sparks.map(({ vz }) => vz))).toBeGreaterThan(2);
});

test("REQ-041 a burst adds its sparks to the same two draw calls, at most MAX_SPARKS", () => {
  const group = new Group();
  const effects = createScrapeEffects(group, () => 0);
  effects.burst({ x: 0, y: 0.5, z: 0 }, 40, [5, 0]);
  expect(effects.sparks).toBe(40);
  expect(group.children.filter((child) => child.visible).map((child) => child.name)).toEqual([
    "scrape sparks",
    "spark streaks",
  ]);
  effects.burst({ x: 0, y: 0.5, z: 0 }, MAX_SPARKS, [5, 0]);
  expect(effects.sparks).toBe(MAX_SPARKS);
  for (let i = 0; i < 60; i++) effects.step(1 / 60, []);
  expect(effects.sparks).toBe(0);
  expect(group.children.some((child) => child.visible)).toBe(false);
});
