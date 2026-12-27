// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: the animals between two fixed steps. A picture comes a little after a step, so an animal is
 * drawn on its way from the step before to the last one, as the player is. Else a flight would jerk.
 */
import type { AnimalView } from "./model";

const TURN = 2 * Math.PI;

export function createBetween() {
  let before = new Map<AnimalView, AnimalView>();
  return {
    /** Call it before the last step of a picture. */
    keep(animals: readonly AnimalView[]) {
      before = new Map(animals.map((animal) => [animal, { ...animal }]));
    },
    /** `share`: 0 is the step before, 1 the last one. */
    at: (animals: readonly AnimalView[], share: number): AnimalView[] =>
      animals.map((animal) => {
        const from = before.get(animal);
        if (!from) return animal;
        const mix = (part: "x" | "y" | "z" | "heading") =>
          from[part] + (animal[part] - from[part]) * share;
        // The phase only grows, and begins anew after a whole step.
        const more = (animal.phase - from.phase + TURN) % TURN;
        return {
          ...{ kind: animal.kind, gait: animal.gait },
          ...{ x: mix("x"), y: mix("y"), z: mix("z"), heading: mix("heading") },
          phase: from.phase + more * share,
        };
      }),
  };
}
