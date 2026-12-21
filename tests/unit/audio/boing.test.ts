// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { boingRecipe } from "../../../src/audio/boing";

const even = () => 0.5;

describe("boingRecipe (REQ-047)", () => {
  it("twangs a light, short boing for the 0.5 m hop", () => {
    expect(boingRecipe(0.5, even)).toEqual({
      startHz: 190,
      endHz: 456,
      glide: 0.05,
      wobbleHz: 16,
      wobbleDepth: expect.closeTo(36.48, 9) as number,
      decay: 0.22,
      gain: 0.16,
    });
  });

  it("twangs a deeper, longer and louder boing for the 2.5 m jump", () => {
    const big = boingRecipe(2.5, even);
    expect(big.startHz).toBeCloseTo(142.5, 9);
    expect(big.endHz).toBeCloseTo(342, 9);
    expect(big.decay).toBeCloseTo(0.5, 9);
    expect(big.gain).toBeCloseTo(0.32, 9);
  });

  it("varies the pitch by up to ±4 % and treats odd heights as the hop", () => {
    expect(boingRecipe(0.5, () => 0).startHz).toBeCloseTo(190 * 0.96, 9);
    expect(boingRecipe(0.5, () => 1).startHz).toBeCloseTo(190 * 1.04, 9);
    expect(boingRecipe(Number.NaN, even)).toEqual(boingRecipe(0.5, even));
    expect(boingRecipe(9, even)).toEqual(boingRecipe(2.5, even));
  });
});
