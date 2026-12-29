// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: which windows are lit at night, and in which light. The test runs the numbers of the shader
// itself: its functions use only what the language of the page has, too.
import { afterEach, describe, expect, it } from "vitest";
import { DAY, light } from "../../../src/look/light";
import {
  GLOW_FUNCTIONS,
  glowUniforms,
  LAMP_COLOURS,
  LIGHT_KINDS,
  MEAN_LIGHT,
  meanLight,
} from "../../../src/night/windowGlow";

afterEach(() => {
  light.set(DAY);
});

interface Glow {
  glowPick(place: number, house: number, use: number): number;
  glowShare(seed: number, wide: number): number;
  glowLit(column: number, storey: number, wall: number, seed: number, wide: number): number;
  glowKind(column: number, storey: number, wall: number, seed: number, wide: number): number;
}

/** The functions of the shader that take and give single numbers, as functions of the page. */
function run(): Glow {
  const code = GLOW_FUNCTIONS.replace(/vec3 \w+\([^)]*\) \{[\s\S]*?\n\}/g, "")
    .replace(/float (\w+)\(([^)]*)\) \{/g, (_, name: string, given: string) => {
      return `function ${name}(${given.replaceAll("float ", "")}) {`;
    })
    .replaceAll("float ", "let ");
  const names = ["glowPick", "glowShare", "glowLit", "glowKind"].join(", ");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the text is our own shader
  const make = new Function(
    `const fract = (x) => x - Math.floor(x); const step = (edge, x) => (x < edge ? 0 : 1);
    ${code}; return { ${names} };`,
  ) as () => Glow;
  return make();
}

const glow = run();
/** The windows of a house: two storeys with four windows on each of four walls. */
const windowsOf = (seed: number) =>
  [1, 6, 9, 14].flatMap((wall) =>
    [0, 1].flatMap((storey) => [0, 1, 2, 3].map((column) => [column, storey, wall, seed] as const)),
  );
const seeds = Array.from({ length: 256 }, (_, seed) => seed);
const share = (list: readonly number[]) => list.reduce((sum, one) => sum + one, 0) / list.length;

describe("REQ-075 the lit windows", () => {
  it("are about a third of all, and the same ones each time", () => {
    const lit = () => seeds.flatMap(windowsOf).map((at) => glow.glowLit(...at, 0));
    expect(share(lit())).toBeGreaterThan(0.28);
    expect(share(lit())).toBeLessThan(0.38);
    expect(lit()).toEqual(lit());
    expect(new Set(lit())).toEqual(new Set([0, 1]));
  });

  it("are few in some houses, and never all of a house", () => {
    const houses = seeds.map((seed) => share(windowsOf(seed).map((at) => glow.glowLit(...at, 0))));
    const quiet = houses.filter((part) => part < 0.13).length / houses.length;
    expect(quiet).toBeGreaterThan(0.12);
    expect(quiet).toBeLessThan(0.4);
    expect(Math.max(...houses)).toBeLessThan(0.85);
  });

  it("are few in schools, halls and offices", () => {
    const lit = seeds.flatMap(windowsOf).map((at) => glow.glowLit(...at, 1));
    expect(share(lit)).toBeGreaterThan(0.01);
    expect(share(lit)).toBeLessThan(0.1);
  });

  it("differ from wall to wall and from storey to storey of a house", () => {
    const row = (storey: number, wall: number, seed: number) =>
      [0, 1, 2, 3, 4, 5].map((column) => glow.glowLit(column, storey, wall, seed, 0)).join("");
    const same = (a: string, b: string) => Number(a === b);
    expect(share(seeds.map((seed) => same(row(0, 3, seed), row(0, 4, seed))))).toBeLessThan(0.4);
    expect(share(seeds.map((seed) => same(row(0, 3, seed), row(1, 3, seed))))).toBeLessThan(0.4);
  });

  it("are mostly warm, some cold and a few blue from a television", () => {
    const kinds = seeds.flatMap(windowsOf).map((at) => glow.glowKind(...at, 0));
    const part = (kind: number) => share(kinds.map((one) => Number(one === kind)));
    LIGHT_KINDS.forEach((expected, kind) => {
      expect(Math.abs(part(kind) - expected)).toBeLessThan(0.02);
    });
    expect(part(0)).toBeGreaterThan(0.7);
    expect(part(2)).toBeLessThan(0.1);
    expect(part(2)).toBeGreaterThan(0.03);
    const [warm, cold, television] = LAMP_COLOURS;
    expect(warm[0]).toBeGreaterThan(2 * warm[2]);
    expect(cold[2]).toBeGreaterThan(cold[0]);
    expect(television[2]).toBeGreaterThan(2 * television[0]);
    // Schools and offices have tubes: cold light.
    expect(new Set(windowsOf(7).map((at) => glow.glowKind(...at, 1)))).toEqual(new Set([1]));
  });
});

describe("REQ-075 the glow of a far wall", () => {
  it("is the mean of the lights of its windows", () => {
    const kinds = seeds.flatMap(windowsOf).map((at) => glow.glowKind(...at, 0));
    meanLight().forEach((channel, i) => {
      const seen = share(kinds.map((kind) => (LAMP_COLOURS[kind] ?? [])[i] ?? NaN));
      expect(channel).toBeCloseTo(seen, 1);
      expect(MEAN_LIGHT).toContain(channel.toFixed(3));
    });
  });
});

describe("REQ-075 the number that switches the windows on", () => {
  it("follows the light: 0 by day and 1 at night", () => {
    expect(glowUniforms.lookNight.value).toBe(0);
    light.set({ lamps: 1 });
    expect(glowUniforms.lookNight.value).toBe(1);
  });
});
