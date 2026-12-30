// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: makes a player: their state, their keys and their place, their figure, and the way from one
 * seat to another. Each function takes or gives one player, so a second one is a second call.
 */
import type { BufferGeometry, Scene } from "three";
import { soundMode } from "../audio/bridge";
import type { GameAudio } from "../audio/facade";
import { newCarSession } from "../car/session";
import type { VehicleModel } from "../car/vehicleModel";
import { createCharacter } from "../character";
import { createActions, type LiveActions } from "../game/actions";
import {
  canEnterCar,
  currentMode,
  exitPlacement,
  pressUse,
  START_MODE,
  type CarPose,
  type ModeState,
} from "../game/mode";
import { createPlay, figureOut, seatOf, type Play } from "../game/play";
import { playerPlace } from "../game/playerPlace";
import type { TakeCar } from "../game/takeCar";
import { blendWalker, RADIUS, spawnWalker } from "../game/walker";
import {
  createWalkerWorld,
  standWalker,
  type Footing,
  type WalkerPlaces,
} from "../game/walkerPlace";
import type { OpenHouse, Porch } from "../inside/porch";
import { endPicnic, IDLE_PICNIC } from "../picnic/state";
import type { PogoFrame } from "../pogo/physics";
import type { PoliceCase } from "../police/scene";
import { markMovers } from "../shadows";
import type { Pastimes } from "./pastimes";
import type { Player } from "./player";

export interface PersonOptions extends Pick<Player, "id" | "notes" | "gauges"> {
  /** Where they stand at the start, and which way they look. */
  readonly spot: CarPose;
  /** Their vehicle, and where it stands. */
  readonly vehicle: VehicleModel;
  readonly pose: CarPose;
  readonly places: Omit<WalkerPlaces, "vehicle">;
  /** They are in a house (REQ-065). */
  readonly inside: () => boolean;
  /** The police hold them. */
  readonly held: () => boolean;
  /** Their called car is on its way. */
  readonly called: () => boolean;
}

export function createPerson({ spot, places, vehicle, pose, inside, ...own }: PersonOptions) {
  const walkerWorld = createWalkerWorld({
    ...places,
    vehicle: () => ({ car: play.car, spec: play.vehicle.spec }),
  });
  const { x, z, heading } = spot;
  const newcomer = spawnWalker(x, z, heading, walkerWorld);
  const play = createPlay({
    ...{ session: newCarSession(pose), vehicle, mode: START_MODE },
    ...{ walker: newcomer, previousWalker: newcomer, picnic: IDLE_PICNIC },
    orbit: { yaw: heading, pitch: 0.35, distance: 6 },
    ...{ pogo: undefined, previousPogo: undefined, chute: undefined, flight: undefined },
    chase: undefined,
  });
  /** Where the figure is drawn, between two steps. */
  const walkerFrame = blendWalker(play.walker, play.walker, 0);
  /** The same for their pogo stick (REQ-047). */
  const pogoFrame: PogoFrame = { x: 0, y: 0, z: 0, heading: 0, spring: 0 };

  const place = () =>
    playerPlace({
      ground: play.mode.ground,
      walker: play.walker,
      car: play.car,
      pogo: play.pogo,
      seated: play.picnic.phase === "sitting",
      inside: inside(),
      plane: play.flight?.plane,
      // Thrown back from the edge of the map the figure is as far from everybody (REQ-102).
      chute: play.chute ?? play.toss?.figure,
      groundAt: places.heightAt,
    });
  const seat = () => seatOf(place().state, play.vehicle.spec.id);
  const player = {
    ...{ ...own, play, place, seat, walkerWorld, walkerFrame, pogoFrame },
    actions: createActions({ seat, held: own.held }) satisfies LiveActions,
    /** Where they are as drawn between two steps, for the sun, the traffic area and the map. */
    drawn: () => play.flight?.pose ?? (place().state === "car" ? play.car : walkerFrame),
    placeWalker: (at: { readonly x: number; readonly z: number }, turned: number, y?: number) => {
      play.walker = play.previousWalker = standWalker(at, turned, walkerWorld, walkerFrame, y);
    },
  };
  return player satisfies Player;
}
/** A player with what only the parts that belong to them need: how they walk and where they are drawn. */
export type Person = ReturnType<typeof createPerson>;

/** The player or their vehicle flies back from the edge of the map (REQ-102). */
export const isThrown = ({ toss }: Pick<Play, "toss">) =>
  toss?.vehicle !== undefined || toss?.figure !== undefined;

/** The figure of a player in the scene. */
export function openFigure(
  { play, place, walkerFrame }: Pick<Person, "play" | "place" | "walkerFrame">,
  game: { readonly scene: Pick<Scene, "add">; readonly audio: Pick<GameAudio, "setMode"> },
  /** Their own clothes; without it those of the first player. */
  body?: BufferGeometry,
) {
  const character = createCharacter(body);
  const { group } = character;
  markMovers(group);
  game.scene.add(group);
  return {
    character,
    /** The engine runs, and the figure shows, as the seat of the player asks for. */
    show() {
      game.audio.setMode(soundMode(place(), play.vehicle.spec));
      group.visible = figureOut(play);
    },
    /** Puts it where the walker is drawn. */
    stand() {
      group.position.set(walkerFrame.x, walkerFrame.y, walkerFrame.z);
      group.rotation.set(0, walkerFrame.heading, 0);
    },
  };
}
export type Figure = ReturnType<typeof openFigure>;

/** The police as one player meets them. */
export interface Law<Asked extends keyof PoliceCase> {
  of(who: Pick<Player, "play">): Pick<PoliceCase, Asked>;
}

/**
 * Tells whether a player can begin nothing else now: the police are busy with them, they are in the
 * air, or they go through a door. A door answers with a note of its own.
 */
export function refusalOf(
  player: Pick<Player, "play">,
  game: {
    readonly police: Law<"busy">;
    readonly door: () => Pick<Porch<OpenHouse>, "refuse"> | undefined;
  },
) {
  const { play } = player;
  const police = game.police.of(player);
  return () =>
    police.busy || play.chute !== undefined || isThrown(play) || game.door()?.refuse() === true;
}

export interface SeatOptions {
  readonly figure: Pick<Figure, "show">;
  readonly pastimes: Pick<Pastimes, "show" | "stand" | "leavePogo">;
  /** The cars of the street that they take (REQ-098). */
  readonly taking: Pick<TakeCar, "giveBack" | "press" | "offers" | "text">;
  readonly refuses: () => boolean;
  /** The buttons and the key help of the new seat. */
  readonly showControls: () => void;
}

/** How a player gets into their vehicle and out of it, and what follows from a new seat. */
export function createSeats(
  { play, actions, placeWalker }: Pick<Person, "play" | "actions" | "placeWalker">,
  { footing }: { readonly footing: Pick<Footing, "canReach"> },
  { figure, pastimes, taking, refuses, showControls }: SeatOptions,
) {
  function set(next: ModeState) {
    // On foot and in the air the vehicle of the player is the own one again (REQ-101).
    if (next.ground === "walk") taking.giveBack();
    const same = next === play.mode;
    play.mode = next;
    showControls();
    if (same) return;
    const view = currentMode(play.mode);
    if (view !== "walk") play.picnic = endPicnic(play.picnic);
    pastimes.show(view);
    figure.show();
    play.chase = undefined;
  }

  // F or Enter: get in within 4 m of the car; get out beside the driver door. A moving car
  // then brakes to a stop by itself (see the walk branch of the frame loop).
  function use() {
    if (refuses()) return;
    if (play.mode.ground === "walk") {
      if (taking.press()) return;
      // A wreck cannot be driven. Getting in leaves the pogo stick behind (REQ-047).
      const next = pressUse(
        play.mode,
        canEnterCar(play.walker, play.car, play.vehicle.spec) && play.session.wreck === undefined,
        false,
      );
      if (next !== play.mode) {
        pastimes.stand();
        pastimes.leavePogo();
      }
      set(next);
      return;
    }
    const spot = play.car.flight
      ? undefined
      : exitPlacement(play.car, RADIUS, footing.canReach(play.car), play.vehicle.spec);
    const next = pressUse(play.mode, false, spot !== undefined);
    if (spot && next !== play.mode) {
      placeWalker(spot, play.car.heading);
      play.orbit = { ...play.orbit, yaw: play.car.heading };
    }
    set(next);
  }
  actions.give("enter", {
    press: use,
    button: (button) => button !== "enterCar" || play.session.wreck === undefined || taking.offers,
    text: (button) => (button === "enterCar" ? taking.text : undefined),
  });
  return { set, use };
}
