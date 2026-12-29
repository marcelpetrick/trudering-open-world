// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-099: a careful driver for the tracks on the shipped map. It follows a line with one point each
 * metre, slows down before a bend and never uses the boost, so the times are those of a player who
 * drives well but not perfectly.
 */
import type { CarCollisionGrid } from "../../../src/car/collision";
import { newCarSession, stepCarSession, type CarPose } from "../../../src/car/session";
import type { VehicleSpec } from "../../../src/car/spec";
import { STEP } from "../../../src/game/walker";
import type { RoadSurface } from "../../../src/roads/height";

export interface Spot {
  readonly x: number;
  readonly z: number;
}

/** One point each metre on a closed line of corners, with the corners rounded off. */
export function closedLine(corners: readonly Spot[], rounds: number): Spot[] {
  const points: Spot[] = [];
  let left = 0;
  corners.forEach((from, index) => {
    const to = corners[(index + 1) % corners.length] as Spot;
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    for (; left < length; left += 1) {
      const share = left / length;
      points.push({ x: from.x + share * (to.x - from.x), z: from.z + share * (to.z - from.z) });
    }
    left -= length;
  });
  let line = points;
  for (let round = 0; round < rounds; round++) {
    const { length } = line;
    const at = (index: number) => line[(index + length) % length] as Spot;
    line = line.map(({ x, z }, index) => {
      const [a, b] = [at(index - 2), at(index + 2)];
      return { x: (2 * x + a.x + b.x) / 4, z: (2 * z + a.z + b.z) / 4 };
    });
  }
  return line;
}

export interface DriveWorld {
  readonly grid: CarCollisionGrid;
  readonly groundAt: (x: number, z: number) => number;
  readonly surfaceAt: (x: number, z: number) => RoadSurface;
  readonly contains: (x: number, z: number) => boolean;
}

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Drives once round a closed line from rest. `passed` gets the place before and after each step and
 * says when the drive is over; the result is its time (s), the health at the end and the hits.
 */
export function driveRound(
  world: DriveWorld,
  line: readonly Spot[],
  start: CarPose,
  spec: VehicleSpec,
  passed: (from: Spot, to: Spot) => boolean,
) {
  const { length } = line;
  const at = (index: number) => line[index % length] as Spot;
  const bend = line.map((_, index) => {
    const [a, b, c] = [at(index + length - 5), at(index), at(index + 5)];
    const turn = wrap(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z));
    return Math.abs(turn) / 5;
  });
  let session = newCarSession(start);
  let index = line.reduce(
    (best, point, k) =>
      Math.hypot(point.x - start.x, point.z - start.z) <
      Math.hypot(at(best).x - start.x, at(best).z - start.z)
        ? k
        : best,
    0,
  );
  const hits: string[] = [];
  for (let step = 1; step < 60 * 900; step++) {
    const { car } = session;
    const off = (k: number) => Math.hypot(at(k).x - car.x, at(k).z - car.z);
    while (off(index + 1) <= off(index)) index += 1;
    const ahead = Math.max(0.9 * spec.wheelBase + 2, car.speed * 0.5);
    const goal = at(index + Math.round(ahead));
    const angle = wrap(Math.atan2(goal.x - car.x, goal.z - car.z) - car.heading);
    const grip = spec.gripLimit * spec.ground[world.surfaceAt(car.x, car.z)].grip;
    // As fast as each bend before it allows, with the way to brake.
    let most: number = spec.maxSpeed;
    for (let k = 0; k < 120; k++) {
      const side = Math.sqrt((0.6 * grip) / Math.max(1e-4, bend[(index + k) % length] as number));
      most = Math.min(most, Math.sqrt(side ** 2 + 2 * 4 * k));
    }
    const curve = (2 * Math.sin(angle)) / ahead;
    const lock = Math.min(
      spec.maxSteerAngle,
      (spec.wheelBase * spec.steerAccel) / Math.max(1, car.speed) ** 2 + spec.steerSlip,
    );
    const wanted = spec.tracks ? 2.5 * angle : (spec.wheelBase * 1.4 * curve) / lock;
    const input = {
      throttle: car.speed < most - 0.5 ? 1 : 0,
      brake: car.speed > most + 0.7,
      steer: Math.max(-1, Math.min(1, wanted)),
      handbrake: false,
    };
    const next = stepCarSession(session, input, world.grid, {
      spawn: start,
      surfaceAt: world.surfaceAt,
      road: { groundAt: world.groundAt, surfaceAt: world.surfaceAt },
      contains: world.contains,
      spec,
    });
    session = next.session;
    for (const event of next.events)
      if (event.type === "crash")
        hits.push(`${event.crash.kind} ${Math.round(session.car.x)}, ${Math.round(session.car.z)}`);
    if (passed(car, session.car))
      return { seconds: step * STEP, health: session.damage.health, hits };
  }
  return { seconds: Infinity, health: session.damage.health, hits, car: session.car };
}
