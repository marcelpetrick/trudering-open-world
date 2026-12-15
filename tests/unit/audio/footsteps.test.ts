// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { SURFACES, footPlants, stepIntensity, stepRecipe } from "../../../src/audio/footsteps";

const fixed = (value: number) => () => value;

describe("footPlants", () => {
  it("counts a plant at each leg extreme (stride = π/2 + kπ)", () => {
    expect(footPlants(0, 1.5)).toBe(0);
    expect(footPlants(1.5, 1.6)).toBe(1);
    expect(footPlants(1.6, 4.7)).toBe(0);
    expect(footPlants(4.7, 4.75)).toBe(1);
    expect(footPlants(0, 2 * Math.PI + 1.6)).toBe(3);
  });
  it("counts no plant when standing or when the phase goes back", () => {
    expect(footPlants(2, 2)).toBe(0);
    expect(footPlants(5, 1)).toBe(0);
  });
});

describe("stepIntensity", () => {
  it("is 0 standing, 0.5 at walking pace and 1 at running pace", () => {
    expect(stepIntensity(0, 1.4, 4)).toBe(0);
    expect(stepIntensity(0.7, 1.4, 4)).toBe(0.25);
    expect(stepIntensity(1.4, 1.4, 4)).toBe(0.5);
    expect(stepIntensity(2.7, 1.4, 4)).toBe(0.75);
    expect(stepIntensity(4, 1.4, 4)).toBe(1);
    expect(stepIntensity(9, 1.4, 4)).toBe(1);
  });
});

describe("stepRecipe", () => {
  it("lists five surfaces", () => {
    expect(SURFACES).toEqual(["asphalt", "paving", "grass", "forest", "indoor"]);
  });
  it("makes a short, bright click on asphalt at walking pace without variation", () => {
    const recipe = stepRecipe("asphalt", 0.5, fixed(0.5));
    expect(recipe.noiseHz).toBe(2500);
    expect(recipe.noiseQ).toBe(1.2);
    expect(recipe.noiseDecay).toBeCloseTo(0.05 * 0.85, 10);
    expect(recipe.noiseGain).toBeCloseTo(0.35 * 0.7, 10);
    expect(recipe.thumpHz).toBe(110);
    expect(recipe.thumpDecay).toBeCloseTo(0.06 * 0.85, 10);
    expect(recipe.thumpGain).toBeCloseTo(0.3 * 0.7 * 1, 10);
    expect(recipe.grains).toEqual([]);
  });
  it("makes a soft, dull swish with rustling grains on grass", () => {
    const grass = stepRecipe("grass", 0.5, fixed(0.5));
    const asphalt = stepRecipe("asphalt", 0.5, fixed(0.5));
    expect(grass.noiseHz).toBeLessThan(asphalt.noiseHz / 2);
    expect(grass.noiseDecay).toBeGreaterThan(asphalt.noiseDecay * 2);
    expect(grass.grains).toEqual(Array(4).fill({ at: 0.04, gain: 0.08 * 0.7 }));
  });
  it("crackles more on the forest floor and knocks indoors", () => {
    expect(stepRecipe("forest", 0.5, fixed(0.5)).grains).toHaveLength(7);
    expect(stepRecipe("paving", 0.5, fixed(0.5)).grains).toHaveLength(1);
    const indoor = stepRecipe("indoor", 0.5, fixed(0.5));
    expect(indoor.noiseQ).toBe(3);
    expect(indoor.thumpHz).toBe(160);
  });
  it("is louder and shorter when running", () => {
    const walk = stepRecipe("asphalt", 0.5, fixed(0.5));
    const run = stepRecipe("asphalt", 1, fixed(0.5));
    expect(run.noiseGain).toBeCloseTo(0.35, 10);
    expect(run.thumpGain).toBeCloseTo(0.3 * 1.3, 10);
    expect(run.noiseDecay).toBeCloseTo(0.05 * 0.7, 10);
    expect(run.noiseGain).toBeGreaterThan(walk.noiseGain);
  });
  it("clamps the intensity to 0..1", () => {
    expect(stepRecipe("grass", 3, fixed(0.5))).toEqual(stepRecipe("grass", 1, fixed(0.5)));
    expect(stepRecipe("grass", -1, fixed(0.5))).toEqual(stepRecipe("grass", 0, fixed(0.5)));
  });
  it("gives finite numbers for a non-finite intensity, as for 0", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity, undefined as unknown as number]) {
      const recipe = stepRecipe("forest", bad, fixed(0.5));
      expect(Object.values(recipe).filter((v) => typeof v === "number")).toSatisfy(
        (values: number[]) => values.every(Number.isFinite),
      );
      expect(recipe.grains.every((g) => Number.isFinite(g.gain) && Number.isFinite(g.at))).toBe(
        true,
      );
      expect(recipe).toEqual(stepRecipe("forest", 0, fixed(0.5)));
    }
  });
  it("varies the pitch by ±6 % and the level by ±15 %", () => {
    const low = stepRecipe("asphalt", 1, fixed(0));
    const high = stepRecipe("asphalt", 1, fixed(1));
    expect(low.noiseHz).toBeCloseTo(2500 * 0.94, 6);
    expect(high.noiseHz).toBeCloseTo(2500 * 1.06, 6);
    expect(low.noiseGain).toBeCloseTo(0.35 * 0.85, 10);
    expect(high.noiseGain).toBeCloseTo(0.35 * 1.15, 10);
  });
});
