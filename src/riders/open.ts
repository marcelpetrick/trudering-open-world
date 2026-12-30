// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The guests of the bus in the game (REQ-090): what crew.ts decides goes to the layer of the people,
 * to the doors and seats of the bus and to the notes of the driver. It loads with the first bus
 * (scene.ts).
 */
import type { VehicleModel } from "../car/vehicleModel";
import type { BodyKind } from "../game/bodies";
import type { Game } from "../game/features";
import type { Moment } from "../game/frame";
import type { RoadGraph } from "../npc/graph";
import { coloursOf } from "../npc/palette";
import type { People } from "../npc/scene";
import { soloPlayer } from "../players/player";
import { createRoads } from "../police/route";
import { clearOfWalls } from "../police/space";
import type { RoadSurface } from "../roads/height";
import { say } from "../text/language";
import { createCrew, type CrewView } from "./crew";
import { createHints, type Hint } from "./hints";
import { createStops } from "./stops";

export type RidersGame = Pick<
  Game,
  "players" | "police" | "canSee" | "bodiesNow" | "grid" | "calm" | "people" | "lanes" | "street"
>;

/** The groups at the stops follow from it alone, so the crowd in the streets stays the same. */
const SEED = 1;
/**
 * The search for the places takes this share of the time of a picture, within these limits (ms,
 * REQ-073): 2 ms at 60 pictures in a second, and more where they come slowly.
 */
const SEARCH = { share: 0.1, least: 2, most: 10 } as const;
/** What drives over people, and the cars on their lanes. The parked cars are in the grid. */
const THREATS: readonly BodyKind[] = ["traffic", "parked", "people", "walker", "picnic"];
const TRAFFIC: readonly BodyKind[] = [
  ...(["wrecks", "vehicle", "parked", "police", "people", "walker", "picnic"] as const),
];

/** The words of a hint, said again when the language changes. */
function wordsOf(hint: Hint): () => string {
  switch (hint.kind) {
    case "stop":
      return () => say().bus.stop;
    case "doors":
      return () => say().bus.doors;
    case "riders":
      return () => say().bus.riders(hint);
    case "next":
      return () => say().bus.next[hint.way](hint);
  }
}

export interface RidersOptions {
  readonly surfaceAt: (x: number, z: number) => RoadSurface;
  /** A number that nobody in the streets has, also after a restart. */
  readonly newId: () => number;
  /** The clock of the processor (ms). */
  readonly clock?: () => number;
}

export function openRiders(
  game: RidersGame,
  { surfaceAt, newId, clock = () => performance.now() }: RidersOptions,
) {
  const player = soloPlayer(game);
  const { play } = player;
  const graph = game.lanes as RoadGraph;
  const { x, z } = player.place();
  const crew = createCrew({
    ...{ graph, surfaceAt, newId, seed: SEED, start: { x, z } },
    free: (x, z, half) =>
      clearOfWalls(game.grid(), { x, z, heading: 0 }, 0, { long: half, wide: half }),
    stops: createStops(game.street.busStops, createRoads(graph), graph.lanes),
  });
  const hints = createHints();
  let layer: People | undefined;
  /** The bus that shows the guests, and who sits in it as shown. */
  let model: VehicleModel | undefined;
  let shown = "";
  /** The bus of the last step. */
  let known: VehicleModel | undefined;

  const busNow = () => (play.vehicle.spec.id === "bus" ? play.vehicle : undefined);

  function empty() {
    model?.riders?.([]);
    model?.doors?.(0, 0);
    model = undefined;
    shown = "";
  }
  /** The garage keeps the models: a bus that is not the vehicle of now has nobody in it. */
  function show() {
    if (known !== model) empty();
    model = known;
    const { doors, inUse } = crew.state;
    // With less motion a door is open or shut.
    const share = game.calm() ? Math.ceil(doors) : doors;
    model?.doors?.(inUse[0] ? share : 0, inUse[1] ? share : 0);
    const seats = crew.seats.map((rider) => rider?.id).join();
    if (seats === shown) return;
    shown = seats;
    model?.riders?.(crew.seats.map((rider) => rider && coloursOf(rider.look)));
  }

  function viewNow(): Omit<CrewView, "adopt"> {
    const { car, session } = play;
    const { x, z, heading, speed } = car;
    return {
      bus: busNow() && { x, z, heading, speed },
      driven:
        player.seat() === "bus" &&
        !player.held() &&
        !game.police.of(player).busy &&
        session.wreck === undefined,
      fire: session.wreck === undefined ? undefined : { x, z },
      player: player.place(),
      canSee: game.canSee,
      threats: game.bodiesNow({ without: THREATS }),
      traffic: game.bodiesNow({ without: TRAFFIC }),
    };
  }

  function step({ steps, seconds }: Pick<Moment, "steps" | "seconds">) {
    const people = game.people();
    if (!people) {
      // Without the people in the streets there are no guests.
      crew.reset();
      show();
      return;
    }
    const time = Math.max(SEARCH.least, Math.min(SEARCH.most, seconds * 1000 * SEARCH.share));
    const end = clock() + time;
    crew.think(() => clock() < end);
    const view: CrewView = {
      ...viewNow(),
      adopt: (guest, edge, t, forward) => people.adopt(guest, edge, t, forward),
    };
    for (let i = 0; i < steps; i++) {
      // From one bus to another there is none for a step: the guests get out and do not come along.
      const isOther = known !== undefined && busNow() !== known;
      known = isOther ? undefined : busNow();
      const now: CrewView = isOther ? { ...view, bus: undefined, driven: false } : view;
      const events = crew.step(now);
      const { stage, here, wanted, aboard } = crew.state;
      const hint = hints.step({
        ...{ bus: now.bus, driven: now.driven, stage, here, wanted, events },
        ...{ riders: aboard.length, next: (from) => crew.nextStop(from) },
      });
      if (hint) player.notes.show("bus", wordsOf(hint));
    }
    show();
  }

  return {
    /** One picture with its steps, after the vehicle has moved. */
    step,
    /** The people of the streets are there, or new ones after an error: the bus is empty then. */
    hang(next: People) {
      if (layer) {
        layer.host(undefined);
        crew.reset();
        show();
      }
      layer = next;
      next.host(crew.guests);
    },
    close() {
      layer?.host(undefined);
      empty();
    },
    /** For the browser tests. */
    get state() {
      const { stage, stop, doors, aboard } = crew.state;
      return {
        ...{ ready: crew.ready, stage, stop, doors, aboard: aboard.map(({ id }) => id) },
        ...{ waiting: crew.waiting, adopted: crew.adopted },
        guests: crew.guests().map(({ id, x, z }) => ({ id, x, z })),
      };
    },
  };
}
export type Riders = ReturnType<typeof openRiders>;
