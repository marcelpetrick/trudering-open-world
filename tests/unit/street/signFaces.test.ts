// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  drawSignAtlas,
  SIGN_CELL,
  SIGN_CODES,
  signSize,
  signUv,
} from "../../../src/street/signFaces";
import { fakeContext } from "./fakeCanvas";

describe("traffic sign atlas", () => {
  it("draws a front and a grey back for every sign code", () => {
    const context = fakeContext();
    drawSignAtlas(context);
    const texts = context.calls.filter(([name]) => name === "fillText").map(([, text]) => text);
    expect(texts).toEqual(["ZONE", "30", "50", "H"]);
    expect(context.calls.filter(([name]) => name === "fill").length).toBeGreaterThan(
      SIGN_CODES.length * 2,
    );
    expect(context.calls[0]).toEqual([
      "clearRect",
      0,
      0,
      SIGN_CELL * SIGN_CODES.length * 2,
      SIGN_CELL,
    ]);
  });

  it("maps each code and its back to half-pixel-inset cells", () => {
    const width = SIGN_CELL * SIGN_CODES.length * 2;
    expect(signUv("205", false)).toEqual([0.5 / width, 0, (SIGN_CELL - 1) / width, 1]);
    expect(signUv("224", true)[0]).toBe((9 * SIGN_CELL + 0.5) / width);
    expect(signUv("unknown", false)).toEqual(signUv("306", false));
  });

  it("gives every code a size in metres", () => {
    expect(SIGN_CODES.map((code) => signSize(code))).toEqual([0.9, 0.85, 0.85, 0.6, 0.45]);
    expect(signSize("unknown")).toBe(0.85);
  });
});
