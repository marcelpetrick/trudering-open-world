// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-099: the course of one race, without a picture: the countdown, the gates in their order and
 * from the right side, the gates that the player missed, and the clock in fixed steps.
 */
import { STEP } from "../game/walker";
import type { Gate, Track } from "./tracks";

/** The countdown says 3, 2, 1 and go, one second each. */
const SECONDS_BEFORE = 3;
const STEPS_PER_SECOND = Math.round(1 / STEP);
/** Its length in fixed steps. */
export const COUNTDOWN = SECONDS_BEFORE * STEPS_PER_SECOND;

/** So far beside a post, a drive over the line of a gate still means this gate (m). */
const BESIDE = 25;
/** Faster than any vehicle (m/s): such a way is a jump to another place and crosses no gate. */
const FASTEST = 80;
/** Through one of so many later gates, the player has left out the next one. */
const LATER = 2;

export interface Place {
  readonly x: number;
  readonly z: number;
}

/** `gate` counts from 1; the last one is the start line. `left` is the number that the player reads. */
export type RaceEvent =
  | { readonly kind: "count"; readonly left: number }
  | { readonly kind: "go" }
  | { readonly kind: "gate" | "missed" | "back"; readonly gate: number }
  | { readonly kind: "finish"; readonly seconds: number };

export interface Passing {
  readonly how: "through" | "beside" | "back";
  /** The share of the way before the line of the gate (0 to 1). */
  readonly share: number;
}

/** How the way from one place to another crosses the line through the posts of a gate, if it does. */
export function passing(gate: Gate, width: number, from: Place, to: Place): Passing | undefined {
  const [sin, cos] = [Math.sin(gate.heading), Math.cos(gate.heading)];
  const along = ({ x, z }: Place) => (x - gate.x) * sin + (z - gate.z) * cos;
  const across = ({ x, z }: Place) => (x - gate.x) * cos - (z - gate.z) * sin;
  const [before, behind] = [along(from), along(to)];
  // The line itself belongs to the ground behind the gate.
  if (before < 0 === behind < 0) return undefined;
  const share = before / (before - behind);
  const side = Math.abs(across(from) + share * (across(to) - across(from))) - width / 2;
  if (side > (before < 0 ? BESIDE : 0)) return undefined;
  if (before >= 0) return { how: "back", share };
  return { how: side > 0 ? "beside" : "through", share };
}

export function createRun({ gates, width }: Track) {
  let waited = 0;
  let steps = 0;
  let next = 1;
  let done = false;
  const gate = (number: number) => gates[number % gates.length] as Gate;

  function countDown(more: number): RaceEvent[] {
    const left = () => SECONDS_BEFORE - Math.floor((waited - 1) / STEPS_PER_SECOND);
    const said = waited === 0 ? undefined : left();
    waited = Math.min(COUNTDOWN, waited + more);
    if (waited === COUNTDOWN) return [{ kind: "go" }];
    return left() === said ? [] : [{ kind: "count", left: left() }];
  }

  function drive(more: number, from: Place, to: Place): RaceEvent[] {
    const events: RaceEvent[] = [];
    if (Math.hypot(to.x - from.x, to.z - from.z) > FASTEST * more * STEP) return events;
    let [place, used] = [from, 0];
    for (;;) {
      const crossed = passing(gate(next), width, place, to);
      if (crossed?.how !== "through") {
        const later = Array.from({ length: LATER }, (_, index) => next + 1 + index).some(
          (number) =>
            number <= gates.length && passing(gate(number), width, place, to)?.how === "through",
        );
        if (crossed?.how === "back") events.push({ kind: "back", gate: next });
        else if (crossed || later) events.push({ kind: "missed", gate: next });
        return events;
      }
      used += (1 - used) * crossed.share;
      if (next === gates.length) {
        done = true;
        const seconds = (steps - (1 - used) * more) * STEP;
        return [...events, { kind: "finish", seconds: Math.round(seconds * 10) / 10 }];
      }
      events.push({ kind: "gate", gate: next });
      next += 1;
      place = {
        x: place.x + crossed.share * (to.x - place.x),
        z: place.z + crossed.share * (to.z - place.z),
      };
    }
  }

  return {
    /** The car stands still until go. */
    get holds() {
      return waited < COUNTDOWN;
    },
    /** Since go (s). */
    get seconds() {
      return steps * STEP;
    },
    /** The number of the gate that counts next; the last one is the start line. */
    get next() {
      return next;
    },
    get done() {
      return done;
    },
    /** One picture: so many fixed steps, and the way of the vehicle in them. */
    step(more: number, from: Place, to: Place): RaceEvent[] {
      if (done || more === 0) return [];
      if (waited < COUNTDOWN) return countDown(more);
      steps += more;
      return drive(more, from, to);
    },
  };
}

export type Run = ReturnType<typeof createRun>;
