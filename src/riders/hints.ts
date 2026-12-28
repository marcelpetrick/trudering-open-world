// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the driver of the bus hears about the ride (REQ-090): stop completely, wait at the open doors,
 * how many ride along, and where the next stop is. Each hint comes once for its occasion. Pure.
 */
import { STEP } from "../game/walker";
import type { Pose } from "../npc/graph";
import { apart, type Spot } from "../police/footpath";
import { SERVICE, type ServiceEvent, type Stage } from "./service";
import { split } from "./stops";

/** Times in seconds, speeds in m/s, lengths in metres; first guesses for the owner to judge (A-90). */
export const HINT = {
  /** So long the bus rolls slower than `slow` beside people who want on or off. */
  rolls: 1.5,
  slow: 4,
  /** The way to the next stop is told in steps of this length. */
  round: 10,
  /** Without a next stop they look again after this time. */
  again: 0.5,
} as const;

/** Where something is, seen by the driver. */
export type Way = "ahead" | "left" | "right" | "behind";
export type Hint =
  | { readonly kind: "stop" | "doors" }
  | { readonly kind: "riders"; readonly riders: number }
  | { readonly kind: "next"; readonly metres: number; readonly way: Way };

/** The ride in one step. */
export interface HintView {
  readonly bus: (Pose & { readonly speed: number }) | undefined;
  readonly driven: boolean;
  readonly stage: Stage;
  /**
   * The stop beside the bus while it is slow, and whether somebody there wants on or off: before a
   * visit, and after one that was cut short.
   */
  readonly here: number | undefined;
  readonly wanted: boolean;
  readonly riders: number;
  readonly events: readonly ServiceEvent[];
  readonly next: (from: Spot) => Spot | undefined;
}

/** A quarter of all directions for each way. */
export function wayTo(bus: Pose, spot: Spot): Way {
  const { ahead, right } = split(spot.x - bus.x, spot.z - bus.z, bus.heading);
  if (Math.abs(ahead) >= Math.abs(right)) return ahead >= 0 ? "ahead" : "behind";
  return right > 0 ? "right" : "left";
}

export function createHints() {
  let wasDriven = false;
  let before: Stage = "driving";
  /** The driver has to hear of the next stop; they look for it again after `wait` seconds. */
  let asks = false;
  let wait = 0;
  /** So long the bus rolls beside this stop, and whether the driver has heard so. */
  let beside: number | undefined;
  let rolls = 0;
  let told = false;

  function rollsPast({ bus, here, wanted }: HintView): boolean {
    if (here !== beside) [beside, rolls, told] = [here, 0, false];
    const speed = Math.abs(bus?.speed ?? 0);
    const slow = wanted && speed >= SERVICE.stands && speed < HINT.slow;
    rolls = slow ? rolls + STEP : 0;
    if (told || rolls < HINT.rolls) return false;
    told = true;
    return true;
  }

  return {
    /** One step of 1/60 s, after that of the guests. */
    step(view: HintView): Hint | undefined {
      const { bus, driven, stage, riders, events, wanted } = view;
      const starts = driven && !wasDriven;
      const leaves = before === "served" && stage === "driving";
      const shuts = before === "closing" && stage === "served";
      wasDriven = driven;
      before = stage;
      if (!bus || !driven) {
        asks = false;
        rolls = 0;
        return undefined;
      }
      if (starts || leaves) [asks, wait] = [true, 0];
      if (events.some(({ type }) => type === "open")) return { kind: "doors" };
      // Some are not served yet: they hear of the full stop once more, now or after a moment.
      if (shuts && wanted) told = false;
      else if (shuts && riders > 0) return { kind: "riders", riders };
      if (rollsPast(view)) return { kind: "stop" };
      wait -= STEP;
      if (!asks || wait > 0 || stage !== "driving") return undefined;
      wait = HINT.again;
      const next = view.next(bus);
      if (!next) return undefined;
      asks = false;
      const metres = Math.round(apart(bus, next) / HINT.round) * HINT.round;
      return { kind: "next", metres, way: wayTo(bus, next) };
    },
  };
}
