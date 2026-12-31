// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: the bicycles that nobody rides: where each one stands or lies, and which of them are solid.
 * There are more than a thousand, so only those near a player or near the own vehicle of a player are
 * in the grid. borrowBike.ts says who rides one and when one goes home.
 */
import type { CarBox } from "../cars/collision";
import type { Player } from "../players/player";
import type { Breakables } from "../street/breakables";
import { sphereAt, standingMatrix, type DrawnBike } from "../street/bikeMesh";
import { BIKE, type BikePlace } from "../street/bikes";
import { createCells, type Spot } from "../street/cells";
import type { CarPose } from "./mode";

export interface Bike extends DrawnBike {
  hex: number;
  readonly name: string;
  readonly home: BikePlace;
  at: CarPose;
  /** Its body at `at`. */
  box: CarBox;
  down: boolean;
  /** Since when it stands or lies there (s of the game). */
  since: number;
  /** Takes it out of the way; undefined while it is not solid. */
  clear: (() => void) | undefined;
}

/**
 * Only bicycles so near (m) to a place that counts are solid; they are chosen again after so many
 * metres. A speed check opens up to 250 m away (police/checks), and its patrol car stands 14 m farther
 * on: it needs to know what is there.
 */
export const SOLID = { reach: 285, again: 20 } as const;
/** A square of the list of all bicycles (m). */
const CELL = 16;

export const boxAt = ({ x, z, heading }: CarPose): CarBox => ({
  ...{ x, z, heading, height: BIKE.height },
  ...{ halfLength: BIKE.length / 2, halfWidth: BIKE.width / 2 },
});

/** One of the spots is so near that the bicycles round it are those round this place, too. */
const isNear = (spots: readonly Spot[], { x, z }: Spot) =>
  spots.some((spot) => Math.hypot(x - spot.x, z - spot.z) < SOLID.again);

export interface StandingOptions {
  readonly bikes: readonly Bike[];
  /** Live: a player may join later (REQ-104). */
  readonly players: readonly Pick<Player, "place" | "play">[];
  readonly breakables: Pick<Breakables, "standBike">;
  readonly groundAt: (x: number, z: number) => number;
  /** The clock of the game (s). */
  readonly now: () => number;
  /** This one looks different now, or is somewhere else. */
  readonly changed: (bike: Bike) => void;
}

export function createStandingBikes(options: StandingOptions) {
  const { bikes, players, breakables, groundAt, now, changed } = options;
  /** All that nobody rides, by their places. */
  const list = createCells<Bike>(CELL);
  for (const bike of bikes) list.add(bike, bike.at);
  /** Those in the grid, each once. */
  const solid = new Set<Bike>();
  /** Those away from their places, the oldest first. */
  let moved: readonly Bike[] = [];
  /** The places round which it last looked for bicycles. */
  let looked: Spot[] = [];

  function draw(bike: Bike) {
    bike.center.copy(sphereAt(bike.matrix).center);
    changed(bike);
  }
  /** A bicycle in the street is solid for everybody, and falls when something hits it. */
  function makeSolid(bike: Bike) {
    const own = bike.matrix.clone();
    bike.clear = breakables.standBike(
      bike.box,
      bike.name,
      (pose) => {
        if (!bike.down) moved = [...moved.filter((one) => one !== bike), bike];
        Object.assign(bike, { down: true, since: now() });
        bike.matrix.multiplyMatrices(pose, own);
        draw(bike);
      },
      bike.at !== bike.home,
    );
    solid.add(bike);
  }
  function takeOut(bike: Bike) {
    bike.clear?.();
    bike.clear = undefined;
    solid.delete(bike);
  }
  /** It stands here from now on. */
  function stand(bike: Bike, at: CarPose) {
    list.remove(bike, bike.at);
    Object.assign(bike, { at, box: boxAt(at), gone: false, down: false, since: now() });
    list.add(bike, at);
    standingMatrix(at, groundAt, bike.matrix);
    makeSolid(bike);
    draw(bike);
  }

  return {
    /** Those that are at most so far (m) from a place. */
    near: (spot: Spot, reach: number) => list.near(spot, reach),
    /** Those away from their places, the oldest first. */
    get moved() {
      return moved;
    },
    /**
     * The solid ones are those round the players and round their own vehicles, those that were left
     * somewhere, and those that lie. So the police, the traffic and everybody else who asks what is in
     * the way never get them all. The own vehicle counts because the player may change it from far
     * away (REQ-058): the new one must not stand in a bicycle. Call it in each step.
     */
    surround() {
      const places = players.flatMap((player) => {
        const { parked, session } = player.play;
        return [player.place(), (parked ?? session).car];
      });
      const same = places.every((place) => isNear(looked, place));
      if (same && looked.every((spot) => isNear(places, spot))) return;
      looked = [];
      // Who sits in the own vehicle or stands beside it needs one look, not two.
      for (const place of places)
        if (!isNear(looked, place)) looked.push({ x: place.x, z: place.z });
      const near = new Set(looked.flatMap((place) => list.near(place, SOLID.reach)));
      for (const bike of solid)
        if (!near.has(bike) && !bike.down && bike.at === bike.home) takeOut(bike);
      for (const bike of near) if (!solid.has(bike)) makeSolid(bike);
    },
    /** Somebody rides it: it stands nowhere. */
    lend(bike: Bike) {
      takeOut(bike);
      list.remove(bike, bike.at);
      bike.gone = true;
      moved = moved.filter((one) => one !== bike);
      draw(bike);
    },
    /** Its rider has left it here; without a pose it stands at its own place again. */
    leave(bike: Bike, pose: CarPose | undefined) {
      stand(bike, pose ?? bike.home);
      if (pose) moved = [...moved, bike];
    },
    /** One that was left or knocked over stands at its own place again. */
    goHome(bike: Bike) {
      takeOut(bike);
      moved = moved.filter((one) => one !== bike);
      stand(bike, bike.home);
    },
    /** Takes all of them out of the way. */
    clear() {
      for (const bike of solid) takeOut(bike);
    },
  };
}
