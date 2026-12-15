// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The intelligent driver model (Treiber, Hennecke and Helbing, 2000): the acceleration of a
 * car from its speed, its desired speed and the gap to what is ahead.
 */
export interface IdmParameters {
  /** m/s² */
  readonly maxAcceleration: number;
  /** Comfortable braking in m/s². */
  readonly comfortableBraking: number;
  /** Safe time gap to the leader in s. */
  readonly timeHeadway: number;
  /** Bumper gap when standing in m. */
  readonly minimumGap: number;
  readonly exponent: number;
  /** The hardest braking in m/s². */
  readonly hardestBraking: number;
}

/** Calm town driving: the common textbook values for city traffic. */
export const IDM: IdmParameters = {
  maxAcceleration: 1.5,
  comfortableBraking: 2,
  timeHeadway: 1.5,
  minimumGap: 2,
  exponent: 4,
  hardestBraking: 8,
};

/**
 * @param gap bumper gap in m to the leader or stop point ahead (Infinity on a free road)
 * @param closing own speed minus the leader's speed in m/s
 */
export function idmAcceleration(
  speed: number,
  desired: number,
  gap: number,
  closing: number,
  p: IdmParameters = IDM,
): number {
  const free = p.maxAcceleration * (1 - (speed / Math.max(desired, 0.1)) ** p.exponent);
  if (gap === Infinity) return Math.max(-p.hardestBraking, free);
  const brakingTerm = (speed * closing) / (2 * Math.sqrt(p.maxAcceleration * p.comfortableBraking));
  const wanted = p.minimumGap + Math.max(0, speed * p.timeHeadway + brakingTerm);
  const acceleration = free - p.maxAcceleration * (wanted / Math.max(gap, 0.01)) ** 2;
  return Math.max(-p.hardestBraking, acceleration);
}
