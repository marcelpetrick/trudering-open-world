// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059, REQ-082: draws the parked cars that a vehicle has moved, dented or pressed. The nearest
 * ones have a mesh of their own (src/cars/wrecks.ts), as many as OWN_SHAPES leaves for them. The
 * others go back into the instances of the parked cars, whole or simply flat.
 */
import type { Object3D } from "three";
import { OWN_SHAPES } from "../cars/carFleet";
import { createDamages } from "../cars/damages";
import type { Scatter } from "../cars/looseParts";
import type { Wreck } from "../cars/pileup";
import { createWrecks } from "../cars/wrecks";
import { nearest, type Place } from "../look/eyes";
import type { ParkedCars } from "./parkedCars";
import type { Knock } from "./shoved";

/** A car among the instances, as it was when it went back there. */
interface Simple {
  readonly x: number;
  readonly z: number;
  readonly pressed: number;
}

const stateOf = ({ body: { x, z }, press }: Wreck): Simple => ({
  ...{ x, z },
  pressed: press?.version ?? 0,
});

export function createShovedCars(group: Object3D, parked: ParkedCars) {
  const wrecks = createWrecks(group, parked.mesh, undefined, false);
  const simple = new Map<number, Simple>();
  /** What the hits have broken on each car with a mesh of its own (REQ-068). */
  const damages = createDamages(wrecks);
  let own: readonly Wreck[] = [];

  /** Gives the shapes that are too many back, the farthest from all eyes first. */
  function trim(eyes: readonly Place[], others: number) {
    const room = Math.max(0, OWN_SHAPES - others);
    if (own.length <= room) return;
    const distance = ({ body }: Wreck) =>
      nearest(eyes, ({ x, z }) => Math.hypot(body.x - x, body.z - z));
    const sorted = [...own].sort((a, b) => distance(a) - distance(b));
    for (const car of sorted.slice(room)) {
      simple.set(car.id, stateOf(car));
      damages.forget(car.id);
      parked.settle(car);
    }
    own = sorted.slice(0, room);
    wrecks.sync(own);
  }

  return {
    rehearse: () => wrecks.rehearse(),
    /** Once for each picture: gives the shapes that are too many back, and shows new damage. */
    view(eyes: readonly Place[], others: number) {
      trim(eyes, others);
      wrecks.refresh();
      // The wheels roll, and a car that has fallen over has no dark ground under it.
      wrecks.update(1 / 60);
    },
    /** Dents the car and breaks what a hit breaks on a car of the traffic. Returns what falls off. */
    dent(knock: Knock): Scatter | undefined {
      const car = own.find(({ id }) => id === knock.index);
      return car && damages.hit(car, knock);
    },
    /** Draws these cars where they are now; `others` own shapes are in use elsewhere. */
    show(cars: readonly Wreck[], eyes: readonly Place[], others: number) {
      const left: number[] = [];
      for (const id of simple.keys()) if (!cars.some((car) => car.id === id)) left.push(id);
      own = cars.filter((car) => {
        const [before, now] = [simple.get(car.id), stateOf(car)];
        if (!before) {
          if (!wrecks.has(car.id)) left.push(car.id);
          return true;
        }
        const same = before.x === now.x && before.z === now.z && before.pressed === now.pressed;
        if (!same) left.push(car.id);
        return !same;
      });
      for (const id of left) simple.delete(id);
      if (left.length > 0) parked.take(left);
      trim(eyes, others);
      wrecks.sync(own);
    },
  };
}
