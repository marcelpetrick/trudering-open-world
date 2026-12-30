// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the vehicles of two players touch: both are moved, pushed and hurt at once, whoever comes
// first in the list.
import { describe, expect, it, vi } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import { createCarCollisionGrid } from "../../../src/car/collision";
import {
  createContacts,
  solveContact,
  type Meeting,
  type Touching,
} from "../../../src/car/contact";
import { FULL_HEALTH } from "../../../src/car/damage";
import type { CrashContact } from "../../../src/car/collision";
import { stepCar, type CarState } from "../../../src/car/physics";
import { newCarSession, reportCarCrash, type CarSession } from "../../../src/car/session";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { boxGap, wayOf } from "../../../src/cars/collision";
import { asVehicle, fakeVehicle } from "../game/flatGame";

const IDLE = { throttle: 0, steer: 0, brake: false, handbrake: false };
const { length, width } = redHatchback;
const STILL = {
  ...{ yawRate: 0, lateralAccel: 0, slipAngle: 0, frontSlip: 0, rearSlip: 0 },
  ...{ rearLocked: false, roadSteer: 0 },
};
const car = (more: Partial<CarState> = {}): CarState => ({
  ...{ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 },
  ...more,
});
const touching = (state: Partial<CarState>, spec = redHatchback, wreck = false): Touching => ({
  ...{ car: car(state), spec, wreck },
});
const solve = (a: Touching, b: Touching) => {
  const solved = solveContact(a, b);
  if (!solved) throw new Error("they do not touch");
  return solved;
};
/** The velocity [x, z] of a car. */
const velocity = (state: CarState) => wayOf(state).map((share) => share * state.speed);
const boxOf = (state: CarState, spec: VehicleSpec = redHatchback) => ({
  ...{ x: state.x, z: state.z, heading: state.heading },
  ...{ halfLength: spec.length / 2, halfWidth: spec.width / 2 },
});

describe("two vehicles that touch", () => {
  it("do nothing to each other while there is air between them", () => {
    expect(solveContact(touching({}), touching({ z: length + 0.01 }))).toBeUndefined();
  });

  it("share the way out by their masses, and end side by side", () => {
    const { moves } = solve(touching({}), touching({ z: length - 0.2 }));
    expect(moves[0].z).toBeCloseTo(-0.1, 5);
    expect(moves[1].z).toBeCloseTo(length - 0.1, 5);
    const heavy = solve(touching({}, tank), touching({ z: (tank.length + length) / 2 - 0.2 }));
    const share = redHatchback.mass / (redHatchback.mass + tank.mass);
    expect(heavy.moves[0].z).toBeCloseTo(-0.2 * share, 5);
  });

  it("meet head-on: equal cars at equal speed stop and part a little", () => {
    const [a, b] = [
      touching({ speed: 10 }),
      touching({ z: length - 0.1, heading: Math.PI, speed: 10 }),
    ];
    const { moves, closing, impacts } = solve(a, b);
    expect(closing).toBeCloseTo(20, 9);
    expect(impacts).toEqual([expect.closeTo(20, 9), expect.closeTo(20, 9)]);
    // Each turns back with 15 % of the speed that they had to each other, shared by two.
    expect(moves[0].speed).toBeCloseTo(-1.5, 9);
    expect(moves[1].speed).toBeCloseTo(-1.5, 9);
    expect(moves[0].tyres?.slipAngle).toBeCloseTo(0, 9);
  });

  it("push a standing rival forwards from behind, and the push keeps the momentum", () => {
    const { moves } = solve(touching({ speed: 20 }), touching({ z: length - 0.1 }));
    expect(moves[0].speed).toBeCloseTo(20 - 11.5, 9);
    expect(moves[1].speed).toBeCloseTo(11.5, 9);
  });

  it("throw a standing rival sideways, who slides and comes to rest", () => {
    const side = touching({ z: (length + width) / 2 - 0.1, heading: Math.PI / 2 });
    const { moves } = solve(touching({ speed: 15 }), side);
    const [vx, vz] = velocity(moves[1]) as [number, number];
    expect(vz).toBeCloseTo((1.15 * 15) / 2, 6);
    expect(vx).toBeCloseTo(0, 6);
    expect(moves[1].heading).toBe(Math.PI / 2);
    let sliding = moves[1];
    for (let step = 0; step < 240; step++) sliding = stepCar(sliding, IDLE, redHatchback);
    expect(sliding.z - moves[1].z).toBeGreaterThan(1.5);
    expect(sliding.z - moves[1].z).toBeLessThan(12);
    expect(Math.abs(velocity(sliding)[1] as number)).toBeLessThan(0.3);
  });

  it("turn a rival who is hit at the tail, but never so fast that they lose sight of the road", () => {
    const at = (speed: number) => {
      const tail = touching({ x: 1.6, z: (length + width) / 2 - 0.1, heading: Math.PI / 2 });
      return solve(touching({ x: 0, speed }), tail).moves[1].tyres?.yawRate ?? 0;
    };
    expect(at(2)).toBeGreaterThan(0.1);
    expect(at(50)).toBe(2.5);
  });

  it("rub along each other: the faster one pulls the slower one along", () => {
    const beside = touching({ x: width - 0.02, speed: 10 });
    const { moves } = solve(touching({ speed: 20, tyres: { ...STILL, slipAngle: -0.05 } }), beside);
    expect(moves[0].speed).toBeLessThan(20);
    expect(velocity(moves[1])[1] as number).toBeGreaterThan(10);
  });

  it("part without a push when they drive apart already", () => {
    const { moves, closing } = solve(
      touching({ speed: -3 }),
      touching({ z: length - 0.1, speed: 3 }),
    );
    expect(closing).toBe(0);
    expect(moves.map(({ speed }) => speed)).toEqual([-3, 3]);
  });

  it("stop together without a bounce when they only lean on each other", () => {
    const { moves } = solve(touching({ speed: 0.8 }), touching({ z: length - 0.01 }));
    expect(moves.map(({ speed }) => speed)).toEqual([
      expect.closeTo(0.4, 9),
      expect.closeTo(0.4, 9),
    ]);
  });

  it("drive backwards into somebody", () => {
    const { moves } = solve(touching({ speed: -4 }), touching({ z: -length + 0.1 }));
    expect(moves[0].speed).toBeCloseTo(-4 + 2.3, 9);
    expect(moves[1].speed).toBeCloseTo(-2.3, 9);
  });

  it("feel a tank by its weight: it goes on, and the car takes the harm", () => {
    const { moves, impacts } = solve(
      touching({ speed: 10 }, tank),
      touching({ z: (tank.length + length) / 2 - 0.1 }),
    );
    expect(moves[0].speed).toBeGreaterThan(9);
    // Its tracks do not slide.
    expect(moves[0].tyres?.slipAngle ?? 0).toBe(0);
    expect(impacts[0]).toBeLessThan(1);
    expect(impacts[1]).toBeGreaterThan(19);
    expect(moves[1].speed).toBeGreaterThan(10);
  });

  it("move a bicycle out of the way of a car, which does not feel it (REQ-093)", () => {
    const { moves, impacts } = solve(
      touching({ speed: 10 }),
      touching({ z: (length + bicycle.length) / 2 - 0.1 }, bicycle),
    );
    expect(moves[0]).toMatchObject({ z: 0, speed: 10 });
    expect(impacts[0]).toBe(0);
    expect(moves[1].speed).toBeCloseTo(11.5, 9);
    // Two riders are equals.
    const riders = solve(
      touching({ speed: 5 }, bicycle),
      touching({ z: bicycle.length - 0.1 }, bicycle),
    );
    expect(riders.moves[0].speed).toBeCloseTo(5 - 2.875, 9);
  });

  it("shove a wreck, which has no speed of its own", () => {
    const { moves } = solve(
      touching({ speed: 10 }),
      touching({ z: length - 0.2 }, redHatchback, true),
    );
    expect(moves[1]).toMatchObject({ speed: 0, z: expect.closeTo(length - 0.1, 5) as number });
    expect(moves[1].tyres).toBeUndefined();
    expect(moves[0].speed).toBeLessThan(5);
  });
});

/** A player's vehicle on the street; each crash is applied as the game does it. */
function meeting(id: number, state: Partial<CarState>, spec = redHatchback, session = {}) {
  const play: Meeting["play"] = {
    session: { ...newCarSession({ x: 0, z: 0, heading: 0 }), car: car(state), ...session },
    vehicle: asVehicle(fakeVehicle(spec)),
    toss: undefined,
  };
  const hitTraffic = vi.fn((crash: CrashContact) => {
    play.session = reportCarCrash(play.session, crash, true, spec).session;
  });
  return { id, play, events: { hitTraffic } };
}
type Met = ReturnType<typeof meeting>;
const stateOf = ({ play }: Met): CarSession => play.session;
/** A house over the whole width from z = `from` on. */
const house = (from: number) =>
  createCarCollisionGrid([
    [
      [-20, from],
      [20, from],
      [20, from + 10],
      [-20, from + 10],
    ] as never,
  ]);
const contacts = (grid = createCarCollisionGrid([]), contains = () => true) =>
  createContacts({ grid: () => grid, contains });

describe("the contacts of a step", () => {
  const scenes: Readonly<Record<string, () => [Met, Met]>> = {
    "head-on": () => [meeting(0, { speed: 18 }), meeting(1, { z: 4, heading: Math.PI, speed: 12 })],
    "from the side": () => [
      meeting(0, { speed: 14 }),
      meeting(1, { x: 0.7, z: 2.8, heading: Math.PI / 2, speed: 9 }),
    ],
    "a corner in a drift": () => [
      meeting(0, { heading: 0.4, speed: 16, tyres: { ...STILL, slipAngle: 0.3, yawRate: 0.5 } }),
      meeting(1, { x: 1.9, z: 2.9, heading: -2.2, speed: 11 }),
    ],
    "a standing rival": () => [meeting(0, { speed: 30 }), meeting(1, { z: 4 })],
    "a tank": () => [meeting(0, { speed: 9 }, tank), meeting(1, { z: 5.6, heading: 1 })],
    "at a house": () => [meeting(0, { speed: 9 }, tank), meeting(1, { z: 5.7 })],
  };
  it.each(Object.keys(scenes))("give the same when the list is turned round: %s", (name) => {
    const play = (turned: boolean) => {
      const both = (scenes[name] as () => [Met, Met])();
      const step = contacts(house(name === "at a house" ? 7.8 : 100));
      for (let i = 0; i < 5; i++) step(turned ? both.toReversed() : both);
      return both.map(stateOf);
    };
    const first = play(false);
    expect(play(true)).toEqual(first);
    expect(first[1]?.damage.health).toBeLessThan(100);
  });

  it("hurt both as a hit with another car does, once until they part", () => {
    const [a, b] = [meeting(0, { speed: 15 }), meeting(1, { z: length - 0.1 })];
    const step = contacts();
    step([a, b]);
    expect(a.events.hitTraffic).toHaveBeenCalledExactlyOnceWith({
      kind: "car",
      point: [expect.closeTo(0, 6), expect.closeTo(length / 2 - 0.1, 5)],
      normal: [expect.closeTo(0, 9), -1],
      impactSpeed: expect.closeTo(15, 9) as number,
    });
    expect(b.events.hitTraffic).toHaveBeenCalledExactlyOnceWith({
      kind: "car",
      point: [expect.closeTo(0, 6), expect.closeTo(length / 2, 5)],
      normal: [expect.closeTo(0, 9), 1],
      impactSpeed: expect.closeTo(15, 9) as number,
    });
    expect(stateOf(a).damage.health).toBe(stateOf(b).damage.health);
    expect(stateOf(a).damage.health).toBeLessThan(90);
    /** The first one drives into the other one again, who stands. */
    const again = () => {
      const { play } = a;
      const { z } = stateOf(b).car;
      b.play.session = { ...stateOf(b), car: car({ z }) };
      play.session = { ...play.session, car: car({ z: z - length + 0.1, speed: 15 }) };
      step([a, b]);
      return a.events.hitTraffic.mock.calls.length;
    };
    expect(again()).toBe(1);
    for (let i = 0; i < 58; i++) step([]);
    expect(again()).toBe(1);
    for (let i = 0; i < 60; i++) step([]);
    expect(again()).toBe(2);
  });

  it("are no crash below 5 km/h", () => {
    const [a, b] = [meeting(0, { speed: 1.3 }), meeting(1, { z: length - 0.01 })];
    contacts()([a, b]);
    expect(a.events.hitTraffic).not.toHaveBeenCalled();
    expect(stateOf(b).car.speed).toBeGreaterThan(0.5);
  });

  it("leave a wreck where the explosion of the hit put an end to its drive", () => {
    const damage = { ...FULL_HEALTH, health: 1 };
    const b = meeting(1, { z: length - 0.1, speed: 3 }, redHatchback, { damage });
    const wreck = meeting(2, { x: 50 }, redHatchback, { wreck: 4 });
    const rammer = meeting(3, { x: 50, z: -length + 0.1, speed: 20 });
    contacts()([meeting(0, { speed: 20 }), b, wreck, rammer]);
    expect(stateOf(b)).toMatchObject({ wreck: 0, car: { speed: 0 } });
    expect(stateOf(b).car.z).toBeCloseTo(length - 0.05, 5);
    // A wreck burns on and is not hurt again.
    expect(stateOf(wreck)).toMatchObject({ wreck: 4, car: { speed: 0 } });
    expect(wreck.events.hitTraffic).not.toHaveBeenCalled();
    expect(rammer.events.hitTraffic).toHaveBeenCalledOnce();
  });

  it("are none with a vehicle in the air over the other one, or thrown back from the edge", () => {
    const above = (metres: number) => ({
      ...{ y: metres, climb: 0, above: metres, top: metres, seconds: 1, length: 0 },
    });
    const meets = (more: Partial<CarState>, toss?: object) => {
      const [a, b] = [meeting(0, { speed: 9, ...more }), meeting(1, { z: 4 })];
      a.play.toss = toss as never;
      contacts()([a, b]);
      contacts()([b, a]);
      return a.events.hitTraffic.mock.calls.length > 0;
    };
    expect(meets({})).toBe(true);
    expect(meets({ flight: above(redHatchback.height + 0.01) })).toBe(false);
    expect(meets({ flight: above(redHatchback.height - 0.01) })).toBe(true);
    expect(meets({}, { vehicle: { height: 20 }, figure: undefined })).toBe(false);
    expect(meets({}, { vehicle: undefined, figure: {} })).toBe(true);
  });

  it("push nobody into a house: the tank stops at the car that has no room", () => {
    const [a, b] = [meeting(0, { speed: 9 }, tank), meeting(1, { z: 6 })];
    const step = contacts(house(6 + length / 2 + 0.05));
    a.play.session = { ...stateOf(a), car: car({ z: 0.2, speed: 9 }) };
    step([a, b]);
    expect(stateOf(b).car.z).toBeLessThan(6.06);
    expect(boxGap(boxOf(stateOf(a).car, tank), boxOf(stateOf(b).car))).toBeGreaterThan(-1e-4);
    expect(stateOf(a).car.speed).toBeCloseTo(0, 9);
  });

  it("push nobody out of the area of the game", () => {
    const [a, b] = [meeting(0, { speed: 9 }), meeting(1, { z: 4 })];
    createContacts({ grid: () => createCarCollisionGrid([]), contains: (_x, z) => z <= 4 })([a, b]);
    expect(stateOf(b).car).toMatchObject({ z: 4, speed: 0 });
    expect(boxGap(boxOf(stateOf(a).car), boxOf(stateOf(b).car))).toBeGreaterThan(-1e-4);
  });
});
