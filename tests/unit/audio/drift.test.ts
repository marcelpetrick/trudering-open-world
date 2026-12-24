// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066: the squeal of a drift follows the slip and the speed; on soft ground it is a rustle.
import { describe, expect, test } from "vitest";
import {
  createSqueal,
  skidShare,
  squealLevel,
  squealVoice,
  type Slide,
} from "../../../src/audio/drift";
import { fakeContext } from "./fakeContext";

const slide = (slip: number, speed: number, soft = false): Slide => ({ slip, speed, soft });

describe("the voice", () => {
  test("is silent without a slide, at rest and for bad numbers", () => {
    expect(squealLevel(undefined)).toBe(0);
    expect(squealLevel(slide(0, 20))).toBe(0);
    expect(squealLevel(slide(1, 0))).toBe(0);
    expect(squealLevel(slide(NaN, 20))).toBe(0);
    expect(squealLevel(slide(1, Infinity))).toBe(0);
  });

  test("gets louder and higher with the slip and with the speed, up to a limit", () => {
    const gain = (slip: number, speed: number) => squealVoice(slide(slip, speed)).squeal;
    const hz = (slip: number, speed: number) => squealVoice(slide(slip, speed)).hz;
    expect(gain(1, 20)).toBeGreaterThan(gain(0.4, 20));
    expect(gain(1, 20)).toBeGreaterThan(gain(1, 6));
    expect(gain(1, 90)).toBe(gain(1, 40));
    expect(gain(1, 40)).toBeLessThanOrEqual(0.12);
    expect(hz(1, 20)).toBeGreaterThan(hz(0.4, 20));
    expect(hz(1, 20)).toBeGreaterThan(hz(1, 6));
    expect(hz(1, 90)).toBeLessThan(1400);
    expect(squealLevel(slide(1, 40))).toBe(1);
  });

  test("soft ground rustles and does not squeal, and is quieter", () => {
    const [road, grass] = [squealVoice(slide(1, 20)), squealVoice(slide(1, 20, true))];
    expect(road.squeal).toBeGreaterThan(0);
    expect(grass.squeal).toBe(0);
    expect(grass.rustle).toBeGreaterThan(road.rustle);
    expect(grass.rustle).toBeLessThan(road.squeal + road.rustle);
    expect(grass.rustleHz).toBeLessThan(road.rustleHz);
  });
});

test("the plain skid steps back behind the squeal, and a slide on grass is softer in all", () => {
  expect(skidShare(undefined)).toBe(1);
  expect(skidShare(slide(0.5, 12))).toBeCloseTo(0.8, 9);
  expect(skidShare(slide(1, 30))).toBeCloseTo(0.2, 9);
  // skidGain of car.ts is 0.3 in a full slide.
  const sum = (soft: boolean) => {
    const voice = squealVoice(slide(1, 24, soft));
    return voice.squeal + voice.rustle + 0.3 * skidShare(slide(1, 24, soft));
  };
  expect(sum(false)).toBeCloseTo(0.19, 9);
  expect(sum(true)).toBeCloseTo(0.145, 9);
});

describe("the nodes", () => {
  test("start with the first slide, follow it, and stop with it", () => {
    const { ctx, created } = fakeContext();
    const squeal = createSqueal(ctx, ctx.destination, {} as AudioBuffer);
    squeal.play(undefined);
    expect(created).toHaveLength(0);
    squeal.play(slide(1, 20));
    const sources = created.filter(({ start }) => start.mock.calls.length > 0);
    expect(sources.length).toBeGreaterThanOrEqual(3);
    const count = created.length;
    squeal.play(slide(0.5, 10, true));
    expect(created).toHaveLength(count);
    squeal.play(undefined);
    squeal.play(undefined);
    for (const { stop } of sources) expect(stop).toHaveBeenCalledTimes(1);
    const [level] = created;
    expect(level?.disconnect).not.toHaveBeenCalled();
    for (const { onended } of sources) onended?.();
    expect(level?.disconnect).toHaveBeenCalledTimes(1);
    squeal.play(slide(1, 20));
    expect(created.length).toBe(2 * count);
  });
});
