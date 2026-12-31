// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The search for a free place (freePlace.ts) in the game: the choice of a vehicle (REQ-058) and the
 * called car (REQ-071) share it. A long search goes on for a short time in each picture (REQ-073). Where
 * the vehicle comes to stand farther away, a note says the street. It loads late (lateParking.ts).
 */
import { onGarageGround } from "../city/garage/site";
import type { CarCollisionGrid } from "../car/collision";
import type { Steps } from "../guard/steps";
import type { Pose, RoadGraph } from "../npc/graph";
import { createRoads, type Roads } from "../police/route";
import { createStreetLookup, type StreetLine } from "../signs/streetLookup";
import { say } from "../text/language";
import { LONG_NOTE_MS, type Notes } from "../ui/notes";
import type { Collider } from "./collision";
import { freePlace, type FreePlaceWorld, type Spot, type Wish } from "./freePlace";
import type { Circle } from "./worldArea";

/** So long (ms) a search works in one picture. */
export const SLICE = 3;
/** From this way (m) on, the player reads where the vehicle stands. */
export const FAR = 15;

/** What the search needs of the game. */
export interface ParkingGame {
  readonly world: {
    readonly heightAt: (x: number, z: number) => number;
    readonly area: { readonly circles: readonly Circle[] };
    readonly collider: Pick<Collider, "insideFootprint">;
    readonly roads?:
      { readonly surfaceAt: (x: number, z: number) => string | undefined } | undefined;
  };
}

export interface ParkingOptions {
  /** The lanes of the streets; without them only the ground near by counts. */
  readonly graph: Pick<RoadGraph, "lanes"> | undefined;
  /** What a vehicle can run into. */
  readonly grid: () => CarCollisionGrid;
  readonly streets: readonly StreetLine[];
  readonly notes: Pick<Notes, "show">;
  /** Made ahead, as they take long; else they are made here. */
  readonly roads?: Roads;
  readonly streetAt?: ReturnType<typeof createStreetLookup>;
  /** The clock in ms, and the wait for the next picture. */
  readonly now?: () => number;
  readonly picture?: () => Promise<unknown>;
}

const nextPicture = () => new Promise((done) => requestAnimationFrame(done));

export function createParking({ world }: ParkingGame, options: ParkingOptions) {
  const { grid, streets, notes, now = () => performance.now(), picture = nextPicture } = options;
  const graph = (options.graph ?? { lanes: [] }) as RoadGraph;
  const { roads = createRoads(graph), streetAt = createStreetLookup(streets) } = options;
  const place: FreePlaceWorld = {
    roads,
    ...{ lanes: graph.lanes, circles: world.area.circles, grid, isTaken: onGarageGround },
    inHouse: (x, z) => world.collider.insideFootprint(x, z),
    groundAt: (x, z) => world.heightAt(x, z),
    onStreet: (x, z) => world.roads?.surfaceAt(x, z) === "carriageway",
  };

  /** The part of a search for one picture. */
  function goOn<T>(steps: Steps<T>): IteratorResult<undefined, T> {
    const until = now() + SLICE;
    let step = steps.next();
    while (!step.done && now() < until) step = steps.next();
    return step;
  }
  async function finish(steps: Steps<Pose | undefined>, isWanted: () => boolean) {
    for (;;) {
      await picture();
      if (!isWanted()) return undefined;
      const { done, value } = goOn(steps);
      if (done) return value;
    }
  }

  return {
    world: place,
    goOn,
    /** The search in steps, for who has a turn in each picture. */
    search: (wish: Wish) => freePlace(place, wish),
    /**
     * The nearest free place: at once, or after some pictures. Undefined when nobody wants it any more,
     * or when the whole map is full.
     */
    find(wish: Wish, isWanted: () => boolean): Pose | undefined | Promise<Pose | undefined> {
      const steps = freePlace(place, wish);
      const { done, value } = goOn(steps);
      return done ? value : finish(steps, isWanted);
    },
    /** Says where a vehicle stands that is far from a place; false when it is near. */
    tell(from: Spot, { x, z }: Spot): boolean {
      if (Math.hypot(x - from.x, z - from.z) <= FAR) return false;
      const street = streetAt(x, z);
      const text = () => (street ? say().call.nearby({ street }) : say().call.onMap);
      notes.show("call", text, LONG_NOTE_MS);
      return true;
    },
  };
}
export type Parking = ReturnType<typeof createParking>;
