// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-105: what the garage does, in the fixed steps of the game: it is closed, its door opens, the
 * tank rolls out, and it is open with the tank outside. Whoever presses first starts it; nobody can
 * start it a second time. Pure: it knows no player, so it works the same for one and for two.
 */
import { STEP } from "../../game/walker";
import { TANK_IN, TANK_OUT } from "./site";

export type RolloutPhase = "shut" | "opening" | "rolling" | "out";

/** What the garage must know in each step. */
export interface RolloutNow {
  /** The tank is built and in the picture. */
  readonly ready: boolean;
  /** Somebody or something is in the way of a tank at this place. */
  readonly blocked: (along: number) => boolean;
}

/** So long the door needs (s). */
export const OPENING = 3;
/** The tank rolls slowly (m/s), and starts and stops softly (m/s²); it stops hard for somebody. */
const FASTEST = 1.6;
const SLOWEST = 0.05;
const STARTS = 0.8;
const STOPS = 0.6;
const BRAKES = 6;

export function createRollout(from: "shut" | "out" = "shut") {
  let phase: RolloutPhase = from;
  let steps = 0;
  let along = from === "out" ? TANK_OUT : TANK_IN;
  let speed = 0;
  let waits = false;
  const lift = () => (phase === "shut" ? 0 : Math.min(1, (steps * STEP) / OPENING));
  if (from === "out") steps = Math.ceil(OPENING / STEP);

  function roll(blocked: boolean) {
    const wanted = Math.max(SLOWEST, Math.min(FASTEST, Math.sqrt(2 * STOPS * (TANK_OUT - along))));
    speed = blocked ? Math.max(0, speed - BRAKES * STEP) : Math.min(wanted, speed + STARTS * STEP);
    along += speed * STEP;
    waits = blocked;
    if (along < TANK_OUT) return;
    along = TANK_OUT;
    speed = 0;
    waits = false;
    phase = "out";
  }

  return {
    get phase() {
      return phase;
    },
    /** How far the door is open, 0 to 1. */
    get lift() {
      return lift();
    },
    /** Where the middle of the tank is (site.ts). */
    get along() {
      return along;
    },
    /** How fast the tank rolls (m/s). */
    get speed() {
      return speed;
    },
    /** The tank stands because its way is not free. */
    get waits() {
      return waits;
    },
    /** True for the one press that opens the door. */
    press(): boolean {
      if (phase !== "shut") return false;
      phase = "opening";
      return true;
    },
    /** One fixed step. */
    step({ ready, blocked }: RolloutNow) {
      if (phase === "opening") {
        if (lift() < 1) steps++;
        else if (ready) phase = "rolling";
      }
      if (phase === "rolling") roll(blocked(along));
    },
  };
}
export type Rollout = ReturnType<typeof createRollout>;
