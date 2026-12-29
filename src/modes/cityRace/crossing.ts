// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: the way of one step over the line of an arch, from either side and from kerb to kerb. */
import type { CourseGate, Place } from "./course";

/**
 * The share of the way that lies before the line of the gate (0 to 1), or undefined when the way does not
 * cross it between the kerbs. The line belongs to the ground behind the gate, so a way that ends on it and
 * the next one, which begins there, count once together.
 */
export function crossing(gate: CourseGate, from: Place, to: Place): number | undefined {
  const [sin, cos] = [Math.sin(gate.heading), Math.cos(gate.heading)];
  const along = ({ x, z }: Place) => (x - gate.x) * sin + (z - gate.z) * cos;
  const across = ({ x, z }: Place) => (x - gate.x) * cos - (z - gate.z) * sin;
  const [before, behind] = [along(from), along(to)];
  if (before < 0 === behind < 0) return undefined;
  const share = before / (before - behind);
  const side = across(from) + share * (across(to) - across(from));
  return Math.abs(side) <= gate.width / 2 ? share : undefined;
}
