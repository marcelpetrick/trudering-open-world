// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-070: the calls of the crows come from their side and get quieter with the distance.
import { describe, expect, it } from "vitest";
import { CALL_PLACES, createCrowHearing, type CallKind } from "../../../src/audio/crowCalls";

/** The player at the start of the axes looks along +z: to the right is -x. */
const EAR = { x: 0, z: 0, height: 0, rightX: -1, rightZ: 0 };
const hear = createCrowHearing();
const one = (kind: CallKind, x: number, z: number, ear = EAR) => {
  const [voice] = hear([{ kind, x, z }], 0, ear)?.calls ?? [];
  if (!voice) throw new Error("not heard");
  return voice;
};
const mean = (kind: CallKind, field: "rate" | "gain") => {
  const voices = Array.from({ length: 200 }, () => one(kind, 0, 4)[field]);
  return voices.reduce((sum, value) => sum + value, 0) / voices.length;
};

describe("a call of a crow (REQ-070)", () => {
  it("comes from the side where the crow is", () => {
    expect(one("call", -20, 0).pan).toBeCloseTo(0.85, 9);
    expect(one("call", 20, 0).pan).toBeCloseTo(-0.85, 9);
    expect(one("call", 0, 20).pan).toBeCloseTo(0, 9);
    // Close to the head it is in both ears.
    expect(one("call", -1, 0).pan).toBeCloseTo(0.85 / 3, 9);
    // The player turned round.
    expect(one("call", -20, 0, { ...EAR, rightX: 1 }).pan).toBeCloseTo(-0.85, 9);
  });

  it("gets quieter with the distance and with the height, down to nothing", () => {
    const gain = (z: number, height = 0) => one("alarm", 0, z, { ...EAR, height }).gain;
    expect(gain(2)).toBe(1);
    expect(gain(5)).toBe(1);
    expect(gain(20)).toBeCloseTo((5 / 20 - 5 / 160) / (1 - 5 / 160), 9);
    expect(gain(80)).toBeLessThan(gain(20));
    expect(gain(0, 40)).toBe(gain(40));
    expect(hear([{ kind: "alarm", x: 0, z: 160 }], 0, EAR)?.calls).toEqual([]);
  });

  it("is quicker and higher when the crow is happy, and quiet when it begs", () => {
    expect(mean("happy", "rate")).toBeGreaterThan(mean("call", "rate") + 0.2);
    expect(mean("beg", "gain")).toBeLessThan(mean("happy", "gain"));
    expect(mean("alarm", "gain")).toBeGreaterThan(mean("call", "gain"));
  });

  it("uses every cut of the recording, and only these", () => {
    const kinds = ["call", "alarm", "happy", "beg"] as const;
    const used = kinds.flatMap((kind) => Array.from({ length: 80 }, () => one(kind, 0, 4).place));
    expect(new Set(used)).toEqual(new Set(CALL_PLACES.keys()));
  });

  it("is the same with the same random numbers", () => {
    const calls = [{ kind: "call", x: 3, z: 9 }] as const;
    expect(createCrowHearing()(calls, 0, EAR)).toEqual(createCrowHearing()(calls, 0, EAR));
  });
});

describe("the flock in the background", () => {
  const level = (distance: number | undefined, height = 0) =>
    hear([], distance, { ...EAR, height })?.level;

  it("is full on the pitches, falls with the distance and ends before the crows do", () => {
    expect(level(0)).toBe(1);
    expect(level(60)).toBeCloseTo((0.25 - 0.075) / (1 - 0.075), 9);
    expect(level(0, 60)).toBe(level(60));
    expect(level(200)).toBe(0);
  });

  it("is not there without the crows", () => {
    expect(hear([{ kind: "call", x: 0, z: 0 }], undefined, EAR)).toBeUndefined();
  });
});
