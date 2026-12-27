// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: balloons in the air. They fall without drag in fixed steps of 1/60 s. Each step is
 * cut into moves that are shorter than the radius of the ball, so it passes through nothing, and the
 * first thing that it touches bursts it. Pure.
 * The game loads it with the balloons (REQ-096); until then only the tests use it.
 */
import type { Body } from "../game/bodies";
import { STEP } from "../game/walker";
import type { Plane } from "../plane/flight";
import { besideBox, fromUpright } from "./shapes";
import type { Surface, ThrowSolids } from "./solids";

export type Load = "water" | "paint";

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds in the air. */
  age: number;
  readonly load: Load;
  readonly colour: number;
}

export interface Burst {
  readonly load: Load;
  readonly colour: number;
  readonly on: Surface | "body" | "person";
  /** Where the ball touched it, and the unit vector out of the surface; up for a body or a person. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}

export interface ThrowWorld {
  readonly solids: ThrowSolids;
  /**
   * The cars, without the own vehicle, the people, the walker and the blanket of the picnic, which is
   * flat. Read once in each step with a ball, so it may give the same list for a whole picture.
   */
  readonly bodies: () => readonly Body[];
  readonly people: () => readonly { readonly x: number; readonly z: number }[];
}

/** So big that it is seen from 30 m away (m). */
export const BALL_RADIUS = 0.25;
const GRAVITY = 9.81;
/** Longest move between two tested places (m). */
const MOVE = 0.2;
/** A ball that hits nothing goes after this time (s). */
const LIFE = 10;

/** A person is a capsule: its radius and the height of its middle line (m). */
const PERSON = { radius: 0.3, low: 0.3, high: 1.45 };
/** A body whose height nobody knows (m). */
const BODY_HEIGHT = 1.6;

/** A balloon gets this much speed from the airplane, so that it bursts where the pilot looks (m/s). */
const DROP = { below: 0.6, ahead: 14, down: 3 };
/** A shot leaves the gun at 26 m/s, 12° above the horizon. */
const SHOT = { speed: 26, rise: (12 * Math.PI) / 180 };

export function dropFrom(
  plane: Pick<Plane, "x" | "y" | "z" | "heading" | "vx" | "vy" | "vz">,
  load: Load,
  colour: number,
): Ball {
  return {
    ...{ x: plane.x, y: plane.y - DROP.below, z: plane.z, age: 0, load, colour },
    vx: plane.vx + Math.sin(plane.heading) * DROP.ahead,
    vy: plane.vy - DROP.down,
    vz: plane.vz + Math.cos(plane.heading) * DROP.ahead,
  };
}

/** `vx` and `vz` are the speed of the tank (m/s). */
export function shotFrom(
  { x, y, z, heading }: Pick<Ball, "x" | "y" | "z"> & { readonly heading: number },
  vx: number,
  vz: number,
  colour: number,
): Ball {
  const level = SHOT.speed * Math.cos(SHOT.rise);
  return {
    ...{ x, y, z, age: 0, load: "paint", colour },
    vx: vx + Math.sin(heading) * level,
    vy: SHOT.speed * Math.sin(SHOT.rise),
    vz: vz + Math.cos(heading) * level,
  };
}

/** One step for all balls. A ball that bursts, or that hits nothing for too long, leaves the list. */
export function stepBalls(balls: Ball[], world: ThrowWorld, burst: (burst: Burst) => void): void {
  if (balls.length === 0) return;
  const { solids } = world;
  const bodies = world.bodies();
  const people = world.people();

  function onPerson({ x, y, z }: Ball): boolean {
    const reach = PERSON.radius + BALL_RADIUS;
    return people.some((person) => {
      const level = Math.hypot(x - person.x, z - person.z);
      if (level >= reach) return false;
      const up = y - solids.groundAt(person.x, person.z);
      const near = Math.max(PERSON.low, Math.min(PERSON.high, up));
      return Math.hypot(level, up - near) < reach;
    });
  }

  function onBody({ x, y, z }: Ball): boolean {
    return bodies.some((body) => {
      const { halfLength, halfWidth, heading, height = BODY_HEIGHT } = body;
      // Only a railing has no width; it is in the solids with its own height.
      if (halfWidth === 0) return false;
      const reach = halfLength + halfWidth + BALL_RADIUS;
      if (Math.abs(x - body.x) > reach || Math.abs(z - body.z) > reach) return false;
      const along = [Math.sin(heading), Math.cos(heading)] as const;
      const beside = besideBox({ x: body.x, z: body.z, along, halfLength, halfWidth }, x, z);
      const over = y - solids.groundAt(body.x, body.z) - height;
      return fromUpright(beside, over).away < BALL_RADIUS;
    });
  }

  function bursts(ball: Ball): boolean {
    const { x, y, z, load, colour } = ball;
    const on = onPerson(ball) ? "person" : onBody(ball) ? "body" : undefined;
    if (on) {
      burst({ load, colour, on, x, y, z, nx: 0, ny: 1, nz: 0 });
      return true;
    }
    const depth = solids.touch(x, y, z, BALL_RADIUS);
    if (depth === 0) return false;
    const { nx, ny, nz, on: surface } = solids.contact;
    const back = BALL_RADIUS - depth;
    const at = { x: x - nx * back, y: y - ny * back, z: z - nz * back };
    burst({ load, colour, on: surface, ...at, nx, ny, nz });
    return true;
  }

  /** One step; false when the ball is gone. */
  function fly(ball: Ball): boolean {
    solids.prepare(ball.x, ball.z);
    if (ball.age === 0 && bursts(ball)) return false;
    // The exact way of a fall: the numbers of the arc do not depend on the length of a step.
    const down = ball.vy * STEP - (GRAVITY / 2) * STEP * STEP;
    const [dx, dz] = [ball.vx * STEP, ball.vz * STEP];
    const moves = Math.ceil(Math.hypot(dx, down, dz) / MOVE);
    for (let move = 0; move < moves; move++) {
      ball.x += dx / moves;
      ball.y += down / moves;
      ball.z += dz / moves;
      if (bursts(ball)) return false;
    }
    ball.vy -= GRAVITY * STEP;
    ball.age += STEP;
    return ball.age < LIFE - STEP / 2;
  }

  const left = balls.filter(fly);
  balls.splice(0, balls.length, ...left);
}
