// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: where the players hear from. With two of them each source is as loud as for the nearer one,
 * and it comes from the side where that player sees it. Pure.
 */
import type { CarState } from "../car/physics";
import { travelOf } from "../cars/collision";
import { playerEar, type PlayerPlace } from "../game/playerPlace";
import type { Ear } from "./crowCalls";
import type { HornEar } from "./horn";

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** Who listens, and the camera that says where their right side is: a `View` (src/views/view.ts). */
export interface Listener {
  readonly player: {
    place(): PlayerPlace;
    readonly play: { readonly car: CarState };
  };
  readonly camera: {
    readonly matrixWorld: { readonly elements: readonly [number, number, number, ...number[]] };
  };
}

const away = (ear: Ear, { x, z }: Spot) => Math.hypot(x - ear.x, z - ear.z, ear.height);

/** The ear that is nearest to a source; of two at the same distance the first. */
export function earFor<Own extends Ear>(ears: Own | readonly Own[], source: Spot): Own {
  if ("x" in ears) return ears;
  const distances = ears.map((ear) => away(ear, source));
  return ears[distances.indexOf(Math.min(...distances))] as Own;
}

/** The ears of the players of now; the list is live. */
export function createEars(listeners: readonly Listener[]) {
  const all = (): readonly HornEar[] =>
    listeners.map(({ player, camera }) => {
      const place = player.place();
      const { car } = player.play;
      const pace = place.state === "car" ? Math.abs(car.speed) : 0;
      const [x, z] = travelOf(car);
      const [rightX, , rightZ] = camera.matrixWorld.elements;
      return { ...playerEar(place), rightX, rightZ, vx: pace * x, vz: pace * z };
    });
  return {
    all,
    /** How far a place is from the player who is nearest to it (m). */
    distance: (x: number, z: number) => away(earFor(all(), { x, z }), { x, z }),
    /** The ear nearest to a place, for a sound that has a height of its own. */
    point(from: Spot, groundAt: (x: number, z: number) => number) {
      const { x, z, height } = earFor(all(), from);
      return { x, y: groundAt(x, z) + height, z };
    },
  };
}
