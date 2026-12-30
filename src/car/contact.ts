// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the vehicles of two players touch. The same boxes and the same harm count as with a car of
 * the traffic, but both are moved, pushed and hurt at once, from how they were before the contact. A
 * pair is always taken in the order of its numbers, so the order of the list changes nothing.
 *
 * It loads with the second player: `vehicles.meet(createContacts({ grid, contains }))` in
 * src/game/vehicles.ts asks for it in each step.
 */
import { boxContact, isOver, touchPoint, wayOf, type Contact } from "../cars/collision";
import { BODY_GRIP, BOUNCE, SOFT_HIT } from "../cars/impact";
import type { Play } from "../game/play";
import { STEP } from "../game/walker";
import type { ContainsPoint } from "../game/worldArea";
import { collideCar, type CarCollisionGrid, type CrashContact } from "./collision";
import { MIN_IMPACT_SPEED, REARM_SECONDS } from "./damage";
import type { CarEvents } from "./events";
import type { CarState, TyreState } from "./physics";
import { limitCar } from "./session";
import type { VehicleSpec } from "./spec";

type XZ = readonly [x: number, z: number];

/** A vehicle in the moment of the contact. */
export interface Touching {
  readonly car: CarState;
  readonly spec: VehicleSpec;
  /** Burnt out: it is shoved along, but it has no speed. */
  readonly wreck: boolean;
}

/** A hit turns nobody faster than this (rad/s): the player still sees where they are. */
const MOST_TURN = 2.5;
/** So many points (m) the two may still overlap by rounding. */
const SLOP = 1e-6;
const GRIPPING: TyreState = {
  ...{ yawRate: 0, lateralAccel: 0, slipAngle: 0, frontSlip: 0, rearSlip: 0 },
  ...{ rearLocked: false, roadSteer: 0 },
};

const dot = (a: XZ, b: XZ) => a[0] * b[0] + a[1] * b[1];
const clamp = (value: number, most: number) => Math.min(most, Math.max(-most, value));

const boxOf = ({ car, spec }: Touching) => ({
  ...{ x: car.x, z: car.z, heading: car.heading, height: spec.height },
  ...{ halfLength: spec.length / 2, halfWidth: spec.width / 2 },
});

/** How it moves, how light it is, and where the hit is seen from its middle. */
function bodyOf(one: Touching, other: Touching, point: XZ) {
  const { car, spec, wreck } = one;
  const way = wayOf(car);
  const speed = wreck ? 0 : car.speed;
  return {
    // REQ-093: a bicycle moves no car.
    yields: other.spec.soft && !spec.soft ? 0 : 1 / spec.mass,
    v: [speed * way[0], speed * way[1]] as XZ,
    turn: wreck ? 0 : (car.tyres?.yawRate ?? 0),
    arm: [point[0] - car.x, point[1] - car.z] as XZ,
    inertia: spec.yawRadius ** 2,
  };
}
type Body = ReturnType<typeof bodyOf>;

/** The turn that a push along `way` at the point gives, for each unit of mass. */
const lever = ({ arm }: Body, way: XZ) => arm[1] * way[0] - arm[0] * way[1];
const speedAtPoint = ({ v, turn, arm }: Body): XZ => [v[0] + turn * arm[1], v[1] - turn * arm[0]];
/** How much a push along `way` changes the speed of the body at the point. */
const give = (body: Body, way: XZ) => body.yields * (1 + lever(body, way) ** 2 / body.inertia);

/** The car after the push (kg m/s): tyres slide with it, tracks and bicycles only roll. */
function pushed({ car, spec, wreck }: Touching, body: Body, push: XZ): CarState {
  if (wreck || body.yields === 0) return car;
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  const v: XZ = [body.v[0] + push[0] * body.yields, body.v[1] + push[1] * body.yields];
  const ahead = dot(v, [sin, cos]);
  if (spec.tracks || spec.soft) return { ...car, speed: ahead };
  const aside = dot(v, [cos, 0 - sin]);
  const direction = ahead < 0 ? -1 : 1;
  const turn = body.turn + (lever(body, push) * body.yields) / body.inertia;
  return {
    ...car,
    speed: direction * Math.hypot(ahead, aside),
    tyres: {
      ...(car.tyres ?? GRIPPING),
      yawRate: clamp(turn, MOST_TURN),
      slipAngle: Math.atan2(0 - aside * direction, Math.abs(ahead)),
    },
  };
}

const movedBy = (car: CarState, { nx, nz }: Contact, way: number): CarState => ({
  ...car,
  x: car.x + nx * way,
  z: car.z + nz * way,
});
const turnedRound = ({ nx, nz, depth }: Contact): Contact => ({ nx: 0 - nx, nz: 0 - nz, depth });

/**
 * One contact, solved for both: where and how each goes on, how fast they came together (m/s) and how
 * hard each is hit (m/s; for two equal cars it is that speed). Undefined when they do not touch.
 */
export function solveContact(a: Touching, b: Touching) {
  const [boxA, boxB] = [boxOf(a), boxOf(b)];
  if (isOver(a.car, boxB) || isOver(b.car, boxA)) return undefined;
  // Its normal goes from b to a.
  const contact = boxContact(boxA, boxB);
  if (!contact) return undefined;
  const points = [
    touchPoint(boxA, boxB, contact),
    touchPoint(boxB, boxA, turnedRound(contact)),
  ] as const;
  const middle: XZ = [(points[0][0] + points[1][0]) / 2, (points[0][1] + points[1][1]) / 2];
  const [bodyA, bodyB] = [bodyOf(a, b, middle), bodyOf(b, a, middle)];
  const normal: XZ = [contact.nx, contact.nz];
  const along: XZ = [normal[1], 0 - normal[0]];
  const [vA, vB] = [speedAtPoint(bodyA), speedAtPoint(bodyB)];
  const slide: XZ = [vA[0] - vB[0], vA[1] - vB[1]];
  const closing = Math.max(0, 0 - dot(slide, normal));
  const bounce = closing > SOFT_HIT ? BOUNCE : 0;
  const hard = ((1 + bounce) * closing) / (give(bodyA, normal) + give(bodyB, normal));
  const drag = clamp(
    (0 - dot(slide, along)) / (give(bodyA, along) + give(bodyB, along)),
    BODY_GRIP * hard,
  );
  const push: XZ = [hard * normal[0] + drag * along[0], hard * normal[1] + drag * along[1]];
  const share = bodyA.yields / (bodyA.yields + bodyB.yields);
  const way = contact.depth + SLOP;
  const goesOn = closing > 0;
  const [nextA, nextB] = goesOn
    ? [pushed(a, bodyA, push), pushed(b, bodyB, [0 - push[0], 0 - push[1]])]
    : [a.car, b.car];
  return {
    contact,
    points,
    closing,
    /** The heavier one feels less of it: two cars of one weight get the speed of the hit each. */
    impacts: [2 * share * closing, 2 * (1 - share) * closing] as const,
    moves: [
      movedBy(nextA, contact, way * share),
      movedBy(nextB, contact, way * (share - 1)),
    ] as const,
  };
}

/** A player's vehicle as the step of the city has it (src/game/vehicles.ts). */
export interface Meeting {
  readonly id: number;
  readonly play: Pick<Play, "session" | "vehicle" | "toss">;
  readonly events: Pick<CarEvents, "hitTraffic">;
}

const touchingOf = ({ play }: Meeting): Touching => ({
  ...{ car: play.session.car, spec: play.vehicle.spec, wreck: play.session.wreck !== undefined },
});

export interface ContactOptions {
  readonly grid: () => CarCollisionGrid;
  readonly contains: ContainsPoint;
}

export function createContacts({ grid, contains }: ContactOptions) {
  /** When each pair has touched last (s). */
  const touched = new Map<string, number>();
  let time = 0;

  /** The vehicle goes there, as far as the walls and the area of the game let it. */
  function put({ play }: Meeting, to: CarState) {
    const { session, vehicle } = play;
    const { car } = collideCar(grid(), session.car, to, undefined, 0, vehicle.spec);
    play.session = { ...session, car: limitCar(session.car, car, contains) };
  }

  /** A house has held one of them: the other one stops there and gets out of it alone. */
  function makeRoom(a: Meeting, b: Meeting) {
    const [first, second] = [touchingOf(a), touchingOf(b)];
    const left = boxContact(boxOf(first), boxOf(second));
    if (!left) return;
    const way = left.depth + SLOP;
    put(a, { ...movedBy(first.car, left, way), speed: 0 });
    put(b, { ...movedBy(second.car, left, 0 - way), speed: 0 });
  }

  function hurt({ play, events }: Meeting, point: XZ, normal: XZ, impactSpeed: number) {
    if (play.session.wreck !== undefined) return;
    events.hitTraffic({ kind: "car", point, normal, impactSpeed } satisfies CrashContact);
  }

  function meet(a: Meeting, b: Meeting) {
    if (a.play.toss?.vehicle || b.play.toss?.vehicle) return;
    const solved = solveContact(touchingOf(a), touchingOf(b));
    if (!solved) return;
    const { contact, points, closing, impacts, moves } = solved;
    const pair = `${a.id} ${b.id}`;
    const fresh = time - (touched.get(pair) ?? -Infinity) >= REARM_SECONDS - 1e-9;
    touched.set(pair, time);
    if (fresh && closing >= MIN_IMPACT_SPEED) {
      hurt(a, points[0], [contact.nx, contact.nz], impacts[0]);
      hurt(b, points[1], [0 - contact.nx, 0 - contact.nz], impacts[1]);
    }
    [a, b].forEach((one, i) => {
      const next = moves[i] as CarState;
      const { wreck, car } = one.play.session;
      // The explosion of this hit has ended its drive.
      put(one, wreck === undefined ? next : { ...car, x: next.x, z: next.z });
    });
    makeRoom(a, b);
  }

  /** One fixed step, after each vehicle has moved. */
  return (vehicles: readonly Meeting[]): void => {
    time += STEP;
    const inOrder = vehicles.toSorted((a, b) => a.id - b.id);
    inOrder.forEach((a, i) => {
      for (const b of inOrder.slice(i + 1)) meet(a, b);
    });
  };
}
export type Contacts = ReturnType<typeof createContacts>;
