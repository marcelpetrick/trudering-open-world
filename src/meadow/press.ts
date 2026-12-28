// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-079: what presses the grass down: the feet or the blanket of the player, and their vehicle. */
import type { Press } from "./meadow";

interface Place {
  readonly x: number;
  readonly z: number;
}

export interface Who {
  /** Undefined while the figure is not in the picture. */
  readonly figure: Place | undefined;
  /** The blanket of the picnic. */
  readonly blanket: Place | undefined;
  readonly car: Place & { readonly heading: number };
  readonly spec: { readonly length: number; readonly width: number };
}

/** So far around the feet, and around the middle of the blanket (m). */
const FEET = 0.22;
const BLANKET = 1.05;

export function pressesOf({ figure, blanket, car, spec }: Who): [Press | undefined, Press] {
  const person = blanket ?? figure;
  const { x, z, heading } = car;
  const radius = spec.width / 2;
  return [
    person && { x: person.x, z: person.z, radius: blanket ? BLANKET : FEET },
    { x, z, heading, half: Math.max(0, spec.length / 2 - radius), radius },
  ];
}
