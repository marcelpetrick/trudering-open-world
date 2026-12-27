// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: a near miss is confirmed when the back of the player's vehicle has passed somebody who
// jumped aside. Each limit from both sides, with the vehicles of the game and the long bus.
import { describe, expect, it } from "vitest";
import { CAR_LENGTH, CAR_WIDTH } from "../../../../src/car/spec";
import { createNearMisses, type Miss, type Passer } from "../../../../src/npc/street/nearMiss";
import { FLEE_PATH, JUMP_SECONDS, PERSON_RADIUS, fleeRange } from "../../../../src/npc/pedestrians";

const DT = 1 / 60;
const RED = { halfLength: CAR_LENGTH / 2, halfWidth: CAR_WIDTH / 2 };
const TANK = { halfLength: 3.85, halfWidth: 1.85 };
const BUS = { halfLength: 5, halfWidth: 1.25 };
const BICYCLE = { halfLength: 0.7, halfWidth: 0.25 };

interface Ride {
  readonly kmh: number;
  readonly size?: typeof RED;
  /** Metres from the line of the vehicle to the person before the jump. */
  readonly aside?: number;
  /** The speed (km/h) after this many seconds. */
  readonly then?: (seconds: number) => number;
}

/** Drives along +z (in reverse for a negative speed) at somebody at z = 0, who jumps as in the game. */
function ride({ kmh, size = RED, aside = 1, then = () => kmh }: Ride) {
  const misses = createNearMisses();
  const found: (Miss & { readonly at: number })[] = [];
  let z = -fleeRange(kmh / 3.6, size.halfLength);
  const wider = Math.max(0, size.halfWidth - CAR_WIDTH / 2);
  const target = FLEE_PATH + wider + 0.6;
  const vehicle = (speed: number): Passer => ({
    ...{ ...size, x: 0, z, speed: speed / 3.6 },
    // A vehicle in reverse has its nose away from the person.
    heading: kmh < 0 ? Math.PI : 0,
  });
  misses.jumped(7, "player", vehicle(kmh), 0);
  for (let step = 1; step <= 600; step++) {
    const time = step * DT;
    z += (Math.sign(kmh) * then(time) * DT) / 3.6;
    const x = aside + (target - aside) * Math.min(1, time / JUMP_SECONDS);
    const place = { x, z: 0 };
    for (const miss of misses.step(time, vehicle(then(time)), () => place)) {
      found.push({ ...miss, at: time });
    }
  }
  return found;
}

describe("REQ-088 near miss: the speed", () => {
  it.each([
    [15, 1],
    [14.9, 0],
    [-15, 1],
    [-14.9, 0],
    [40, 1],
    [300, 1],
  ])("at %f km/h there are %i", (kmh, count) => {
    expect(ride({ kmh })).toHaveLength(count);
  });
});

describe("REQ-088 near miss: the vehicle", () => {
  it.each([
    ["red car", RED],
    ["tank", TANK],
    ["bus", BUS],
  ])("the %s leaves 1.4 m to the person after the jump", (_, size) => {
    const [miss] = ride({ kmh: 30, size });
    expect(miss?.person).toBe(7);
    expect(miss?.gap).toBeCloseTo(1.4, 5);
    expect([miss?.x, miss?.z]).toEqual([expect.closeTo(2.6 + size.halfWidth - 0.9, 5), 0]);
  });

  it("the narrow bicycle leaves more, and still counts", () => {
    expect(ride({ kmh: 20, size: BICYCLE })[0]?.gap).toBeCloseTo(2.05, 5);
  });

  it("the person mutters 2.2 s after the jump, or later when a long bus has passed", () => {
    const [car] = ride({ kmh: 40 });
    expect(car?.at).toBeLessThan(1.1);
    expect(car?.due).toBeCloseTo(2.2, 9);
    const [bus] = ride({ kmh: 15, size: BUS });
    expect(bus?.at).toBeGreaterThan(3.15);
    expect(bus?.at).toBeLessThan(3.25);
    expect(bus?.due).toBe(bus?.at);
  });
});

describe("REQ-088 near miss: a player who gives way", () => {
  it("stops before the person: no miss, also when they drive on later", () => {
    expect(ride({ kmh: 30, then: (t) => (t < 0.3 ? 30 : 0) })).toEqual([]);
    expect(ride({ kmh: 30, then: (t) => (t > 0.3 && t < 0.6 ? 0 : 30) })).toEqual([]);
  });

  it("slows down to walking pace, too, but not to a little more", () => {
    const slow = (kmh: number) => ride({ kmh: 30, then: (t) => (t > 0.3 && t < 0.4 ? kmh : 30) });
    expect(slow(3.6)).toEqual([]);
    expect(slow(3.7)).toHaveLength(1);
  });

  it("turns back in reverse: the person is not behind the vehicle by that", () => {
    expect(ride({ kmh: 30, then: (t) => (t < 0.3 ? 30 : -30) })).toEqual([]);
  });
});

/** One jump at 0 s before a car at (0, 0) that moves along +z, and one step with somebody there. */
function once(at: { x: number; z: number }, time = 1, vehicle: Partial<Passer> = {}) {
  const misses = createNearMisses();
  const car: Passer = { ...RED, x: 0, z: 0, heading: 0, speed: 10, ...vehicle };
  misses.jumped(1, "player", car, 0);
  return misses.step(time, car, () => at);
}
const BEHIND = -(RED.halfLength + PERSON_RADIUS);

describe("REQ-088 near miss: the limits", () => {
  it("counts from the moment the back has passed the body", () => {
    expect(once({ x: 1.5, z: BEHIND + 0.01 })).toEqual([]);
    expect(once({ x: 1.5, z: BEHIND - 0.01 })).toHaveLength(1);
  });

  it("counts up to a gap of 2.2 m", () => {
    const aside = (gap: number) => {
      const far = gap + PERSON_RADIUS;
      const x = RED.halfWidth + Math.sqrt(far * far - (BEHIND - 0.01 + RED.halfLength) ** 2);
      return once({ x, z: BEHIND - 0.01 });
    };
    expect(aside(2.199)[0]?.gap).toBeCloseTo(2.199, 9);
    expect(aside(2.201)).toEqual([]);
  });

  it("counts for 3.5 s after the jump", () => {
    expect(once({ x: 1.5, z: -3 }, 3.5)).toHaveLength(1);
    expect(once({ x: 1.5, z: -3 }, 3.51)).toEqual([]);
  });

  it("keeps the smallest gap of the whole pass, not the last one", () => {
    const misses = createNearMisses();
    const car = { ...RED, x: 0, z: 0, heading: 0, speed: 10 };
    misses.jumped(1, "player", car, 0);
    expect(misses.step(0.1, car, () => ({ x: 1.7, z: 0 }))).toEqual([]);
    expect(misses.step(0.2, car, () => ({ x: 9, z: -3 }))[0]?.gap).toBeCloseTo(0.5, 9);
  });

  it("goes by the way of a drifting car, not by its nose", () => {
    const drift = { heading: Math.PI / 2, tyres: { slipAngle: Math.PI / 2 } };
    expect(once({ x: 2.6, z: -3 }, 1, drift)).toHaveLength(1);
    expect(once({ x: 2.6, z: -3 }, 1, { heading: Math.PI / 2 })).toEqual([]);
  });
});

describe("REQ-088 near miss: who counts", () => {
  const car = { ...RED, x: 0, z: 0, heading: 0, speed: 10 };
  const behind = () => ({ x: 2, z: -3 });

  it("only a jump from the player's vehicle", () => {
    const misses = createNearMisses();
    misses.jumped(1, "other", car, 0);
    misses.jumped(2, undefined, car, 0);
    misses.jumped(3, "player", car, 0);
    expect(misses.step(1, car, behind).map(({ person }) => person)).toEqual([3]);
  });

  it("each jump once", () => {
    const misses = createNearMisses();
    misses.jumped(1, "player", car, 0);
    expect(misses.step(1, car, behind)).toHaveLength(1);
    expect(misses.step(1.1, car, behind)).toEqual([]);
  });

  it("nobody after the player has got out or somebody has gone", () => {
    const misses = createNearMisses();
    misses.jumped(1, "player", car, 0);
    expect(misses.step(1, undefined, behind)).toEqual([]);
    expect(misses.step(1.1, car, behind)).toEqual([]);
    misses.jumped(2, "player", car, 1.2);
    expect(misses.step(1.3, car, () => undefined)).toEqual([]);
    expect(misses.step(1.4, car, behind)).toEqual([]);
  });

  it("nobody when the vehicle is put somewhere else, as by a reset", () => {
    const person = () => ({ x: 1.6, z: 0 });
    const at = (z: number, speed: number) => ({ ...car, z, speed });
    /** The misses when the car comes to this place in one step after a close pass has begun. */
    const lands = (z: number, speed: number) => {
      const misses = createNearMisses();
      misses.jumped(1, "player", at(-1, 10), 0);
      expect(misses.step(0.1, at(-1, 10), person)).toEqual([]);
      return misses.step(0.2, at(z, speed), person).length;
    };
    expect(lands(400, 0)).toBe(0);
    // 10 m/s take it 1 m in this step, and a push out of a wall up to 1 m more.
    const passed = RED.halfLength + PERSON_RADIUS;
    const push = (way: number) => {
      const misses = createNearMisses();
      const start = passed - 1.5;
      misses.jumped(1, "player", at(start, 10), 0);
      misses.step(0.1, at(start, 10), person);
      return misses.step(0.2, at(start + way, 0), person).length;
    };
    expect(push(1.99)).toBe(1);
    expect(push(2.01)).toBe(0);
  });

  it("a second jump starts the time anew", () => {
    const misses = createNearMisses();
    misses.jumped(1, "player", car, 0);
    misses.jumped(1, "player", car, 3);
    expect(misses.step(4, car, behind)).toMatchObject([{ person: 1, due: 5.2 }]);
  });
});
