// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: what an animal runs away from now: the player and everything that drives. Nothing of the
 * game asks yet; the animals of the forest will. A noise that is over at once (a crash, a horn, a
 * shot) is not in here.
 */
import type { Box } from "../cars/collision";
import type { Body } from "./bodies";
import type { PlayerPlace, PlayerState } from "./playerPlace";
import { RUN_SPEED, WALK_SPEED } from "./walker";

export interface Danger {
  readonly kind: "walker" | "runner" | "vehicle" | "noise";
  readonly x: number;
  readonly z: number;
  /** m/s */
  readonly vx: number;
  readonly vz: number;
  /** The outline of a vehicle. */
  readonly box?: Box;
}

/** Below this height (m) an animal hears the airplane and sees the parachute. */
export const LOW = 40;
/** From this speed (m/s) on somebody on foot runs. */
const RUNS = (WALK_SPEED + RUN_SPEED) / 2;

const onFeet = ({ speed }: PlayerPlace) => (speed < RUNS ? "walker" : "runner");
const inAir = ({ height }: PlayerPlace) => (height < LOW ? "noise" : undefined);
const KINDS: Record<PlayerState, (player: PlayerPlace) => Danger["kind"] | undefined> = {
  foot: onFeet,
  picnic: onFeet,
  pogo: () => "runner",
  plane: inAir,
  chute: inAir,
  inside: () => undefined,
  // The vehicle is one of the bodies.
  car: () => undefined,
};

/** `vehicles` are the bodies that drive or slide, that of the player among them. */
export function dangersOf(player: PlayerPlace, vehicles: readonly Body[]): Danger[] {
  const kind = KINDS[player.state](player);
  const way = ({ heading, speed }: Pick<Body, "heading" | "speed">) => ({
    vx: Math.sin(heading) * speed,
    vz: Math.cos(heading) * speed,
  });
  const { x, z } = player;
  return [
    ...(kind ? [{ kind, x, z, ...way(player) }] : []),
    ...vehicles.map((box): Danger => {
      const { vx, vz } = way(box);
      return { kind: "vehicle", x: box.x, z: box.z, vx: box.vx ?? vx, vz: box.vz ?? vz, box };
    }),
  ];
}
