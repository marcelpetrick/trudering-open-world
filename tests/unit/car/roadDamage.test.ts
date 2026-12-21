// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { kerbContact, withStreetObstacles } from "../../../src/car/roadDamage";
import { emptyStreetLife } from "../../../src/street/furniture";

const car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

test("mapped fences and posts report the normal of their first impact", () => {
  const street = emptyStreetLife();
  street.fences.push(
    {
      p: [
        [-1, 4],
        [1, 4],
      ],
      h: 1.2,
    },
    {
      p: [
        [0, 0],
        [0, 0],
      ],
      h: 1,
    },
  );
  street.hedges.push(
    {
      p: [
        [59, 4],
        [61, 4],
      ],
      h: 0.1,
    },
    {
      p: [
        [49, 4],
        [51, 4],
      ],
      h: 1.2,
    },
  );
  street.lamps.push([10, 4, 0]);
  street.signs.push([20, 4, 0, "test"]);
  street.bollards.push([30, 4]);
  street.signals.push({ x: 40, z: 4, heading: 0, kind: "car", group: 0 });
  const grid = withStreetObstacles(createCarCollisionGrid([]), street);
  const collide = (x: number) => collideCar(grid, { ...car, x }, { ...car, x, z: 5, speed: 20 });
  expect(collide(0).contact).toMatchObject({ kind: "fence", normal: [0, -1] });
  for (const x of [10, 20, 30, 40]) {
    const contact = collide(x).contact;
    expect(contact?.kind).toBe("post");
    expect(Math.abs(contact?.normal[0] ?? NaN)).toBe(0);
    expect(contact?.normal[1]).toBe(-1);
  }
  expect(collide(50).contact).toMatchObject({ kind: "fence", normal: [0, -1] });
  expect(collide(60).contact).toBeUndefined();
});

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
