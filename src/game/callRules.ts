// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * When the car comes and when it does not (REQ-071). It is in the code of the start, because the key and
 * the button ask it; the way that the car takes loads late (call.ts, lateParking.ts). Pure.
 */
export const CALL = {
  /** A vehicle this near to the player needs no call, in metres. */
  near: 8,
  /** It appears this far from the player, in metres. */
  from: 25,
  to: 60,
  /** Gap between its body and the player where it stops, in metres. */
  stopGap: 0.8,
  stopWithin: 4,
  /** Top speed, acceleration and braking of the drive, in m/s and m/s². */
  top: 12,
  accel: 5,
  brake: 5,
  /** Longest drive, in seconds. */
  seconds: 12,
} as const;

/** The player reads why: `say().call`. */
export type CallProblem = "police" | "indoors" | "air" | "towing" | "wreck" | "coming" | "near";

export interface CallState {
  readonly police: boolean;
  readonly indoors: boolean;
  /** In the airplane or under the parachute. */
  readonly airborne: boolean;
  readonly towing: boolean;
  readonly wreck: boolean;
  readonly coming: boolean;
  /** From the player to the body of the vehicle, in metres. */
  readonly distance: number;
}

/** Why the car does not come now; undefined if it does. */
export function callProblem(now: CallState): CallProblem | undefined {
  if (now.police) return "police";
  if (now.indoors) return "indoors";
  if (now.airborne) return "air";
  if (now.towing) return "towing";
  if (now.wreck) return "wreck";
  if (now.coming) return "coming";
  return now.distance <= CALL.near ? "near" : undefined;
}
