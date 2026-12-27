// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The people and the traffic in the game (REQ-026, REQ-080). An error in them stays here: the guard
 * takes the layer out and makes a new one, with other places. So a layer does not live as long as the
 * game: read `now` each time, and attach with `onPeople`.
 */
import type { createGuard } from "../guard";
import { peopleNow } from "../missions/people";
import type { createNpcLayer, RoadGraph } from ".";
import type { createLayerPlace } from "./layerPlace";

export type People = ReturnType<typeof createNpcLayer>;

export interface PeopleSceneOptions {
  readonly guard: Pick<ReturnType<typeof createGuard>, "part">;
  readonly place: ReturnType<typeof createLayerPlace<People>>;
  /** The lanes and ways; without them there is nobody. */
  readonly graph: RoadGraph | undefined;
  /** Makes a layer; another seed gives them other places. */
  readonly make: (graph: RoadGraph, seed: number) => People;
}

export function createPeopleScene({ guard, place, graph, make }: PeopleSceneOptions) {
  let now: People | undefined;
  let layers = 0;
  const listeners: ((people: People) => void)[] = [];
  const part = guard.part("people", {
    off() {
      now = undefined;
      place.clear();
    },
    restart: add,
  });
  function add() {
    if (!graph) return;
    layers += 1;
    const layer = make(graph, layers);
    now = part.wrap(layer, {
      collideCar: (car) => car,
      rehearse: () => () => undefined,
    });
    // The layer without the guard, which is off when the layer goes.
    place.put(layer);
    for (const listener of listeners) listener(now);
  }
  add();

  /** What they say about themselves; nothing without them. */
  const of = <T>(read: (people: People) => readonly T[]): readonly T[] =>
    part.run(() => now && read(now), undefined) ?? [];

  return {
    part,
    get now() {
      return now;
    },
    of,
    /** The cars of the traffic. */
    cars: () => of(({ simulation }) => simulation.carBoxes()),
    /** The people in the streets, the drivers of hit cars among them. */
    everybody: () => of(({ simulation }) => simulation.everybody()),
    /** The people on their ways, for the errands and the crows. */
    walkers: () =>
      of(({ simulation }) => peopleNow((graph as RoadGraph).walk, simulation.pedestrians)),
    /**
     * For a part of the game that attaches to the people: `listener` gets the layer that is there, at
     * once, and each new one after a restart. It runs in the guard of its own part, so that an error
     * in it is not one of the people.
     */
    onPeople: (listener: (people: People) => void) => {
      listeners.push(listener);
      if (now) listener(now);
    },
  };
}

export type PeopleScene = ReturnType<typeof createPeopleScene>;
