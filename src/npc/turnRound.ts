// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-028: how a car turns round in a street: straight back where it stands too close to something, then
 * forwards to the left, back to the right, and forwards again onto the lane that comes back. Each of the
 * three arcs has the same radius, and together they are half a circle. Pure.
 */
import type { Pose } from "./graph";

export interface Turn {
  /** The lane that comes back, and the place along it where the car arrives. */
  readonly lane: number;
  readonly s: number;
  /** So far (m) it first drives back, to the place where the arcs begin. */
  readonly back: number;
  readonly from: Pose;
  readonly to: Pose;
  readonly radius: number;
  /** The way (m) that the car has come. */
  done: number;
}

/** The way (m) of the whole turn. */
export const turnLength = ({ back, radius }: Pick<Turn, "back" | "radius">): number =>
  back + Math.PI * radius;

/** How far (m) the place `to` is to the left of a pose. */
const leftOf = ({ x, z, heading }: Pose, to: Pose) =>
  (to.x - x) * Math.cos(heading) - (to.z - z) * Math.sin(heading);

/** Ahead of its start and to the left of it (m), after so much of the half circle (rad). */
function arcs(angle: number, radius: number, width: number): readonly [number, number] {
  // Backwards for so long that the two arcs forwards end on the other lane.
  const back = 2 * Math.asin(Math.max(0, 1 - width / (2 * radius)) / 2);
  const first = (Math.PI - back) / 2;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  if (angle <= first) return [radius * sin, radius * (1 - cos)];
  const [firstSin, firstCos] = [Math.sin(first), Math.cos(first)];
  if (angle <= first + back)
    return [radius * (2 * firstSin - sin), radius * (1 - 2 * firstCos + cos)];
  return [radius * sin, radius * (1 - 4 * firstCos - cos)];
}

/** Where the car is after so many metres of the turn. */
export function turnPose(turn: Omit<Turn, "lane" | "s" | "done">, done: number): Pose {
  const { back, from, to, radius } = turn;
  const { heading } = from;
  if (done < back) {
    const left = back - done;
    return { x: from.x + left * Math.sin(heading), z: from.z + left * Math.cos(heading), heading };
  }
  const share = Math.min(1, (done - back) / (Math.PI * radius));
  const width = leftOf(from, to);
  const place = (angle: number) => {
    const [ahead, left] = arcs(angle, radius, width);
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    return { x: from.x + sin * ahead + cos * left, z: from.z + cos * ahead - sin * left };
  };
  const [at, end] = [place(share * Math.PI), place(Math.PI)];
  // Two lanes are seldom quite parallel: the rest is spread over the whole turn.
  const rest = to.heading - heading - Math.PI;
  return {
    x: at.x + share * (to.x - end.x),
    z: at.z + share * (to.z - end.z),
    heading: heading + share * (Math.PI + Math.atan2(Math.sin(rest), Math.cos(rest))),
  };
}
