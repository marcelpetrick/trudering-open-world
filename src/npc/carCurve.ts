// SPDX-License-Identifier: GPL-3.0-or-later
/** Smooth curves through a few given points, for the car bodies (REQ-077). */

/** Points of a curve, by rising first value. */
export type Curve = readonly (readonly [at: number, value: number])[];

/**
 * The value of the smooth curve through the points at a place; beyond its ends it is level. It never
 * swings past its points (monotone cubic interpolation).
 */
export function sample(curve: Curve): (at: number) => number {
  const [places, values] = [0, 1].map((k) => curve.map((point) => point[k as 0 | 1])) as [
    number[],
    number[],
  ];
  const slope = curve.slice(1).map(([at, value], i) => {
    return (value - (values[i] as number)) / (at - (places[i] as number));
  });
  const tangents = curve.map((_, i) => {
    const [before = 0, after = 0] = [slope[i - 1] ?? slope[i], slope[i] ?? slope[i - 1]];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  const end = curve.length - 1;
  // Plain numbers and no lists: the bodies ask for thousands of values.
  return (at) => {
    let next = 0;
    while (next <= end && (places[next] as number) <= at) next++;
    if (next === 0 || next > end) return values[Math.min(next, end)] as number;
    const x0 = places[next - 1] as number;
    const span = (places[next] as number) - x0;
    const t = (at - x0) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * (values[next - 1] as number) +
      (t3 - 2 * t2 + t) * span * (tangents[next - 1] as number) +
      (3 * t2 - 2 * t3) * (values[next] as number) +
      (t3 - t2) * span * (tangents[next] as number)
    );
  };
}
