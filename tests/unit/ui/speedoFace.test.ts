// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064, A-63: the picture of the speedometer.
import { describe, expect, it } from "vitest";
import { PLANE_SCALE, vehicleScale } from "../../../src/ui/speedoGauge";
import { LIVE_PARTS, faceMarkup, livePart } from "../../../src/ui/speedoFace";

const count = (markup: string, pattern: RegExp) => (markup.match(pattern) ?? []).length;
const numbers = (markup: string) =>
  [...markup.matchAll(/<text class="number[^"]*"[^>]*>(\d+)</g)].map(([, text]) => Number(text));
const has = (markup: string, part: string) => markup.includes(`data-live="${part}"`);

describe("the full dial (REQ-064)", () => {
  const face = faceMarkup("full", vehicleScale("hatchback"));

  it("has marks, numbers, one red mark and every live part once", () => {
    // One mark each 10 km/h from 0 to 220; the red one at 50 is one of them.
    expect(count(face, /class="mark/g)).toBe(23);
    expect(count(face, /class="mark long/g)).toBe(13);
    expect(count(face, /class="mark[^"]* limit"/g)).toBe(1);
    expect(numbers(face)).toEqual([0, 20, 50, 80, 100, 120, 140, 160, 180, 200, 220]);
    // Only the compact form has the arc.
    for (const part of LIVE_PARTS)
      expect(count(face, new RegExp(`data-live="${part}"`, "g")), part).toBe(
        part === "arc" ? 0 : 1,
      );
    expect(face).toContain("km/h");
    expect(livePart("needle")).toBe('[data-live="needle"]');
  });

  it("puts the marks where the needle points", () => {
    // 110 km/h is the top of this scale: a short mark up from the middle (100, 100).
    expect(face).toContain('d="M100.0 13.0L100.0 20.0"');
    // The tank reaches the top at 40 km/h with a long mark.
    expect(faceMarkup("full", vehicleScale("tank"))).toContain('d="M100.0 13.0L100.0 25.0"');
  });

  it("starts the red zone of the engine where the gearbox shifts up", () => {
    // 6400 of 7000 rpm: the last 8.571 % of the arc.
    expect(face).toContain('stroke-dasharray="8.571 100" stroke-dashoffset="-91.429"');
  });
});

describe("the smaller forms (REQ-064)", () => {
  it("has fewer numbers and no trip on a small dial, and only marks and the speed on a tiny one", () => {
    const small = faceMarkup("small", vehicleScale("hatchback"));
    expect(numbers(small)).toEqual([0, 50, 80, 120, 160, 200]);
    expect(LIVE_PARTS.filter((part) => has(small, part))).toEqual([
      "needle",
      "speed",
      "gear",
      "engine",
      "total",
    ]);
    const tiny = faceMarkup("tiny", vehicleScale("hatchback"));
    expect(numbers(tiny)).toEqual([]);
    expect(count(tiny, /class="mark[^"]* limit"/g)).toBe(1);
    expect(LIVE_PARTS.filter((part) => has(tiny, part))).toEqual([
      "needle",
      "speed",
      "gear",
      "engine",
    ]);
    expect(faceMarkup("tiny", PLANE_SCALE)).not.toContain("airspeed");
  });

  it("is the number under a thin arc with the red mark in the compact form", () => {
    const compact = faceMarkup("compact", vehicleScale("tank"));
    expect(LIVE_PARTS.filter((part) => has(compact, part))).toEqual(["speed", "gear", "arc"]);
    expect(numbers(compact)).toEqual([]);
    // 50 of 80 km/h.
    expect(compact).toContain('stroke-dasharray="3 100" stroke-dashoffset="-61.000"');
    expect(compact).toContain("km/h");
  });
});

it("has the way of the bicycle on it, and no gear, engine and red mark (REQ-093)", () => {
  const face = faceMarkup("full", vehicleScale("bicycle"));
  expect(LIVE_PARTS.filter((part) => has(face, part))).toEqual([
    "needle",
    "speed",
    "total",
    "trip",
  ]);
  expect(face).not.toContain("airspeed");
  expect(face).not.toContain("limit");
});

describe("the airplane (REQ-064)", () => {
  it("has no gear, engine, odometer and red mark, but the word airspeed", () => {
    const face = faceMarkup("full", PLANE_SCALE);
    expect(LIVE_PARTS.filter((part) => has(face, part))).toEqual(["needle", "speed"]);
    expect(face).toContain(">airspeed<");
    expect(face).not.toContain("limit");
    const compact = faceMarkup("compact", PLANE_SCALE);
    expect(LIVE_PARTS.filter((part) => has(compact, part))).toEqual(["speed", "arc"]);
    expect(compact).not.toContain("limit");
    expect(faceMarkup("full", vehicleScale("tank"))).not.toContain("airspeed");
  });
});
