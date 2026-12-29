// SPDX-License-Identifier: GPL-3.0-or-later
// Brings the maps into the game (REQ-062, REQ-063): the goal, the route to it, the minimap and the
// big map. The game calls `frame` once per drawn frame.
import type { WorldBounds } from "../game/worldArea";
import { createBackdrop } from "../map/backdrop";
import { createNavigator, type Guide, type Travel } from "../map/navigator";
import { carNetwork, footNetwork, type Spot } from "../map/network";
import type { MissionView } from "../missions/director";
import type { Place } from "../missions/places";
import type { RoadGraph } from "../npc/graph";
import type { MapRace } from "../race/desk";
import type { RoadData } from "../roads/format";
import { createStreetLookup, type StreetLine } from "../signs/streetLookup";
import { say } from "../text/language";
import { renderBigMap, type BigMapState } from "./bigMap";
import { streetTiles, type MapErrand, type MapPoint, type MapPose, type Minimap } from "./minimap";
import { distance, nameOf } from "./missionText";

export interface MapsOptions {
  readonly minimap: Pick<Minimap, "state" | "update">;
  /** The element that holds the dialog of the big map. */
  readonly container: HTMLElement;
  readonly bounds: WorldBounds;
  /** Moves a place to the nearest one in the world area. */
  readonly clamp: (x: number, z: number) => Spot;
  /** True inside a house; the player cannot get to a goal there, only near it. */
  readonly inHouse: (x: number, z: number) => boolean;
  readonly roads: Pick<RoadData, "tileSize" | "meshes">;
  /** The outlines of the houses. */
  readonly houses: readonly (readonly Spot[])[];
  readonly graph: Pick<RoadGraph, "lanes" | "walk">;
  readonly streets: readonly StreetLine[];
  readonly places: readonly Place[];
  readonly lights: readonly MapPoint[];
  /** REQ-063: the bus stops of the street data; the game does not pass them yet. */
  readonly stops?: readonly MapPoint[];
  /** REQ-105: the tank garage. */
  readonly garages?: readonly MapPoint[];
  readonly pixelRatio: () => number;
  /** REQ-072: the factor of the text size option. */
  readonly textScale?: () => number;
  /** Milliseconds. */
  readonly now: () => number;
  /** REQ-063: true when the player wants less motion; the game does not pass it yet. */
  readonly calm?: () => boolean;
}

export interface MapsFrame {
  readonly player: MapPose;
  /** The vehicle; undefined while it is impounded (REQ-100). */
  readonly car: MapPose | undefined;
  /** The police cars during a chase (REQ-061). */
  readonly police: readonly MapPoint[];
  readonly mission: MissionView | undefined;
  /** What the missions show on a map: the next stop, or the place where an errand waits. */
  readonly errand: MapErrand | undefined;
  /** REQ-099: the start lines, or the next gate while a race runs; undefined without races. */
  readonly race?: MapRace | undefined;
  readonly travel: Travel;
  /** The heading that is up on the minimap; undefined for north. */
  readonly up: number | undefined;
}

export interface MapsState extends BigMapState {
  readonly goal: Spot | undefined;
  /** True while the goal is the player's own one. */
  readonly own: boolean;
  /** The route to the goal; undefined until it is found. */
  readonly guide: Guide | undefined;
  readonly text: string;
}

export interface Maps {
  readonly dialog: HTMLDialogElement;
  readonly state: MapsState;
  frame(now: MapsFrame): void;
}

declare global {
  interface Window {
    /** Read-only view of the big map and the route for the end-to-end tests. */
    readonly __map?: MapsState;
  }
}

/** The player's own goal is reached within this distance (m); in a house, from the street. */
const ARRIVED = 15;
const ARRIVED_HOUSE = 45;
/** A street is reached in its last metres; the text then says "now". */
const NOW = 15;
const NEAR = 1000;

/** A length as a driver reads it: steps of 10 m, then of 100 m. */
function length(metres: number): string {
  return metres < NEAR - 5 ? `${Math.round(metres / 10) * 10} m` : distance(Math.max(metres, NEAR));
}

/** The line about the way, for example "Bakery: 1.2 km · next: Truderinger Straße in 300 m". */
export function wayText(name: string, guide: Guide | undefined): string {
  const { map } = say();
  if (!guide) return map.searching({ goal: name });
  const { next, metres } = guide;
  const way = map.way({ goal: name, length: length(metres) });
  if (!next) return way;
  const street =
    next.metres < NOW
      ? map.nextNow({ street: next.name })
      : map.nextIn({ street: next.name, length: length(next.metres) });
  return `${way} · ${street}`;
}

export function createMaps(options: MapsOptions): Maps {
  const { minimap, bounds, graph, now } = options;
  const nameAt = createStreetLookup(options.streets);
  const navigator = createNavigator({
    building: (travel) =>
      travel === "car" ? carNetwork(graph.lanes) : footNetwork(graph.lanes, graph.walk),
    nameAt: (x, z) => nameAt(x, z) ?? undefined,
    now,
  });
  let own: (Spot & { readonly reach: number }) | undefined;
  let running = false;
  let racing = false;
  let goal: Spot | undefined;
  let guide: Guide | undefined;
  let text = "";

  // The pictures of the big map take memory, so they are made when it opens for the first time.
  let backdrop: ReturnType<typeof createBackdrop> | undefined;
  const bigMap = renderBigMap(options.container, {
    ...{ bounds, streets: options.streets, places: options.places, lights: options.lights },
    ...{
      garages: options.garages ?? [],
      stops: options.stops ?? [],
      pixelRatio: options.pixelRatio,
      now,
    },
    calm: options.calm ?? (() => false),
    ...(options.textScale && { textScale: options.textScale }),
    backdrop: {
      draw(...view) {
        backdrop ??= createBackdrop({
          ...{ bounds, houses: options.houses, now },
          streets: streetTiles(options.roads.meshes),
          tileSize: options.roads.tileSize,
          canvas: () => options.container.ownerDocument.createElement("canvas"),
        });
        return backdrop.draw(...view);
      },
    },
    onChoose(place, reach) {
      if (racing) return say().map.raceFirst;
      if (running) return say().map.errandFirst;
      if (own && Math.hypot(own.x - place.x, own.z - place.z) <= reach) {
        own = undefined;
        return say().map.goalAway;
      }
      const { x, z } = options.clamp(place.x, place.z);
      own = { x, z, reach: options.inHouse(x, z) ? ARRIVED_HOUSE : ARRIVED };
      return say().map.goalSet;
    },
  });

  function describe(mission: MissionView | undefined, race: MapRace["round"]): string {
    const { map } = say();
    if (race) return race.text;
    if (!goal) return map.choose;
    const line = wayText(running && mission?.target ? nameOf(mission.target) : map.yourGoal, guide);
    return running && own ? `${line} · ${map.ownWaits}` : line;
  }

  return {
    dialog: bigMap.dialog,
    get state() {
      return { ...bigMap.state, goal, own: goal !== undefined && !running && !racing, guide, text };
    },
    frame({ player, car, police, mission, race, travel, up, ...now }) {
      const round = race?.round;
      racing = round !== undefined;
      const target = mission?.phase === "running" ? mission.target : undefined;
      running = target !== undefined;
      if (
        own &&
        !running &&
        !racing &&
        Math.hypot(own.x - player.x, own.z - player.z) <= own.reach
      ) {
        own = undefined;
      }
      goal = round?.goal ?? target ?? own;
      // Without a map on the page the route waits. A race has a way of its own.
      if (racing) guide = undefined;
      else if (minimap.state.shown || bigMap.dialog.open) {
        guide = navigator.update(player, goal, travel);
      }
      text = describe(mission, round);
      let { errand } = now;
      if (round) errand = { goal: round.goal, route: round.route, from: player, race: true };
      else if (goal) {
        // The missions have a way of their own; it shows until the shortest one is found.
        const route = guide ? guide.points : target && errand?.route;
        errand = { goal, route, from: guide?.at, own: !running };
      }
      const flags = race?.starts;
      minimap.update(player, car, police, errand, up, flags);
      const checkpoints = mission?.errand?.checkpoints;
      const end = checkpoints?.at(-1);
      const shown = mission?.phase === "running" || mission?.phase === "offered";
      bigMap.draw({
        ...{ player, car, police, errand, flags, text },
        ends:
          shown && !round && mission.errand && end
            ? { start: mission.errand.start, end }
            : undefined,
      });
    },
  };
}
