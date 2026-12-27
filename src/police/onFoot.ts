// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * One officer on foot outside the arrest scene (REQ-095): walks a way, steps aside when a vehicle
 * comes, and is never inside one. Who sends them, and where to, is up to grab.ts and later to the
 * speed checks (REQ-094). Pure. The game does not use this file yet: that comes when officers pull
 * the player out of a tank (REQ-095).
 */
import { circleExits, circleOutOfBox } from "../cars/collision";
import {
  blendWalker,
  RUN_SPEED,
  spawnWalker,
  STEP,
  stepWalker,
  type WalkerState,
  type WalkerWorld,
} from "../game/walker";
import { OFFICER_RADIUS, placeOn, type ArrestSetting } from "./arrest";
import { apart, lengthOf, lineIsOpen, type Spot } from "./footpath";
import { POLICE, steps } from "./rules";
import { swept, type Solid } from "./space";

/** Times in seconds, lengths in metres, speeds in m/s; first guesses for the owner to judge. */
export const ON_FOOT = {
  /** They step aside from what a vehicle covers in this time, with this much more room, this fast. */
  ahead: 1.2,
  room: 0.5,
  dodge: 5,
  /** They are at the end of their way when so little of it is left. */
  there: 0.15,
  /** Somebody stands in the way for this long: the way is given up. */
  patience: 0.5,
} as const;

/** They end up this much farther out (m) than they must, so that rounding does not matter. */
const SLACK = 0.01;
/** Out of one vehicle they may get into the next one: so often they are moved on. */
const TRIES = 3;

export interface OnFootWorld {
  /** True where an officer has room now, with `margin` metres more around them than they need. */
  readonly free: ArrestSetting["free"];
  readonly heightAt: (x: number, z: number) => number;
}

export interface OnFootView {
  /** How fast they go along their way (m/s). */
  readonly speed: number;
  /** Where they look while they stand. */
  readonly face: Spot;
  /** Every vehicle around, with the speed over the ground (m/s, signed). */
  readonly vehicles: readonly Solid[];
  /** On their way they do not get closer than `radius` to this place. */
  readonly keepOut?: (Spot & { readonly radius: number }) | undefined;
}

const headingTo = (from: Spot, to: Spot) => Math.atan2(to.x - from.x, to.z - from.z);

/** The first vehicle that soon comes to a place. One that stands is no danger. */
function dangerAt({ x, z }: Spot, vehicles: readonly Solid[]): Solid | undefined {
  const reach = OFFICER_RADIUS + ON_FOOT.room;
  return vehicles.find(
    (vehicle) =>
      Math.abs(vehicle.speed) >= POLICE.standing &&
      circleOutOfBox(x, z, reach, swept(vehicle, ON_FOOT.ahead)) !== undefined,
  );
}

export function createOnFoot(
  { free, heightAt }: OnFootWorld,
  start: Spot & { readonly heading: number },
) {
  let place: Spot = { x: start.x, z: start.z };
  // The walker's own step turns the body and sets the feet; `place` says where they are.
  const world: WalkerWorld = { resolve: () => place, heightAt };
  let walker: WalkerState = spawnWalker(start.x, start.z, start.heading, world);
  let before = walker;
  let way: readonly Spot[] | undefined;
  let along = 0;
  let length = 0;
  let blocked = 0;
  let frame: ReturnType<typeof blendWalker> | undefined;
  const hasRoom = (x: number, z: number) => free(x, z, 0);

  /** The place beside the way of a vehicle: on their own side of it, or else on the other one. */
  function aside({ x, z, heading, halfWidth }: Solid): Spot | undefined {
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const side = (place.x - x) * cos - (place.z - z) * sin;
    const own = side < 0 ? -1 : 1;
    const reach = halfWidth + OFFICER_RADIUS + ON_FOOT.room + SLACK;
    return [own, -own]
      .map((to) => to * reach - side)
      .map((by) => ({ x: place.x + by * cos, z: place.z - by * sin }))
      .find((spot) => lineIsOpen(place, spot, hasRoom));
  }

  /** One step to the side; without a free side they stay. */
  function dodge(danger: Solid): Spot {
    way = undefined;
    const goal = aside(danger);
    return goal
      ? placeOn([place, goal], Math.min(ON_FOOT.dodge * STEP, apart(place, goal)))
      : place;
  }

  /** One step along the way. They wait for a vehicle that passes, and give up a blocked way. */
  function follow(path: readonly Spot[], { speed, vehicles, keepOut }: OnFootView): Spot {
    const next = Math.min(length, along + speed * STEP);
    const spot = next > along ? placeOn(path, next) : place;
    if (!hasRoom(spot.x, spot.z)) {
      blocked += 1;
      if (blocked >= steps(ON_FOOT.patience)) way = undefined;
      return place;
    }
    blocked = 0;
    if (keepOut && apart(spot, keepOut) < keepOut.radius) return place;
    if (dangerAt(spot, vehicles)) return place;
    along = next;
    return spot;
  }

  /** The last guard: a place outside every vehicle, if they can have it outside the walls too. */
  function outOf(spot: Spot, vehicles: readonly Solid[]): Spot {
    let now = spot;
    for (let i = 0; i < TRIES; i++) {
      const { x, z } = now;
      const over = vehicles.find((box) => circleOutOfBox(x, z, OFFICER_RADIUS, box));
      if (!over) break;
      way = undefined;
      const exits = circleExits(x, z, OFFICER_RADIUS + SLACK, over);
      now = exits.find((exit) => hasRoom(exit.x, exit.z)) ?? (exits[0] as Spot);
    }
    return now;
  }

  return {
    get spot(): Spot {
      return place;
    },
    /** They have a way. They lose it when they step aside or when something blocks it. */
    get leads(): boolean {
      return way !== undefined;
    },
    /** They are at the end of their way. */
    get there(): boolean {
      return way !== undefined && length - along <= ON_FOOT.there;
    },
    /** Gives them a way from where they are; without one they stay. */
    lead(next: readonly Spot[] | undefined): void {
      way = next;
      along = 0;
      length = next ? lengthOf(next) : 0;
      blocked = 0;
    },
    /** One fixed step of 1/60 s. */
    step(view: OnFootView): void {
      const { face, vehicles } = view;
      const from = place;
      const danger = dangerAt(from, vehicles);
      let to = from;
      if (danger) to = dodge(danger);
      else if (way) to = follow(way, view);
      to = outOf(to, vehicles);
      const moved = apart(from, to);
      const yaw = moved > 0 ? headingTo(from, to) : headingTo(from, face);
      const forward = moved > 0 ? Math.min(1, moved / STEP / RUN_SPEED) : 0.01;
      before = walker;
      place = to;
      walker = stepWalker(walker, { forward, strafe: 0, run: true }, yaw, world);
    },
    /** Them as drawn, `t` of a step after the one before the last. */
    draw(t: number): ReturnType<typeof blendWalker> {
      frame = blendWalker(before, walker, t, frame);
      return frame;
    },
  };
}

export type OnFoot = ReturnType<typeof createOnFoot>;
