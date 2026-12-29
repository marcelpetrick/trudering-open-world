// SPDX-License-Identifier: GPL-3.0-or-later
/** German signal aspects. "redAmber" shows red and amber together before green. */
export type CarAspect = "red" | "redAmber" | "green" | "amber";
export type PedAspect = "red" | "green";

/**
 * The two-phase cycle of REQ-021 in seconds (A-15, A-360). Group 0 is the main road of a junction,
 * group 1 the road that crosses it. The main road shows green for 20 s and the crossing road for
 * 12 s. After each green come 3 s of amber and 2 s in which no group may drive; in the last of
 * these seconds the group that is next shows red and amber.
 */
export const CYCLE_SECONDS = 42;
const GREEN = [20, 12] as const;
const START = [0, 25] as const;
const AMBER = 3;
/** Nobody starts to cross a road in the last seconds before its cars drive: time to get over. */
const CLEARANCE = 8;

/** Seconds since `group` last turned green. */
function phase(seconds: number, group: number): number {
  const shifted = (seconds - (START[group] as number)) % CYCLE_SECONDS;
  return shifted < 0 ? shifted + CYCLE_SECONDS : shifted;
}

export function carAspect(seconds: number, group: number): CarAspect {
  const time = phase(seconds, group);
  const green = GREEN[group] as number;
  if (time < green) return "green";
  if (time < green + AMBER) return "amber";
  return time < CYCLE_SECONDS - 1 ? "red" : "redAmber";
}

/**
 * Pedestrians cross a road of `group` from the green of the other road on, until there is no more
 * time to get over before the cars drive.
 */
export function pedAspect(seconds: number, group: number): PedAspect {
  const other = 1 - group;
  const walk = phase(START[group] as number, other) - CLEARANCE;
  return phase(seconds, other) < walk ? "green" : "red";
}
