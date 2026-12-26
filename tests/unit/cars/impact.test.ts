// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: the push of a hit follows from the masses, the speeds and the place of the contact.
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { MAX_THROW, createBody, pointSpeed, type Body } from "../../../src/cars/flight";
import { BODY_GRIP, BOUNCE, NUDGE, SOFT_HIT, strikeBody, type Hit } from "../../../src/cars/impact";

const saloon = CAR_SHAPES[1] as (typeof CAR_SHAPES)[number];
const TANK = 60_000;

function standing(speed = 0): Body {
  return createBody({ x: 0, z: 0, heading: 0, speed }, saloon, 0);
}

/** A hitter that drives at the left side (from -x), `along` m ahead of the middle. */
function side(speed: number, along = 0, mass = saloon.mass, vz = 0): Hit {
  return { point: [-saloon.width / 2, along], normal: [-1, 0], mass, vx: speed, vz };
}

const momentum = (body: Body, hit: Hit, kick: readonly [number, number]) => [
  body.mass * body.vx + hit.mass * (hit.vx + kick[0]),
  body.mass * body.vz + hit.mass * (hit.vz + kick[1]),
];

describe("the push of a hit (REQ-068)", () => {
  it("bounces back by 0.15 of the closing speed and keeps the momentum", () => {
    expect(BOUNCE).toBe(0.15);
    for (const mass of [760, 1250, saloon.mass, TANK]) {
      const body = standing();
      const hit = side(12, 0, mass);
      const { closing, kick } = strikeBody(body, hit);
      expect(closing).toBe(12);
      expect(body.vx - (12 + kick[0])).toBeCloseTo(0.15 * 12, 9);
      const [x = 0, z = 0] = momentum(body, hit, kick);
      expect(x).toBeCloseTo(mass * 12, 6);
      expect(z).toBeCloseTo(0, 9);
    }
  });

  it("does not bounce at a touch of up to 1 m/s", () => {
    const [soft, hard] = [standing(), standing()];
    const slow = strikeBody(soft, side(SOFT_HIT));
    expect(soft.vx).toBeCloseTo(SOFT_HIT + slow.kick[0], 12);
    const fast = strikeBody(hard, side(SOFT_HIT + 0.01));
    expect(hard.vx - (SOFT_HIT + 0.01 + fast.kick[0])).toBeCloseTo(0.15 * 1.01, 9);
  });

  it("a vehicle that only leans on a car lets it rest, and a car at rest holds it", () => {
    const rests = { ...standing(), resting: true, still: 0.4, time: 3 };
    const leans = strikeBody(rests, side(NUDGE - 0.001));
    expect(leans.closing).toBeCloseTo(NUDGE - 0.001, 12);
    // The vehicle stops there.
    expect(leans.kick[0]).toBeCloseTo(0.001 - NUDGE, 12);
    expect(leans.kick[1]).toBeCloseTo(0, 12);
    expect(rests).toMatchObject({ resting: true, still: 0.4, time: 3, vx: 0, vz: 0, wy: 0 });
    // One that creeps still comes to rest: the touch slows it like any other, and the time runs on.
    const creeps = { ...standing(), still: 0.3, time: 3 };
    strikeBody(creeps, side(NUDGE - 0.001));
    expect(creeps).toMatchObject({ resting: false, still: 0.3, time: 3 });
    expect(creeps.vx).toBeGreaterThan(0);
    strikeBody(rests, side(NUDGE));
    expect(rests).toMatchObject({ resting: false, still: 0, time: 0 });
    // Another car that slides very slowly against it stops too.
    const [other, still] = [standing(), { ...standing(), resting: true }];
    other.vx = 0.01;
    strikeBody(still, { ...side(0.01), body: other });
    expect(other.vx).toBeCloseTo(0, 12);
    expect(still.resting).toBe(true);
  });

  it("moves a car less when the hitter is light, and a tank pushes it at full speed", () => {
    const speed = (mass: number) => {
      const body = standing();
      strikeBody(body, side(8, 0, mass));
      return body.vx;
    };
    expect(speed(760)).toBeCloseTo((1.15 * 8 * 760) / (760 + saloon.mass), 9);
    expect(speed(760)).toBeLessThan(speed(1250));
    expect(speed(TANK)).toBeGreaterThan(1.1 * 8);
  });

  it("spins a car that is hit at the rear and does not spin one hit in the middle", () => {
    const [middle, rear, front] = [standing(), standing(), standing()];
    strikeBody(middle, side(8));
    strikeBody(rear, side(8, -1.8));
    strikeBody(front, side(8, 1.8));
    expect(middle.wy).toBe(0);
    expect(rear.wy).toBeLessThan(-1.5);
    expect(front.wy).toBeCloseTo(-rear.wy, 12);
    // What turns the car does not push it along.
    expect(rear.vx).toBeLessThan(0.7 * middle.vx);
    // The contact points part with the bounce, turn included.
    const { kick } = strikeBody(standing(), side(8, -1.8));
    expect(pointSpeed(rear, -saloon.width / 2, -1.8)[0] - (8 + kick[0])).toBeCloseTo(1.2, 9);
  });

  it("drags the car along by friction, at most BODY_GRIP of the push", () => {
    const [grazed, held] = [standing(), standing()];
    const fast = strikeBody(grazed, side(4, 0, saloon.mass, 20));
    expect(grazed.vz).toBeCloseTo(BODY_GRIP * grazed.vx, 9);
    expect(fast.kick[1]).toBeCloseTo(-grazed.vz, 9);
    // A slow slide stops: both sides of the contact have one speed along it.
    const slow = side(4, 0, saloon.mass, 0.2);
    const { kick } = strikeBody(held, slow);
    expect(pointSpeed(held, ...slow.point)[1]).toBeCloseTo(0.2 + kick[1], 9);
  });

  it("stops both cars in a frontal hit of equal speeds", () => {
    const body = standing(-10);
    const hit = { point: [0, -2.25], normal: [0, -1], mass: saloon.mass, vx: 0, vz: 10 } as const;
    const { closing, kick } = strikeBody(body, hit);
    expect(closing).toBe(20);
    expect(body.vz).toBeCloseTo(1.5, 9);
    expect(10 + kick[1]).toBeCloseTo(-1.5, 9);
  });

  it("does nothing when the two part", () => {
    const body = standing();
    body.resting = true;
    expect(strikeBody(body, side(-1))).toEqual({ closing: 0, kick: [0, 0] });
    expect([body.vx, body.vz, body.wy, body.resting]).toEqual([0, 0, 0, true]);
  });

  it("wakes a body that rests and starts its time again, so that it can slide on", () => {
    const body = standing();
    Object.assign(body, { resting: true, still: 0.4, time: 11.9 });
    strikeBody(body, side(2));
    expect([body.resting, body.still, body.time]).toEqual([false, 0, 0]);
  });

  it("turns and slows a sliding body that hits another one", () => {
    const [target, slider] = [standing(), standing()];
    Object.assign(slider, { x: -1.78, z: 1.5, vx: 8 });
    const at = [-saloon.width / 2, 0.8] as const;
    const [vx, vz] = pointSpeed(slider, ...at);
    const before = saloon.mass * slider.vx;
    strikeBody(target, { point: at, normal: [-1, 0], mass: slider.mass, vx, vz, body: slider });
    expect(saloon.mass * (slider.vx + target.vx)).toBeCloseTo(before, 6);
    expect(slider.vx).toBeLessThan(8);
    // The push back at its rear half turns its tail back.
    expect(slider.wy).toBeGreaterThan(0.3);
    expect(target.wy).toBeGreaterThan(0.3);
    const parting = pointSpeed(target, ...at)[0] - pointSpeed(slider, ...at)[0];
    expect(parting).toBeCloseTo(0.15 * 8, 9);
  });

  it("still lifts a car in a side hit from 60 km/h, and never throws it too far (REQ-039)", () => {
    const [low, high, wild] = [standing(), standing(), standing()];
    strikeBody(low, side(59.9 / 3.6));
    strikeBody(high, side(60 / 3.6));
    strikeBody(wild, side(300 / 3.6));
    expect(low.vy).toBe(0);
    expect(high.vy).toBeGreaterThan(1);
    expect((Math.hypot(wild.vx, wild.vz) * 2 * wild.vy) / 9.81).toBeLessThan(MAX_THROW);
  });
});
