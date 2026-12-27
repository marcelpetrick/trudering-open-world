// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: where an animal is drawn between two fixed steps.
import { expect, it } from "vitest";
import { createBetween } from "../../../src/wildlife/between";
import type { AnimalView } from "../../../src/wildlife/model";
import { gaitOf } from "../../../src/wildlife/poses";

type Moving = { -readonly [K in keyof AnimalView]: AnimalView[K] };
const fawn = (): Moving => ({
  ...{ kind: "fawn", x: 10, y: 1, z: 20, heading: 0.5, phase: 6 },
  gait: gaitOf("fawn", "run"),
});

it("draws an animal on its way from the step before to the last one", () => {
  const between = createBetween();
  const animal = fawn();
  between.keep([animal]);
  Object.assign(animal, { x: 14, y: 3, z: 12, heading: 0.9 });
  expect(between.at([animal], 0)[0]).toMatchObject({ x: 10, y: 1, z: 20, heading: 0.5 });
  const [quarter] = between.at([animal], 0.25);
  expect(quarter).toEqual({ ...animal, x: 11, y: 1.5, z: 18, heading: 0.6 });
  // The herd itself is not changed.
  expect(animal.x).toBe(14);
});

it("takes the step on where the phase begins anew", () => {
  const between = createBetween();
  const animal = fawn();
  between.keep([animal]);
  animal.phase = 6.4 - 2 * Math.PI;
  expect(between.at([animal], 0.5)[0]?.phase).toBeCloseTo(6.2, 9);
});

it("draws an animal that has just woken up where it stands", () => {
  const between = createBetween();
  const [old, fresh] = [fawn(), fawn()];
  between.keep([old]);
  expect(between.at([fresh], 0.5)).toEqual([fresh]);
});
