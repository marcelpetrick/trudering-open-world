// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-019, REQ-028: what the game tells the sound (ground under the foot, footfalls, the
// distance of a honk, the engine of the player's car).
import { describe, expect, it } from "vitest";
import {
  HONK_FAR,
  HONK_NEAR,
  carAudioOptions,
  groundSurface,
  honkGain,
  landings,
  rollingNoise,
  soundMode,
} from "../../../src/audio/bridge";
import type { CarState } from "../../../src/car/physics";
import { TYRE_SURFACES } from "../../../src/audio/car";
import { bicycle } from "../../../src/car/bicycleSpec";
import { buggy, redHatchback, tank } from "../../../src/car/spec";

/** Two feet in the figure frame: the left 0.1 m to the side and 0.3 m ahead, the right behind. */
const feet = (left: boolean, right: boolean) => ({
  feet: [
    { planted: left, x: 0.1, z: 0.3 },
    { planted: right, x: -0.1, z: -0.3 },
  ] as const,
});
const body = { x: 10, z: 20, heading: 0 };

describe("groundSurface", () => {
  it("maps the road surface under the foot to a footstep sound", () => {
    expect(groundSurface("carriageway")).toBe("asphalt");
    expect(groundSurface("sidewalk")).toBe("paving");
    expect(groundSurface("other")).toBe("grass");
  });
  it("is grass without road data", () => {
    expect(groundSurface(undefined)).toBe("grass");
  });
});

describe("landings", () => {
  it("gives the ground spot of each foot that lands in the step, in world space", () => {
    expect(landings(feet(false, true), feet(true, true), body)).toEqual([{ x: 10.1, z: 20.3 }]);
    expect(landings(feet(true, false), feet(true, true), body)).toEqual([{ x: 9.9, z: 19.7 }]);
    expect(landings(feet(false, false), feet(true, true), body)).toHaveLength(2);
  });
  it("turns the figure frame with the heading (zero faces +z, positive turns to +x)", () => {
    const [spot] = landings(feet(false, true), feet(true, true), { ...body, heading: Math.PI / 2 });
    expect(spot?.x).toBeCloseTo(10.3, 12);
    expect(spot?.z).toBeCloseTo(19.9, 12);
  });
  it("gives no spot while a foot stands, swings or lifts", () => {
    expect(landings(feet(true, true), feet(true, true), body)).toEqual([]);
    expect(landings(feet(false, true), feet(false, true), body)).toEqual([]);
    expect(landings(feet(true, true), feet(false, true), body)).toEqual([]);
  });
});

describe("honkGain", () => {
  it("is full up to HONK_NEAR and falls with 1 / distance beyond", () => {
    expect(HONK_NEAR).toBe(5);
    expect(honkGain(0)).toBe(1);
    expect(honkGain(HONK_NEAR)).toBe(1);
    expect(honkGain(10)).toBe(0.5);
    expect(honkGain(50)).toBe(0.1);
  });
  it("is silent from HONK_FAR on, and for a distance that is not a number", () => {
    expect(HONK_FAR).toBe(250);
    expect(honkGain(HONK_FAR - 1)).toBeCloseTo(5 / 249, 12);
    expect(honkGain(HONK_FAR)).toBe(0);
    expect(honkGain(Number.NaN)).toBe(0);
    expect(honkGain(Number.POSITIVE_INFINITY)).toBe(0);
  });
  it("treats a negative distance as near", () => {
    expect(honkGain(-3)).toBe(1);
  });
});

describe("soundMode", () => {
  it("runs the vehicle only while its driver sits in it, not from the airplane (REQ-057)", () => {
    const states = ["foot", "pogo", "picnic", "car", "plane"] as const;
    expect(states.map((state) => [state, soundMode({ state }, redHatchback)])).toEqual([
      ["foot", "walk"],
      ["pogo", "walk"],
      ["picnic", "walk"],
      ["car", "car"],
      ["plane", "walk"],
    ]);
  });
});

describe("the bicycle, which has no engine (REQ-093)", () => {
  it("sounds as on foot, also while the player rides", () => {
    expect(soundMode({ state: "car" }, bicycle)).toBe("walk");
  });
  it("has 0.3 of the tyre noise of a car, by the ground and the speed", () => {
    const noise = (speed: number, surface?: "sidewalk") =>
      rollingNoise(bicycle, { speed }, surface);
    const { carriageway, sidewalk } = TYRE_SURFACES;
    expect(noise(6)).toEqual({
      gain: expect.closeTo(0.3 * carriageway.gain * (6 / 40), 12) as number,
      cutoffHz: carriageway.cutoffHz,
    });
    expect(noise(-6, "sidewalk")).toEqual({
      gain: expect.closeTo(0.3 * sidewalk.gain * (6 / 40), 12) as number,
      cutoffHz: sidewalk.cutoffHz,
    });
    expect(noise(0)?.gain).toBe(0);
  });
  it("is silent in the air, and an engine brings its own noise", () => {
    const flight = { y: 1, climb: 0, above: 1 } as NonNullable<CarState["flight"]>;
    expect(rollingNoise(bicycle, { speed: 6, flight }, undefined)?.gain).toBe(0);
    expect(rollingNoise(redHatchback, { speed: 6 }, undefined)).toBeUndefined();
  });
});

describe("carAudioOptions", () => {
  it("takes the cylinders of each vehicle, so each engine has its own pitch (REQ-058)", () => {
    expect([buggy, tank].map((spec) => carAudioOptions(spec).engine.cylinders)).toEqual([2, 12]);
  });
  it("gives the sound the idle, redline and braking of the car", () => {
    expect(carAudioOptions(redHatchback)).toEqual({
      engine: { idleRpm: 900, redlineRpm: 6800, cylinders: 4 },
      brakeDecel: 9.7,
      shiftSeconds: 0.25,
    });
    // The sound of a shift lasts as long as the gearbox drives no wheel.
    expect(carAudioOptions(buggy).shiftSeconds).toBe(0.2);
  });
});
