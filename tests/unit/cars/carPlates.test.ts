// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: the letters of the invented number plates.
import { RedFormat } from "three";
import { describe, expect, it } from "vitest";
import {
  FIRST_LETTERS,
  LETTERS,
  LETTER_BOX,
  SECOND_LETTERS,
  inkAt,
  letterTexture,
} from "../../../src/cars/carPlates";

const from = ({ from, count }: { from: number; count: number }) =>
  LETTERS.slice(from, from + count).join("");

describe("REQ-077 letters", () => {
  it("are dark on their strokes, grey at the edge and empty beside them", () => {
    // I is one stroke at x = 2.
    expect(inkAt("I", 2, 3)).toBeGreaterThan(0.7);
    expect(inkAt("I", 2.42, 3)).toBeCloseTo(0.5, 6);
    expect(inkAt("I", 3.6, 3)).toBe(0);
    // The stroke ends at y = 0 and y = 6.
    expect(inkAt("I", 2, 7.5)).toBe(0);
    expect(inkAt("?", 2, 3)).toBe(0);
  });

  it("have ten digits first and the letters a plate and a taxi sign need", () => {
    expect(LETTERS.slice(0, 10).join("")).toBe("0123456789");
    for (const letter of "MDTAXI") expect(LETTERS).toContain(letter);
    expect(from(FIRST_LETTERS)).toBe("LTUXYZPF");
    expect(from(SECOND_LETTERS)).toBe("PFAEKN");
  });

  it("lie side by side in one small picture", () => {
    const { image, format } = letterTexture();
    const [width, height] = [image.width / LETTERS.length, image.height];
    expect(letterTexture().image).toBe(image);
    expect(format).toBe(RedFormat);
    expect([width, height]).toEqual([20, 28]);
    expect(LETTER_BOX[0]).toBeCloseTo(6, 9);
    const data = image.data as Uint8Array;
    const at = (letter: string, column: number, row: number) =>
      data[row * image.width + LETTERS.indexOf(letter) * width + column] ?? -1;
    // The upright stroke of I is in the middle of its cell; no letter reaches the next one.
    expect(at("I", 10, 14)).toBeGreaterThan(160);
    expect(at("I", 3, 14)).toBe(0);
    for (const letter of LETTERS) expect(at(letter, 0, 14)).toBeLessThan(90);
  });
});
