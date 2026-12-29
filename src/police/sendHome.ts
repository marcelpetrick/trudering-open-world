// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-100: after a wrong answer the player stands at the start of the game, on foot. The vehicle is
 * taken off the map. It is whole again when it comes back.
 */
import type { CarPose } from "../car/session";
import { stepOut, type BodiesNow } from "../game/bodies";
import { START_MODE, type ModeState } from "../game/mode";
import type { Play } from "../game/play";
import type { Footing } from "../game/walkerPlace";
import { IDLE_PICNIC } from "../picnic/state";
import { POUND } from "./quiz";

type Spot = Pick<CarPose, "x" | "z">;

/** What the way home needs of the game. */
export interface HomeGame {
  readonly play: Play;
  readonly bodiesNow: BodiesNow;
  readonly footing: Pick<Footing, "isClear" | "canReach">;
  readonly camera: { readonly position: Spot };
  readonly placeWalker: (spot: Spot, heading: number) => void;
  readonly setMode: (mode: ModeState) => void;
}

export interface HomeOptions {
  readonly home: CarPose;
  /** The running errand ends as a failed one. */
  readonly failErrand: () => void;
  /** Out of the house that the player is in. */
  readonly leaveHouse: () => void;
  readonly leavePogo: () => void;
  /** Puts a whole vehicle at a pose, and draws it there. */
  readonly resetCar: (pose: CarPose) => void;
  readonly placeCar: (seconds: number) => void;
  /** What the ground and the streets show around a place. */
  readonly streets: {
    update(x: number, z: number): Promise<void> | undefined;
    settled(): Promise<unknown>;
  };
  readonly look: { settled(): Promise<unknown> } | undefined;
}

export interface WayHome {
  go(): void;
  /** Ends when the world around the camera is there. Ask after a picture from the new place. */
  settled(): Promise<void>;
}

export function createWayHome(game: HomeGame, options: HomeOptions): WayHome {
  const { play } = game;
  const { home, streets } = options;
  return {
    go() {
      // First: the start is the last stop of many errands, and nobody is carried to it.
      options.failErrand();
      options.leaveHouse();
      options.leavePogo();
      play.picnic = IDLE_PICNIC;
      play.chute = undefined;
      // Before the vehicle goes: it is the own one, not a borrowed bicycle (REQ-101).
      game.setMode(START_MODE);
      options.resetCar(POUND);
      options.placeCar(0);
      game.placeWalker(stepOut(home, game.bodiesNow, game.footing), home.heading);
      play.orbit = { ...play.orbit, yaw: home.heading, pitch: 0.35 };
    },
    async settled() {
      const { x, z } = game.camera.position;
      // The first answer can be that of the old place.
      await streets.update(x, z);
      await streets.update(x, z);
      await Promise.all([streets.settled(), options.look?.settled()]);
    },
  };
}
