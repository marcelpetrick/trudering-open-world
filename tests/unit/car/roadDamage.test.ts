// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { kerbContact } from "../../../src/car/roadDamage";

const car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

test("raised kerbs report a wheel impact and a parallel scrape; flush edges stay free", () => {
  const bank = {
    surfaceAt: (x: number) => (x < 0.8 ? ("carriageway" as const) : ("sidewalk" as const)),
    groundAt: (x: number) => (x < 0.8 ? 0 : 0.12),
  };
  expect(kerbContact(car, car, bank)).toBeUndefined();
  expect(kerbContact(car, { ...car, x: 0.18 }, { ...bank, groundAt: () => 0 })).toBeUndefined();
  expect(kerbContact(car, { ...car, x: 0.18 }, bank)).toMatchObject({
    kind: "kerb",
    impactSpeed: expect.closeTo(10.8) as number,
    slideSpeed: 0,
    normal: [-1, 0],
  });
  expect(kerbContact(car, { ...car, z: 0.2 }, bank)).toMatchObject({
    kind: "kerb",
    impactSpeed: 0,
    slideSpeed: expect.closeTo(12) as number,
    normal: [-1, 0],
  });
  expect(kerbContact(car, { ...car, z: 0.01 }, bank)).toBeUndefined();
  // The wheel ends beyond the edge probe's reach, so the normal follows the crossing.
  expect(kerbContact(car, { ...car, x: 0.5 }, bank)).toEqual({
    kind: "kerb",
    point: [1.28, -1.3],
    impactSpeed: 30,
    slideSpeed: 0,
    normal: [-1, -0],
  });
});
