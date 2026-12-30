// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules of the police chase (REQ-051) as a pure state machine. Call recordHit for each hit
 * of the player's car and stepChase once per fixed 60 Hz step; drive.ts moves the police car.
 *
 * idle -> chasing: the fourth counted hit within 30 s, or at once when a speed check calls (REQ-094).
 * chasing -> caught: stopped near the police car, or the player left the car close to it, or an
 *   officer has pulled the player out of a tank (REQ-095).
 * chasing -> leaving: far away for 15 s, or after 120 s. In the airplane only this counts.
 *   The 120 s start again when the player rams a police car (REQ-061).
 *   Also: 20 s in a house with a police car near it (REQ-065, A-64).
 * caught -> leaving: after the hold of 5 s, or with the end of the arrest scene (REQ-061).
 * leaving -> idle: the police car has gone.
 * idle, leaving -> chasing: the player rams a police car (REQ-061), also the parked one of a speed check.
 * any -> idle: chases are turned off (REQ-052).
 */
import { nearestOnBox, type Box } from "../cars/collision";
import { POLICE, steps } from "./rules";

export type ChasePhase = "idle" | "chasing" | "caught" | "leaving";

/** One counted hit: the object (see hitKey) and the step in which it was hit. */
export interface CountedHit {
  readonly key: string;
  readonly at: number;
}

export interface ChaseState {
  readonly phase: ChasePhase;
  /** Fixed steps since the start: the game time of the rules. */
  readonly step: number;
  /** Counted hits of the last 30 s, oldest first. */
  readonly hits: readonly CountedHit[];
  /** Steps in this phase; in a chase also since the player last rammed a police car. */
  readonly inPhase: number;
  /** Steps in a row in which the player was slow and close to the police car. */
  readonly close: number;
  /** Steps in a row in which the player was far away. */
  readonly far: number;
  /** Steps in a row in which the player hid in a house near the police car (REQ-065). */
  readonly hidden: number;
  /** No chase starts before this step. */
  readonly quietUntil: number;
  /** The player drove the car in the last step. */
  readonly driving: boolean;
}

/** The arrest scene (REQ-061) after a catch: it is about to begin or runs, or it has ended. */
export type SceneState = "on" | "over";

export interface ChaseView {
  /** The setting of REQ-052: false turns chases off. */
  readonly enabled: () => boolean;
  /** True in the car; false on foot, on the pogo stick and in the airplane. */
  readonly driving: boolean;
  /** True in the airplane: nobody is caught in the air (REQ-057, A-56). */
  readonly flying?: boolean | undefined;
  /** The player is in a house (REQ-065). */
  readonly hidden?: boolean | undefined;
  /** The car, the walker or the airplane over the ground; speed in m/s (signed). */
  readonly player: { readonly x: number; readonly z: number; readonly speed: number };
  /** The nearest police car, or undefined while there is none. */
  readonly police: { readonly x: number; readonly z: number } | undefined;
  /** How much farther out the front of the player's vehicle is than that of the red car (longerBy). */
  readonly longer?: number | undefined;
  /**
   * An officer on foot at a tank (REQ-095, grab.ts). "on": they may still get there, so the rule of the
   * 1.5 s waits. "done": they have the player now.
   */
  readonly grab?: "on" | "done" | undefined;
  /** Without an arrest scene the hold lasts holdTime. */
  readonly scene?: SceneState | undefined;
}

export const NO_CHASE: ChaseState = {
  phase: "idle",
  step: 0,
  hits: [],
  inPhase: 0,
  close: 0,
  far: 0,
  hidden: 0,
  quietUntil: 0,
  driving: false,
};

/** What the player's car hit. Bollards are posts too, but they are not in the rule. */
export type HitKind =
  "traffic" | "parked" | "camera" | "sign" | "streetName" | "lamp" | "signal" | "bollard";

/**
 * The name of a hit object, or undefined when it does not count. `id` is the traffic car's id,
 * the parked car's index, the number of a speed check (REQ-094), or the first post of the pole (a sign on a lamp post is one object).
 */
export function hitKey(kind: HitKind, id: number): string | undefined {
  if (kind === "bollard") return undefined;
  const own = kind === "traffic" || kind === "parked" || kind === "camera";
  return own ? `${kind}:${id}` : `post:${id}`;
}

/** A crash point this close to the outline of a parked car belongs to it. */
const OUTLINE = 0.02;

/**
 * The index of the parked car whose outline a crash point touches. The collision grid holds
 * parked cars as plain walls, so a crash there does not say that it was a car.
 */
export function parkedCarAt(
  boxes: readonly Box[],
  [x, z]: readonly [number, number],
): number | undefined {
  const index = boxes.findIndex((box) => {
    const near = nearestOnBox(box, x, z);
    return Math.hypot(near.x - x, near.z - z) <= OUTLINE;
  });
  return index < 0 ? undefined : index;
}

function enter(state: ChaseState, phase: ChasePhase): ChaseState {
  return { ...state, phase, inPhase: 0, close: 0, far: 0, hidden: 0 };
}

/**
 * Counts a hit of the player's car (REQ-051). The fourth one within 30 s starts a chase,
 * except in the quiet time after a catch or while the last police car still drives off.
 */
export function recordHit(
  state: ChaseState,
  key: string | undefined,
  view: Pick<ChaseView, "enabled" | "driving">,
): ChaseState {
  if (key === undefined || !view.driving || !view.enabled()) return state;
  if (state.phase === "chasing" || state.phase === "caught") return state;
  const last = state.hits.findLast((hit) => hit.key === key);
  if (last && state.step - last.at < steps(POLICE.sameObjectAgain)) return state;
  const hits = [...state.hits, { key, at: state.step }];
  const starts =
    state.phase === "idle" && hits.length >= POLICE.hitsToStart && state.step >= state.quietUntil;
  // The hits of this chase are used up: the next chase needs four new ones.
  return starts ? { ...enter(state, "chasing"), hits: [], driving: true } : { ...state, hits };
}

/** A chase that starts at once, also in the quiet time after a catch. */
const startNow = (state: ChaseState): ChaseState => ({
  ...enter(state, "chasing"),
  hits: [],
  driving: true,
});

/** REQ-094: the police start for a ticket. */
export function callPolice(state: ChaseState, enabled: ChaseView["enabled"]): ChaseState {
  return state.phase === "idle" && enabled() ? startNow(state) : state;
}

/**
 * REQ-061: the player has rammed a police car. The chase lasts 120 s from here on, and the police come
 * back when they drive off. Ask first whether chases are on.
 */
export function recordIncident(state: ChaseState): ChaseState {
  if (state.phase === "caught") return state;
  return state.phase === "chasing" ? { ...state, inPhase: 0 } : startNow(state);
}

/** REQ-104: the player has left the game: the police drive off, whatever they did. */
export const endChase = (state: ChaseState): ChaseState =>
  state.phase === "idle" ? state : { ...enter(state, "leaving"), hits: [] };

/** One step of a running chase: caught, escaped, or on it goes. */
function chase(state: ChaseState, wasDriving: boolean, view: ChaseView): ChaseState {
  const { player, police, longer = 0, flying = false, grab } = view;
  if (grab === "done") return enter(state, "caught");
  const distance = police && Math.hypot(player.x - police.x, player.z - police.z);
  let { close, far, hidden } = state;
  if (distance !== undefined) {
    const slow = !flying && grab !== "on" && Math.abs(player.speed) < POLICE.catchSpeed;
    close = slow && distance <= POLICE.catchRange + longer ? close + 1 : 0;
    far = distance > POLICE.escapeRange ? far + 1 : 0;
    hidden = view.hidden && distance <= POLICE.hideRange ? hidden + 1 : 0;
    if (hidden >= steps(POLICE.hideTime)) return enter(state, "leaving");
    const gotOut = wasDriving && !view.driving && !flying && distance <= POLICE.leaveCarRange;
    if (gotOut || close >= steps(POLICE.catchTime)) return enter(state, "caught");
  }
  if (far >= steps(POLICE.escapeTime) || state.inPhase >= steps(POLICE.chaseTime)) {
    return enter(state, "leaving");
  }
  return { ...state, close, far, hidden };
}

/** The longest hold in seconds: whatever happens in the scene, the player is free after sceneMost. */
const holdOf = (scene: SceneState | undefined) =>
  scene === "over" ? 0 : scene === "on" ? POLICE.sceneMost : POLICE.holdTime;

/** One fixed step of 1/60 s. */
export function stepChase(state: ChaseState, view: ChaseView): ChaseState {
  const step = state.step + 1;
  if (!view.enabled()) return { ...NO_CHASE, step, quietUntil: state.quietUntil };
  const next: ChaseState = {
    ...state,
    step,
    inPhase: state.inPhase + 1,
    driving: view.driving,
    hits: state.hits.filter(({ at }) => step - at <= steps(POLICE.hitWindow)),
  };
  if (state.phase === "chasing") return chase(next, state.driving, view);
  if (state.phase === "caught" && next.inPhase >= steps(holdOf(view.scene))) {
    return { ...enter(next, "leaving"), hits: [], quietUntil: step + steps(POLICE.quietTime) };
  }
  if (state.phase === "leaving" && !view.police) return enter(next, "idle");
  return next;
}
