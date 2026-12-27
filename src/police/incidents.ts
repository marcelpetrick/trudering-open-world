// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The incidents of a chase (REQ-061): how often the player has rammed a police car, each of which
 * calls two more, and which police car is done for. A long push is one incident, and a police car that
 * runs into the player is none. Pure; patrol.ts tells of each contact.
 */
import { POLICE, steps } from "./rules";

/** What happened to the car in one place of the squad. */
interface Hits {
  /** The step of the last contact, and whether this contact has counted already. */
  touchedAt: number;
  counted: boolean;
  /** From 0 to 1, where the car cannot go on. */
  damage: number;
}
const whole = (): Hits => ({ touchedAt: -Infinity, counted: false, damage: 0 });

export function createIncidents() {
  const cars = Array.from({ length: POLICE.most }, whole);
  const at = (slot: number) => cars[slot] as Hits;
  let count = 0;
  let clock = 0;
  return {
    /** The incidents of this chase so far. */
    get count(): number {
      return count;
    },
    /** One fixed step has passed. */
    step(): void {
      clock += 1;
    },
    /**
     * The player's vehicle touches the car in this place in this step: at the closing speed, and with
     * the speed of its own towards the car (m/s). True for a new incident.
     */
    touch(slot: number, closing: number, own: number): boolean {
      const car = at(slot);
      if (clock - car.touchedAt >= steps(POLICE.ramApart)) car.counted = false;
      car.touchedAt = clock;
      if (car.counted || closing < POLICE.ramClosing || own < POLICE.ramOwn) return false;
      car.counted = true;
      car.damage += (closing / POLICE.wreckSpeed) ** 2;
      count += 1;
      return true;
    },
    /** The car has had so many hits that it cannot go on. */
    isDone: (slot: number): boolean => at(slot).damage >= 1,
    /** The car has gone: the next one in its place is whole. */
    clear(slot: number): void {
      cars[slot] = whole();
    },
    /** The next chase starts from 0. */
    reset(): void {
      cars.forEach((_, slot) => (cars[slot] = whole()));
      count = 0;
    },
  };
}
