// SPDX-License-Identifier: GPL-3.0-or-later
/** German signal aspects. "redAmber" shows red and amber together before green. */
export type CarAspect = "red" | "redAmber" | "green" | "amber";
export type PedAspect = "red" | "green";

/**
 * The two-phase cycle of REQ-021 in seconds (A-15). Group 0 is the main road of a junction,
 * group 1 the road that crosses it, half a cycle later. Each group shows green 12 s, amber
 * 3 s, red and red-amber 1 s before green. The red-amber second of one group follows the
 * amber of the other, so for 1 s no group may drive.
 */
export const CYCLE_SECONDS = 32;
const GREEN_END = 12;
const AMBER_END = 15;
const RED_END = 31;
const WALK_START = 16;
const WALK_END = 27;

function phase(seconds: number, group: number): number {
  const shifted = (seconds - group * (CYCLE_SECONDS / 2)) % CYCLE_SECONDS;
  return shifted < 0 ? shifted + CYCLE_SECONDS : shifted;
}

export function carAspect(seconds: number, group: number): CarAspect {
  const time = phase(seconds, group);
  if (time < GREEN_END) return "green";
  if (time < AMBER_END) return "amber";
  return time < RED_END ? "red" : "redAmber";
}

/** Pedestrians crossing a road of `group` walk while its cars stand at red. */
export function pedAspect(seconds: number, group: number): PedAspect {
  const time = phase(seconds, group);
  return time >= WALK_START && time < WALK_END ? "green" : "red";
}
