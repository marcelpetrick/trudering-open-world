// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the tufts and the flowers of a square of the map.
import { describe, expect, it, vi } from "vitest";
import {
  CELL,
  endOf,
  KINDS,
  patches,
  plantCell,
  REACH,
  SPREAD,
  TUFT_NUMBERS,
  TUFTS,
  type MeadowGround,
} from "../../../src/meadow/plants";

const LAWN: MeadowGround = {
  lawnAt: () => 1,
  coverAt: () => undefined,
  heightAt: (x, z) => 10 + 0.1 * x + 0.02 * z,
  openAt: () => 0,
};

/** The tufts of a square as records. */
function tufts(ground: MeadowGround, cx = 3, cz = -2, born = 7) {
  const row = new Float32Array(TUFTS * TUFT_NUMBERS);
  const { count, low, high } = plantCell(ground, cx, cz, born, row);
  const list = Array.from({ length: count }, (_, tuft) => {
    const [x, y, z, height, kind, end, birth, shade] = row.subarray(
      tuft * TUFT_NUMBERS,
    ) as unknown as [...[number, number, number, number, number, number, number, number]];
    return { x, y, z, height, kind: KINDS[kind] as (typeof KINDS)[number], end, birth, shade };
  });
  return { list, low, high };
}
/** The tufts of many squares. */
const field = (ground: MeadowGround) =>
  Array.from({ length: 400 }, (_, i) => tufts(ground, i % 20, Math.floor(i / 20)).list).flat();

describe("REQ-079 the plants of a square", () => {
  it("stand on the ground of their square, evenly spread, and the same each time", () => {
    const { list, low, high } = tufts(LAWN);
    expect(list).toHaveLength(TUFTS);
    const quarters = [0, 0, 0, 0];
    for (const { x, y, z, birth } of list) {
      expect(x).toBeGreaterThanOrEqual(3 * CELL);
      expect(x).toBeLessThanOrEqual(4 * CELL);
      expect(z).toBeGreaterThanOrEqual(-2 * CELL);
      expect(z).toBeLessThanOrEqual(-CELL);
      expect(y).toBeCloseTo(LAWN.heightAt(x, z), 4);
      expect(birth).toBe(7);
      const quarter = Number(x > 3.5 * CELL) + 2 * Number(z > -1.5 * CELL);
      quarters[quarter] = (quarters[quarter] as number) + 1;
    }
    for (const quarter of quarters) expect(Math.abs(quarter - TUFTS / 4)).toBeLessThanOrEqual(4);
    expect(low).toBeCloseTo(Math.min(...list.map(({ y }) => y)), 4);
    expect(high).toBeCloseTo(Math.max(...list.map(({ y, height }) => y + height)), 4);
    expect(tufts(LAWN).list).toEqual(list);
    const next = tufts(LAWN, 4).list;
    expect(next.map(({ x }) => x - CELL)).not.toEqual(list.map(({ x }) => x));
  });

  it("never grow on a street, a path, in a house or on a court", () => {
    const bare: MeadowGround = { ...LAWN, coverAt: (x) => (x < 3.5 * CELL ? "bare" : undefined) };
    const { list } = tufts(bare);
    expect(list.length).toBeGreaterThan(0.3 * TUFTS);
    for (const { x } of list) expect(x).toBeGreaterThanOrEqual(3.5 * CELL);
  });

  it.each([
    ["open lawn", undefined, TUFTS],
    ["a verge", "verge", TUFTS],
    ["a street", "bare", 0],
  ] as const)("ask only a few times what covers a square that is all %s", (_, cover, count) => {
    const coverAt = vi.fn(() => cover);
    expect(tufts({ ...LAWN, coverAt }).list).toHaveLength(count);
    expect(coverAt.mock.calls.length).toBeLessThan(TUFTS / 2);
  });

  it("find the end of a verge without a street", () => {
    const edge = 3.5 * CELL;
    const { list } = tufts({
      ...{ ...LAWN, lawnAt: () => 0 },
      coverAt: (x) => (x < edge ? "verge" : undefined),
    });
    expect(list.length).toBeGreaterThan(0.3 * TUFTS);
    for (const { x } of list) expect(x).toBeLessThan(edge);
  });

  it("keep the reach of their blades away from a street", () => {
    const edge = 3.5 * CELL;
    const { list } = tufts({ ...LAWN, coverAt: (x) => (x < edge ? "bare" : undefined) });
    for (const { x } of list) expect(x - edge).toBeGreaterThanOrEqual(SPREAD - 1e-5);
  });

  it("get thin where the lawn of the map ends, and leave paved land alone", () => {
    expect(tufts({ ...LAWN, lawnAt: () => 0 }).list).toEqual([]);
    const half = tufts({ ...LAWN, lawnAt: () => 0.5 }).list.length;
    expect(half).toBeGreaterThan(0.35 * TUFTS);
    expect(half).toBeLessThan(0.65 * TUFTS);
  });

  it("cover a verge also where the map has none, in the green of the verge", () => {
    const { list } = tufts({ ...LAWN, lawnAt: () => 0, coverAt: () => "verge" });
    expect(list).toHaveLength(TUFTS);
    for (const { shade } of list) expect(shade).toBeGreaterThanOrEqual(2);
    for (const { shade } of tufts(LAWN).list) expect(shade).toBeLessThan(1);
  });

  it("are short on a mown lawn, and long only in patches on open land", () => {
    const mown = field(LAWN).filter(({ kind }) => kind === "grass");
    expect(Math.max(...mown.map(({ height }) => height))).toBeLessThan(0.1);
    const open = field({ ...LAWN, openAt: () => 1 }).filter(({ kind }) => kind === "grass");
    const long = open.filter(({ height }) => height > 0.15).length / open.length;
    expect(long).toBeGreaterThan(0.2);
    expect(long).toBeLessThan(0.7);
    expect(open.some(({ height }) => height < 0.1)).toBe(true);
  });

  it("have few flowers: daisies and dandelions on a lawn, poppies only in long grass", () => {
    const kinds = (ground: MeadowGround) => {
      const all = field(ground);
      const flowers = all.filter(({ kind }) => kind !== "grass");
      return {
        share: flowers.length / all.length,
        names: new Set(flowers.map(({ kind }) => kind)),
      };
    };
    const lawn = kinds(LAWN);
    expect(lawn.share).toBeGreaterThan(0.01);
    expect(lawn.share).toBeLessThan(0.08);
    expect([...lawn.names].sort()).toEqual(["daisy", "dandelion"]);
    const open = kinds({ ...LAWN, openAt: () => 1 });
    expect(open.share).toBeLessThan(0.15);
    expect(open.names).toEqual(new Set(KINDS.slice(1)));
  });

  it("come in the order in which they end with the distance", () => {
    const ends = tufts({ ...LAWN, lawnAt: () => 0.6 }).list.map(({ end }) => end);
    expect(ends).toEqual([...ends].sort((a, b) => b - a));
    expect(endOf(0)).toBe(REACH);
    expect(endOf(1)).toBe(7);
  });
});

it("REQ-079 patches have soft edges and all values from 0 to 1", () => {
  const values = Array.from({ length: 2000 }, (_, i) => patches(i * 0.05 - 40, i * 0.013));
  expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...values)).toBeLessThan(1);
  expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.7);
  values.forEach((value, i) => {
    if (i > 0) expect(Math.abs(value - (values[i - 1] as number))).toBeLessThan(0.12);
  });
});
