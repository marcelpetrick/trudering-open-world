// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test, vi } from "vitest";
import { collideCar, createCarCollisionGrid } from "../../../src/car/collision";
import { MIN_IMPACT_SPEED } from "../../../src/car/damage";
import { stepCar, type CarState } from "../../../src/car/physics";
import { redHatchback, tank } from "../../../src/car/spec";
import { resolveCarCollision } from "./fixtures";

test("driving into a building stops the car outside its footprint", () => {
  const grid = createCarCollisionGrid([
    [
      [-10, 5],
      [10, 5],
      [10, 9],
      [-10, 9],
    ],
  ]);
  let car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  for (let frame = 0; frame < 180; frame++) {
    const next = stepCar(car, { throttle: 1, steer: 0, brake: false, handbrake: false });
    car = resolveCarCollision(grid, car, next);
  }
  expect(car.speed).toBe(0);
  expect(car.z + 2.05).toBeLessThanOrEqual(5);
  expect(car.z + 2.05).toBeCloseTo(5, 5);
});

const pose = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
const STILL_TYRES = {
  ...{ yawRate: 0, lateralAccel: 0, slipAngle: 0, frontSlip: 0, rearSlip: 0 },
  ...{ rearLocked: false, roadSteer: 0, loadShift: 0, brakeSlip: 0 },
};

function rectangle(x: number, z: number, farX: number, farZ: number) {
  return [
    [x, z],
    [farX, z],
    [farX, farZ],
    [x, farZ],
  ] as const;
}

test("filters broad-phase candidates and accepts closed rings in either winding", () => {
  const reversedClosed = [
    [0, 0],
    [0, 4],
    [4, 4],
    [4, 0],
    [0, 0],
  ] as const;
  const grid = createCarCollisionGrid(
    [
      [],
      [
        [0, 0],
        [1, 0],
      ],
      reversedClosed,
      rectangle(50, 50, 60, 60),
    ],
    [{ x: 1, z: 1, radius: 0 }],
    2,
  );
  const free = { ...pose, x: -1, z: 2 };
  // Same previous and proposed pose: a static overlap test, no sweep along a path.
  expect(resolveCarCollision(grid, free, free)).toBe(free);
  const nearby = { ...free, x: -0.5 };
  expect(resolveCarCollision(grid, free, nearby)).toEqual({ ...nearby, x: -0.900001 });
  const far = { ...pose, x: 10, z: 10 };
  expect(resolveCarCollision(grid, far, far).x).toBe(10);
  expect(() => createCarCollisionGrid([], [], 0)).toThrow(RangeError);
  expect(() => createCarCollisionGrid([], [], Number.NaN)).toThrow(RangeError);
});

test("resolves against the boundary of a concave building", () => {
  const grid = createCarCollisionGrid([
    [
      [0, 0],
      [12, 0],
      [12, 4],
      [4, 4],
      [4, 12],
      [0, 12],
    ],
  ]);
  const inNotch = { ...pose, x: 5.2, z: 8 };
  expect(resolveCarCollision(grid, inNotch, inNotch)).toBe(inNotch);
  const hit = { ...inNotch, x: 4.65 };
  const result = resolveCarCollision(grid, inNotch, hit);
  expect(result.x).toBeCloseTo(4.900001, 12);
  expect(result.z).toBeCloseTo(8, 12);
});

test("a clockwise courtyard stays open within its enclosing footprint", () => {
  const outer = rectangle(0, 0, 20, 20);
  const frontPorch = rectangle(1, 1, 3, 3);
  const courtyard = [...rectangle(4, 4, 16, 16)].reverse();
  const island = rectangle(12, 8, 14, 12);
  const grid = createCarCollisionGrid([frontPorch, outer, courtyard, island]);
  const inside = { ...pose, x: 7, z: 10 };
  expect(resolveCarCollision(grid, inside, inside)).toBe(inside);
  const againstWall = { ...inside, x: 4.5 };
  const wall = resolveCarCollision(grid, inside, againstWall);
  expect(wall.x).toBeCloseTo(4.900001, 12);
  expect(wall.z).toBeCloseTo(10, 12);
  const crossingIsland = { ...inside, x: 11.6 };
  const before = resolveCarCollision(grid, inside, crossingIsland);
  expect(before.x).toBeCloseTo(11.099999, 12);
  expect(before.z).toBeCloseTo(10, 12);
});

test("a courtyard stays open whichever of its vertices comes first, also one on the outer wall", () => {
  const outer = rectangle(0, 0, 20, 20);
  // Clockwise ring with its first vertex (10, 20) on the top wall of the footprint.
  const courtyard = [
    [10, 20],
    [16, 14],
    [16, 4],
    [4, 4],
    [4, 14],
  ] as const;
  const clear = { ...pose, x: 10, z: 10 };
  for (let start = 0; start < courtyard.length; start++) {
    const ring = [...courtyard.slice(start), ...courtyard.slice(0, start)];
    const grid = createCarCollisionGrid([outer, ring]);
    expect(resolveCarCollision(grid, clear, clear), `ring starts at vertex ${start}`).toBe(clear);
    const wall = resolveCarCollision(grid, clear, { ...clear, x: 4.5 });
    expect(wall.x).toBeCloseTo(4.900001, 12);
  }
});

test("a clockwise footprint in a concave notch remains a separate obstacle", () => {
  const outer = [
    [0, 0],
    [12, 0],
    [12, 4],
    [4, 4],
    [4, 12],
    [0, 12],
  ] as const;
  const grid = createCarCollisionGrid([outer, [...rectangle(7, 7, 9, 9)].reverse()]);
  const start = { ...pose, x: 5.5, z: 8 };
  expect(resolveCarCollision(grid, start, start)).toBe(start);
  expect(resolveCarCollision(grid, start, { ...start, x: 6.5 })).toEqual({
    ...start,
    x: expect.closeTo(6.099999, 12) as number,
  });
});

test("a turned building far from the origin keeps its courtyard open and its notch solid", () => {
  const heading = 0.6;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  /** From the frame of the building to the world; the car faces along its z axis. */
  const world = (x: number, z: number) =>
    [-240 + x * cos + z * sin, 310 - x * sin + z * cos] as const;
  const turned = (ring: readonly (readonly [number, number])[]) =>
    ring.map(([x, z]) => world(x, z));
  const hall = [
    ...[[0, 0] as const, [30, 0] as const, [30, 8] as const],
    ...[[20, 8] as const, [20, 20] as const, [0, 20] as const],
  ];
  const courtyard = [...rectangle(4, 4, 16, 16)].reverse();
  // Clockwise as a courtyard, and inside the bounds of the hall, but beside its walls.
  const shed = [...rectangle(25, 14, 29, 19)].reverse();
  for (let first = 0; first < 4; first++) {
    const from = (ring: typeof shed) => [...ring.slice(first), ...ring.slice(0, first)];
    const grid = createCarCollisionGrid([hall, from(courtyard), from(shed)].map(turned));
    const at = (x: number, z: number) => {
      const [worldX, worldZ] = world(x, z);
      return { ...pose, x: worldX, z: worldZ, heading };
    };
    /** Where the car ends, in the frame of the building. */
    const drive = (start: CarState, end: CarState) => {
      const { x, z } = resolveCarCollision(grid, start, end);
      const [dx, dz] = [x + 240, z - 310];
      return [dx * cos - dz * sin, dx * sin + dz * cos];
    };
    const inside = at(10, 10);
    expect(resolveCarCollision(grid, inside, inside)).toBe(inside);
    // Half the width of the car is 0.9 m, half its length 2.05 m.
    expect(drive(inside, at(4.5, 10))).toEqual([expect.closeTo(4.9, 5), expect.closeTo(10, 5)]);
    expect(drive(inside, at(10, 14.2))).toEqual([expect.closeTo(10, 5), expect.closeTo(13.95, 5)]);
    const between = at(22, 15);
    expect(resolveCarCollision(grid, between, between)).toBe(between);
    expect(drive(between, at(24.4, 15))).toEqual([expect.closeTo(24.1, 5), expect.closeTo(15, 5)]);
    expect(drive(between, at(20.7, 15))).toEqual([expect.closeTo(20.9, 5), expect.closeTo(15, 5)]);
  }
});

test("the rotated footprint rebounds slightly on a fast frontal impact", () => {
  const grid = createCarCollisionGrid([rectangle(5, -10, 7, 10)]);
  const entry = { ...pose, x: 2.8, heading: Math.PI / 2, speed: 10 };
  const impact = { ...entry, x: 3 };
  const result = resolveCarCollision(grid, entry, impact);
  expect(result.x).toBeCloseTo(2.949999, 12);
  expect(result.z).toBeCloseTo(0, 12);
  expect(result.speed).toBeCloseTo(-0.8, 12);
});

test("a drifting car hits a wall at its velocity projected onto the normal", () => {
  const grid = createCarCollisionGrid([rectangle(-4, -10, -1, 10)]);
  const slip = Math.PI / 6;
  const before = { ...pose, speed: 20 };
  const after = { ...before, x: -1 / 6, z: Math.sqrt(3) / 6 };
  const hit = collideCar(grid, before, after, undefined, slip);
  expect(hit.contact?.impactSpeed).toBeCloseTo(10, 12);
  expect(hit.car.speed).toBeCloseTo(-1.6, 12);
});

test("a shallow slide along a wall keeps 98 percent of the speed and reports the scrape", () => {
  const grid = createCarCollisionGrid([rectangle(-4, -10, -1, 10)]);
  const speed = 20;
  const slip = 0.1;
  const observe = vi.fn();
  for (const x of [-0.099999, -0.100001]) {
    // Both sides of the resting clearance use the sampled sweep.
    const start = { ...pose, x, speed };
    const hit = collideCar(grid, start, { ...start, x: x - 0.03, z: 0.33 }, observe, slip);
    expect(hit.car.x).toBeCloseTo(-0.099999, 12);
    expect(hit.car.speed).toBe(19.6);
    expect(hit.contact?.kind).toBe("building");
    expect(hit.contact?.normal[0]).toBeCloseTo(1, 6);
    expect(hit.contact?.normal[1]).toBeCloseTo(0, 6);
    expect(hit.contact?.impactSpeed).toBeCloseTo(speed * Math.sin(slip), 5);
    expect(hit.contact?.slideSpeed).toBeCloseTo(speed * Math.cos(slip), 5);
  }
  expect(observe.mock.calls).toEqual([
    ["wall", 20],
    ["wall", 20],
  ]);
});

test("the scene observer receives the incoming speed at a trunk", () => {
  const grid = createCarCollisionGrid([], [{ x: 0, z: 3, radius: 0.25 }]);
  const start = { ...pose, speed: 10 };
  const observe = vi.fn();
  const hit = collideCar(grid, start, { ...start, z: 1 }, observe);
  expect(hit.contact?.kind).toBe("tree");
  expect(hit.car.speed).toBe(-0.8);
  expect(observe.mock.calls).toEqual([["trunk", 10]]);
});

test("stops an inward glancing impact and preserves motion away from a wall", () => {
  const grid = createCarCollisionGrid([rectangle(1, -6, 4, 6)]);
  const impact = { ...pose, heading: Math.PI / 4, speed: 2 };
  const result = resolveCarCollision(grid, impact, impact);
  expect(result.x).toBeCloseTo(1 - (0.9 + 2.05) / Math.SQRT2 - 0.000001, 12);
  expect(result.speed).toBe(0);
  const away = { ...impact, speed: -2 };
  expect(resolveCarCollision(grid, away, away).speed).toBe(-2);
  const along = { ...pose, x: 0.3, speed: 2 };
  expect(resolveCarCollision(grid, along, along).speed).toBe(2);
});

test("detects circular trunks near corners of the box and ignores a nearby miss", () => {
  const missGrid = createCarCollisionGrid([], [{ x: 1.15, z: 2.3, radius: 0.3 }]);
  expect(resolveCarCollision(missGrid, pose, pose)).toBe(pose);
  const hitGrid = createCarCollisionGrid([], [{ x: 1.1, z: 2.25, radius: 0.3 }]);
  const result = resolveCarCollision(hitGrid, pose, pose);
  const shift = (0.3 - Math.hypot(0.2, 0.2) + 0.000001) / Math.SQRT2;
  expect(result.x).toBeCloseTo(-shift, 12);
  expect(result.z).toBeCloseTo(-shift, 12);
  const turned = { ...pose, heading: Math.PI / 2 };
  const rotated = resolveCarCollision(
    createCarCollisionGrid([], [{ x: 2.25, z: -1.1, radius: 0.3 }]),
    turned,
    turned,
  );
  expect(rotated.x).toBeCloseTo(-shift, 12);
  expect(rotated.z).toBeCloseTo(shift, 12);
});

test("a contained trunk exits through the closest side, including centred ties", () => {
  const centre = createCarCollisionGrid([], [{ x: 0, z: 0, radius: 0.2 }]);
  const sideways = resolveCarCollision(centre, pose, pose);
  expect(sideways.x).toBeCloseTo(-1.100001, 12);
  expect(sideways.z).toBe(0);
  const nose = createCarCollisionGrid([], [{ x: 0, z: -1.9, radius: 0.2 }]);
  expect(resolveCarCollision(nose, pose, pose).z).toBeCloseTo(0.350001, 12);
});

test("a car wider than the gap stops at its previous clear pose", () => {
  const grid = createCarCollisionGrid([rectangle(-3, 0, -0.8, 5), rectangle(0.8, 0, 3, 5)]);
  const previous = { ...pose, z: -2.05, speed: 6 };
  const impact = { ...previous, z: -1.82 };
  expect(resolveCarCollision(grid, previous, impact)).toEqual({ ...previous, speed: 0 });
});

test("a blocked step takes the turn rate and the steering away, so the tank can turn back", () => {
  // The hull fits between two walls only while it stands straight.
  const half = tank.width / 2 + 0.01;
  const grid = createCarCollisionGrid([rectangle(-9, -9, -half, 9), rectangle(half, -9, 9, 9)]);
  const turning = stepCar(
    { ...pose, steerAngle: 0.5, tyres: { ...STILL_TYRES, yawRate: 0.6 } },
    { throttle: 0, steer: 1, brake: false, handbrake: false },
    tank,
  );
  const { car, contact } = collideCar(grid, pose, turning, undefined, 0, tank);
  expect(contact?.kind).toBe("building");
  expect(car).toMatchObject({ x: 0, z: 0, speed: 0, steerAngle: 0 });
  expect(car.heading).toBeCloseTo(0, 2);
  expect(car.tyres).toBeUndefined();
});

test("uses ring order to keep courtyard holes with their own building", () => {
  const outer = rectangle(0, 0, 20, 20);
  const courtyard = [...rectangle(4, 4, 16, 16)].reverse();
  const overlapping = [
    [2, 2],
    [18, 2],
    [18, 18],
    [14, 18],
    [14, 6],
    [6, 6],
    [6, 18],
    [2, 18],
  ] as const;
  const grid = createCarCollisionGrid([outer, courtyard, overlapping]);
  const clear = { ...pose, x: 10, z: 10 };
  expect(resolveCarCollision(grid, clear, clear)).toBe(clear);
});

test("allows exact corner contact against a diagonal wall", () => {
  const grid = createCarCollisionGrid([
    [
      [-10, 12.95],
      [12.95, -10],
      [12.95, 12.95],
    ],
  ]);
  expect(resolveCarCollision(grid, pose, pose)).toBe(pose);
});

test("allows a car to move between two courtyard walls it only touches", () => {
  const grid = createCarCollisionGrid([
    rectangle(0, 0, 20, 20),
    [...rectangle(9.1, 4, 10.9, 16)].reverse(),
  ]);
  const previous = { ...pose, x: 10, z: 9.9, speed: 6 };
  const touching = { ...previous, z: 10 };
  expect(resolveCarCollision(grid, previous, touching)).toBe(touching);
});

const fullThrottle = { throttle: 1, steer: 0, brake: false, handbrake: false };

/** Drives at 200 km/h along +z from z = start until the first contact, at most 2 s. */
function crashAtTopSpeed(
  grid: ReturnType<typeof createCarCollisionGrid>,
  x: number,
  start: number,
) {
  let car: CarState = { ...pose, x, z: start, speed: redHatchback.maxSpeed };
  for (let tick = 0; tick < 120; tick++) {
    const tickStart = car.speed;
    const proposed = stepCar(car, fullThrottle);
    const { car: next, contact } = collideCar(grid, car, proposed);
    car = next;
    if (contact) return { car, contact, speed: proposed.speed, before: tickStart };
  }
  return { car, contact: undefined, speed: NaN, before: NaN };
}

test("a car at 200 km/h stops at a trunk it hits off-centre, whatever the tick phase", () => {
  // A trunk 0.6 m off the centre line: a deep overlap would exit sideways through the
  // nearer flank (0.55 m) instead of back (up to 0.93 m per tick at 200 km/h).
  const grid = createCarCollisionGrid([], [{ x: 0.6, z: 40, radius: 0.25 }]);
  for (let phase = 0; phase < 1; phase += 0.05) {
    const { car, contact, speed, before } = crashAtTopSpeed(grid, 0, phase);
    expect(contact?.kind).toBe("tree");
    // The speed at the contact, within the tick that hits: just under the limit, as the car
    // starts in first gear and drag slows it.
    expect(speed).toBeGreaterThan(54);
    expect(contact?.impactSpeed).toBeGreaterThanOrEqual(speed);
    expect(contact?.impactSpeed).toBeLessThanOrEqual(before);
    expect(contact?.normal[0]).toBeCloseTo(0, 9);
    expect(contact?.normal[1]).toBeCloseTo(-1, 9);
    expect(car.x).toBe(0);
    expect(car.z + 2.05).toBeCloseTo(40 - 0.25, 5);
    expect(car.speed).toBeCloseTo(-0.08 * (contact?.impactSpeed ?? NaN), 9);
  }
});

test("a car at 200 km/h stops at a small square pillar it hits off-centre", () => {
  const grid = createCarCollisionGrid([rectangle(0.5, 40, 1.5, 41)]);
  for (let phase = 0; phase < 1; phase += 0.05) {
    const { car, contact, speed, before } = crashAtTopSpeed(grid, 0, phase);
    expect(contact?.kind).toBe("building");
    expect(speed).toBeGreaterThan(54);
    expect(contact?.impactSpeed).toBeGreaterThanOrEqual(speed);
    expect(contact?.impactSpeed).toBeLessThanOrEqual(before);
    expect(car.x).toBe(0);
    expect(car.z + 2.05).toBeCloseTo(40, 5);
  }
});

test("a fast bumper corner hits the front of a trunk before passing its centre", () => {
  const speed = redHatchback.maxSpeed;
  const before = { ...pose, speed };
  const grid = createCarCollisionGrid([], [{ x: 1.13, z: 2.19, radius: 0.25 }]);
  const result = collideCar(grid, before, { ...before, z: speed / 60 });
  const normalZ = -Math.sqrt(0.25 ** 2 - 0.23 ** 2) / 0.25;
  expect(result.contact?.normal[1]).toBeCloseTo(normalZ, 3);
  expect(result.contact?.impactSpeed).toBeCloseTo(-speed * normalZ, 1);
  expect(result.car.speed).toBeCloseTo(-0.08 * speed, 9);
});

test("an off-centre building hit reports a point on the narrow wall it touched", () => {
  const grid = createCarCollisionGrid([rectangle(0.65, 5, 0.75, 5.2)]);
  const before = { ...pose, z: 2.93, speed: 5 };
  const { contact } = collideCar(grid, before, { ...before, z: 2.97 });
  expect(contact?.kind).toBe("building");
  expect(contact?.point).toEqual([0.65, 5]);
});

test("turning the front corner into a wall counts the corner's inward speed", () => {
  const grid = createCarCollisionGrid([rectangle(0.93, -5, 2, 5)]);
  const before = { ...pose, speed: 4.9 };
  // Prescribe the sweep so the test isolates contact speed from the steering model.
  const next = { ...before, x: 0.025, z: 0.083, heading: 0.019 };
  const { contact } = collideCar(grid, before, next);
  expect(contact?.normal).toEqual([-1, 0]);
  // The contact is a little before the end of the tick, so use the end pose only roughly.
  const cornerAhead = (contact?.point[1] ?? NaN) - next.z;
  expect(contact?.impactSpeed).toBeCloseTo(
    next.speed * Math.sin(next.heading) + 60 * next.heading * cornerAhead,
    2,
  );
  expect(contact?.impactSpeed).toBeGreaterThan(2);
});

test("reports no contact and keeps the proposed pose on a free move", () => {
  const grid = createCarCollisionGrid([rectangle(-10, 5, 10, 9)], [{ x: 0, z: -9, radius: 0.25 }]);
  const next = { ...pose, z: 0.5, speed: 30 };
  const result = collideCar(grid, pose, next);
  expect(result.car).toBe(next);
  expect(result.contact).toBeUndefined();
});

test("a head-on trunk contact names the kind, the trunk point, the normal and the speed", () => {
  const grid = createCarCollisionGrid([], [{ x: 0, z: 5, radius: 0.25 }]);
  const before = { ...pose, z: 5 - 0.25 - 2.05 - 0.02, speed: 5 };
  const { car, contact } = collideCar(grid, before, { ...before, z: before.z + 0.05 });
  expect(contact).toEqual({ kind: "tree", point: [0, 4.75], normal: [-0, -1], impactSpeed: 5 });
  // Below 3 m/s into the obstacle the car just stops; faster, it bounces back a little.
  expect(car.speed).toBe(-0.4);
});

test("a wall contact sits in the middle of the touching face or at the leading corner", () => {
  const grid = createCarCollisionGrid([rectangle(-10, 5, 10, 9)]);
  const before = { ...pose, z: 5 - 2.05 - 0.02, speed: 2.5 };
  const square = collideCar(grid, before, { ...before, z: before.z + 0.04 });
  expect(square.contact?.kind).toBe("building");
  expect(square.contact?.impactSpeed).toBeCloseTo(2.5, 12);
  expect(square.contact?.point[0]).toBeCloseTo(0, 9);
  expect(square.contact?.point[1]).toBeCloseTo(5, 5);
  expect(square.car.speed).toBe(0);

  // Turned by 0.3 rad towards +x, only the front corner on the car's right (local -x) touches.
  const heading = 0.3;
  const corner = -0.9 * Math.cos(heading) + 2.05 * Math.sin(heading);
  const reach = 0.9 * Math.sin(heading) + 2.05 * Math.cos(heading);
  const turned = { ...pose, heading, x: 0, z: 5 - reach - 0.01, speed: 10 };
  const step = {
    ...turned,
    x: turned.x + 0.02 * Math.sin(heading),
    z: turned.z + 0.02 * Math.cos(heading),
  };
  const oblique = collideCar(grid, turned, step);
  expect(oblique.contact?.impactSpeed).toBeCloseTo(10 * Math.cos(heading), 9);
  expect(oblique.contact?.normal).toEqual([0, -1]);
  expect(oblique.contact?.point[0]).toBeCloseTo(oblique.car.x + corner, 6);
  expect(oblique.contact?.point[1]).toBeCloseTo(5, 5);
});

const turningAtTopSpeed: CarState = { ...pose, speed: 200 / 3.6 };
// A grazing sweep shared by the tree and wedge fixtures.
const topSpeedSweep: CarState = {
  ...turningAtTopSpeed,
  x: 0.002577611073590077,
  z: 0.9259242065216633,
  heading: 0.001462090767374111,
};

test("a turning car at 200 km/h hits a trunk its corner touches only between two samples", () => {
  // The front corner enters the trunk at about 0.08 % of the tick and leaves it by 0.6 %.
  const tree = { x: -1.149570910586564, z: 2.0652726094051106, radius: 0.25 };
  const grid = createCarCollisionGrid([], [tree]);
  const next = topSpeedSweep;
  const { car, contact } = collideCar(grid, turningAtTopSpeed, next);
  expect(contact?.kind).toBe("tree");
  expect(contact?.impactSpeed).toBeGreaterThan(2.85);
  expect(contact?.impactSpeed).toBeLessThan(3.1);
  expect(Math.hypot(...(contact?.normal ?? [0, 0]))).toBeCloseTo(1, 12);
  expect(car).not.toBe(next);
  expect(collideCar(grid, car, car).contact).toBeUndefined();
});

test("a turning car at 200 km/h hits a building corner it clips only between two samples", () => {
  // A wedge whose tip reaches 0.1 mm into the path of the front corner, at about 1.5 % of the tick.
  const wedge = [
    [-0.8998172143776422, 2.0637689127658385],
    [-1.3980019696198174, 2.366773780126569],
    [-1.4016143351040162, 1.7667846545454395],
  ] as const;
  const grid = createCarCollisionGrid([wedge]);
  const next = topSpeedSweep;
  for (const amount of [0.25, 0.5, 0.75, 1]) {
    const sample = {
      ...next,
      x: next.x * amount,
      z: next.z * amount,
      heading: next.heading * amount,
    };
    expect(collideCar(grid, sample, sample).contact).toBeUndefined();
  }
  const { car, contact } = collideCar(grid, turningAtTopSpeed, next);
  expect(contact?.kind).toBe("building");
  expect(contact?.point[0]).toBeCloseTo(wedge[0][0], 3);
  expect(contact?.point[1]).toBeCloseTo(wedge[0][1], 3);
  expect(car.z).toBeLessThan(0.05 * next.z);
  expect(collideCar(grid, car, car).contact).toBeUndefined();
});

test("a shallow-angle wall hit reports the leading corner, not the middle of the bumper", () => {
  const grid = createCarCollisionGrid([rectangle(-10, 5, 10, 9)]);
  const heading = 0.02;
  // The leading corner is the car's front corner on local -x.
  const reach = 0.9 * Math.sin(heading) + 2.05 * Math.cos(heading);
  const before = { ...pose, heading, z: 5 - reach - 0.07, speed: 30 };
  const next = {
    ...before,
    x: 0.5 * Math.sin(heading),
    z: before.z + 0.5 * Math.cos(heading),
  };
  const { contact } = collideCar(grid, before, next);
  const entryX = 0.07 * Math.tan(heading);
  const cornerX = entryX - 0.9 * Math.cos(heading) + 2.05 * Math.sin(heading);
  expect(cornerX).toBeCloseTo(-0.857, 3);
  expect(contact?.point[0]).toBeCloseTo(cornerX, 6);
  expect(contact?.point[1]).toBeCloseTo(5, 6);
});

describe("the impact speed is the speed at the moment of contact", () => {
  const wall = (gap: number) => createCarCollisionGrid([rectangle(-10, 2.05 + gap, 10, 9)]);

  test("braking from just above 2 m/s into a wall 2 mm ahead still counts as a crash", () => {
    const before = { ...pose, speed: 2.05 };
    const next = stepCar(before, { ...fullThrottle, throttle: 0, brake: true });
    const slowed = redHatchback.brakeDecel / 60;
    expect(next.speed).toBeCloseTo(2.05 - slowed, 12);
    const { contact } = collideCar(wall(0.002), before, next);
    expect(contact?.impactSpeed).toBeGreaterThanOrEqual(MIN_IMPACT_SPEED);
    expect(contact?.impactSpeed).toBeCloseTo(2.05 - slowed * (0.002 / next.z), 6);
  });

  test("accelerating past 5 km/h only after the contact is a touch", () => {
    const before = { ...pose, speed: MIN_IMPACT_SPEED - 0.01 };
    const next = stepCar(before, fullThrottle);
    expect(next.speed).toBeGreaterThan(MIN_IMPACT_SPEED);
    const { contact } = collideCar(wall(0.002), before, next);
    expect(contact?.impactSpeed).toBeLessThan(MIN_IMPACT_SPEED);
    const fraction = 0.002 / next.z;
    expect(contact?.impactSpeed).toBeCloseTo(
      before.speed + (next.speed - before.speed) * fraction,
      6,
    );
  });
});

test("a turn that keeps the flank just clear of a trunk ends in fixed samples, without a contact", () => {
  // The flank stays within 20 µm of the trunk for the whole tick (just outside the resting
  // gap of 10 µm), so the clearance advances are all the shortest ones; after the last of
  // them fixed samples finish the tick.
  const grid = createCarCollisionGrid([], [{ x: 0.9 + 0.25 + 2e-5, z: 0, radius: 0.25 }]);
  const before = { ...pose, speed: redHatchback.maxSpeed };
  const next = { ...before, z: 0.5, heading: 0.01 };
  const result = collideCar(grid, before, next);
  expect(result.car).toBe(next);
  expect(result.contact).toBeUndefined();
});

test("a car held against a wall with the throttle stays exactly where it stopped", () => {
  // A wall square to the heading of 0.68 rad, as in the drive to the real wall in car.spec.ts.
  const heading = 0.68;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const corner = (along: number, across: number) =>
    [along * sin + across * cos, along * cos - across * sin] as const;
  const grid = createCarCollisionGrid([
    [corner(5, -20), corner(5, 20), corner(9, 20), corner(9, -20)],
  ]);
  let car: CarState = { ...pose, heading, speed: 3 };
  for (let tick = 0; tick < 120; tick++) {
    car = resolveCarCollision(grid, car, stepCar(car, fullThrottle));
  }
  expect(car.speed).toBe(0);
  expect(car.x * sin + car.z * cos + 2.05).toBeCloseTo(5, 5);
  const resting = car;
  for (let tick = 0; tick < 60; tick++) {
    car = resolveCarCollision(grid, car, stepCar(car, fullThrottle));
  }
  expect([car.x, car.z, car.heading]).toEqual([resting.x, resting.z, resting.heading]);
});

test("a trunk the car drives away from does not shorten the sweep past a later graze", () => {
  // The front corner grazes the trunk ahead between 36 % and 37 % of the tick; the trunk 3 mm
  // behind the rear bumper falls back all the time and must not use up the clearance advances.
  const ahead = { x: -1.119, z: 2.42, radius: 0.25 };
  const behind = { x: 0, z: -2.05 - 0.25 - 0.003, radius: 0.25 };
  const before = { ...pose, speed: 55 };
  const next = { ...before, z: 0.92, heading: 0.04 };
  for (const trunks of [[ahead], [ahead, behind]]) {
    const { contact } = collideCar(createCarCollisionGrid([], trunks), before, next);
    expect(contact?.kind).toBe("tree");
    // The point is on the trunk ahead, not on the one behind.
    expect(contact?.point[1]).toBeGreaterThan(2);
  }
});
