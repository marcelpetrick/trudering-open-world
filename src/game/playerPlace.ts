// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The one answer to where the player is, and whether they walk, drive or fly (REQ-057). In the
 * airplane the figure and the vehicle wait on the ground, and nobody is there. So the traffic, the
 * police, the sounds and the errands ask here, and not for the mode or the walker.
 */
import type { ModeState } from "./mode";

export type PlayerState = "foot" | "pogo" | "picnic" | "inside" | "car" | "plane" | "chute";

interface Body {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** In m/s, below 0 backwards. */
  readonly speed: number;
}

/** What leaves the ground: the pogo stick and the airplane. */
interface Flyer {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  readonly vx: number;
  readonly vz: number;
}

export interface PlayerPlace extends Body {
  readonly state: PlayerState;
  /** Metres above the ground: the airplane, the parachute, and a jump on the pogo stick. */
  readonly height: number;
}

export interface PlayerSources {
  readonly ground: ModeState["ground"];
  readonly walker: Body;
  readonly car: Body;
  /** While the player is on it. */
  readonly pogo: Flyer | undefined;
  /** The player sits at the picnic. */
  readonly seated: boolean;
  /** The player is in a house (REQ-065); the walker waits in front of its door. */
  readonly inside?: boolean;
  /** While it is in the air. The fly camera without an airplane leaves the player on the ground. */
  readonly plane: Flyer | undefined;
  /** While the figure hangs under the parachute (REQ-071). */
  readonly chute?: Pick<Flyer, "x" | "y" | "z" | "heading"> | undefined;
  readonly groundAt: (x: number, z: number) => number;
}

export function playerPlace(now: PlayerSources): PlayerPlace {
  const { plane, pogo, chute, groundAt } = now;
  const onGround = (state: PlayerState, { x, z, heading, speed }: Body): PlayerPlace => {
    return { state, x, z, heading, speed, height: 0 };
  };
  const above = (
    state: PlayerState,
    { x, y, z, heading }: Pick<Flyer, "x" | "y" | "z" | "heading">,
    speed: number,
  ): PlayerPlace => {
    return { state, x, z, heading, speed, height: y - groundAt(x, z) };
  };
  if (plane) {
    const { vx, vz, heading } = plane;
    // Along the nose and signed, as the speed of the car.
    return above("plane", plane, vx * Math.sin(heading) + vz * Math.cos(heading));
  }
  if (chute) return above("chute", chute, 0);
  if (now.ground === "car") return onGround("car", now.car);
  if (now.inside) return onGround("inside", { ...now.walker, speed: 0 });
  if (now.seated) return onGround("picnic", now.walker);
  if (pogo) return above("pogo", pogo, Math.hypot(pogo.vx, pogo.vz));
  return onGround("foot", now.walker);
}

/** True while the figure stands, bounces or sits in the street, where others meet it. */
export function onFoot({ state }: PlayerPlace): boolean {
  return state === "foot" || state === "pogo" || state === "picnic";
}

/** The walls of a house make the street as quiet as this height above it (m). */
const WALLS = 60;

/**
 * Where the player hears from: the height counts in the airplane and under the parachute, and as
 * walls in a house.
 */
export function playerEar({ state, x, z, height }: PlayerPlace) {
  if (state === "inside") return { x, z, height: WALLS };
  return { x, z, height: state === "plane" || state === "chute" ? height : 0 };
}

/** The same as a place in the world, for sounds that have a height of their own. */
export function earPoint(player: PlayerPlace, groundAt: PlayerSources["groundAt"]) {
  const { x, z, height } = playerEar(player);
  return { x, y: groundAt(x, z) + height, z };
}
