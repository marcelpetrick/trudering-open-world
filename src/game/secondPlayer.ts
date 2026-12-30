// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one more player at the same keyboard, made of the same functions as the first one in main.ts:
 * a person with their own keys, a figure, a vehicle, a view and a display. It loads with the mode that
 * needs it. What such a player does not have stays away: the airplane, the pogo stick, the picnic, the
 * houses, the called car, the errands and the menu.
 */
import type { Group, PerspectiveCamera, Scene } from "three";
import { carAudioOptions } from "../audio/bridge";
import { createGameAudio, type GameAudio } from "../audio/facade";
import type { VehicleModel } from "../car/vehicleModel";
import { poseCharacter } from "../character";
import { buildBody } from "../character/body";
import { PALETTE, rgb, shade } from "../character/cloth";
import type { Views } from "../views/list";
import { NO_PASTIMES } from "../players/noPastimes";
import { createOnFoot } from "../players/onFoot";
import { mayTake } from "../players/owner";
import { createPerson, createSeats, openFigure, refusalOf, type Person } from "../players/open";
import type { createPlayerList } from "../players/player";
import type { Gauges } from "../ui/gauges";
import { createBodies, type Body, type BodySources } from "./bodies";
import { createDriving, type Driving, type DrivingGame, type DrivingOptions } from "./driving";
import type { Frame } from "./frame";
import type { CarPose, ModeState } from "./mode";
import { othersOf } from "./others";
import type { Play } from "./play";
import type { Rider } from "./borrowBike";
import {
  createTakeCar,
  type LeftCars,
  type TakeCar,
  type TakeGame,
  type TakeOptions,
} from "./takeCar";
import type { Vehicles } from "./vehicles";
import type { Footing, WalkerPlaces } from "./walkerPlace";
import { IDLE_PICNIC } from "../picnic/state";

/** What the vehicles of all players share. */
type StreetParts = Omit<
  DrivingOptions,
  | ("who" | "id" | "call" | "jumpNotice" | "notes" | "setFov" | "placeCamera" | "canStand")
  | ("observe" | "showKeys" | "stepErrands")
> &
  Pick<TakeOptions, "breakables" | "streetLife" | "police">;

/** What main.ts hands over for the players after the first. */
export interface Crew {
  /** The object that the parts of the game share; what belongs to the first player is replaced here. */
  readonly host: Omit<DrivingGame & TakeGame, "audio"> & {
    readonly footing: Pick<Footing, "canReach">;
    readonly audio: GameAudio;
  };
  readonly streetParts: StreetParts;
  readonly bodies: Omit<BodySources, "vehicle" | "walker" | "picnic" | "others"> & {
    others: (me: Pick<Person, "play">) => readonly Body[];
  };
  readonly ground: Omit<WalkerPlaces, "vehicle" | "bodiesNow" | "observe">;
  readonly makeOfMenu: TakeOptions["makeOfMenu"];
  readonly players: ReturnType<typeof createPlayerList>;
  readonly views: Pick<Views, "join" | "all">;
  readonly vehicles: Pick<Vehicles, "join" | "meet">;
  /** The first player: the race puts them into a vehicle, and onto the grid. */
  readonly first: {
    readonly person: Person;
    readonly driving: Pick<Driving, "place" | "reset">;
    readonly setMode: (mode: ModeState) => void;
    readonly taking: Pick<TakeCar, "offers">;
  };
  /** The vehicles of the players are in it. */
  readonly garage: Group;
  readonly left: LeftCars;
  /** It is night in the city (REQ-075). */
  readonly night: () => boolean;
}

export interface SecondOptions {
  readonly id: number;
  /** Whole and painted, where it stands (src/car/ownModels.ts). */
  readonly vehicle: VehicleModel;
  readonly pose: CarPose;
  readonly gauges: Gauges;
  readonly scene: Scene;
  /** Who can ride a bicycle: this player too, from now on. */
  readonly riders: Rider[];
  /** The box of their display. */
  readonly page: HTMLElement;
  /** What the view of a mode does for them in each step and in each picture. */
  readonly frame: Pick<Frame, "own">;
}

const nothing = () => undefined;
/** Blue, as the vehicle and the half of the picture. */
const JACKET = rgb(0x1f57c8);
const blueJacket = () =>
  buildBody({
    ...{ colours: { ...PALETTE, jacket: JACKET, rib: shade(JACKET, 0.75) } },
    ...{ detail: 1, extras: nothing },
  });

/** The camera of a view looks at a place. */
const placer =
  (camera: PerspectiveCamera): DrivingOptions["placeCamera"] =>
  ({ eye, target }) => {
    camera.position.set(eye.x, eye.y, eye.z);
    camera.lookAt(target.x, target.y, target.z);
  };

/**
 * TASK T12: the engine and the tyres of this player have no sound yet. What sounds once does: a crash,
 * broken glass, a step. The loops belong to the first player, so nothing here may touch them.
 */
export function onceOnly(audio: () => GameAudio): GameAudio {
  // It is muted for good, so it never starts.
  const silent = createGameAudio(nothing as never, true);
  return {
    ...silent,
    impact: (...sound) => {
      audio().impact(...sound);
    },
    footstep: (...sound) => {
      audio().footstep(...sound);
    },
    wheelThump: (...sound) => {
      audio().wheelThump(...sound);
    },
    crash: (...sound) => {
      audio().crash(...sound);
    },
  };
}

const AT_WHEEL: ModeState = { ground: "car", flying: false };

/** Puts the first player into another vehicle, which stands in the city already. */
export function seatFirst(
  { first: { person, driving, setMode }, host }: Pick<Crew, "first" | "host">,
  made: Required<Pick<Play, "vehicle" | "session" | "keeps">>,
) {
  const { play } = person;
  play.vehicle.root.removeFromParent();
  Object.assign(play, made);
  host.audio.vehicle(carAudioOptions(made.vehicle.spec));
  setMode(AT_WHEEL);
  driving.place(0);
  play.chase = undefined;
}

export function createSecondPlayer(crew: Crew, options: SecondOptions) {
  const { host, streetParts, ground, players, views, vehicles } = crew;
  const { police } = streetParts;
  const { canReach } = host.footing;
  const { id, vehicle, pose } = options;
  // With two players it counts who the others are, and whose vehicle it is.
  crew.bodies.others = (me) => othersOf(players.all, me);
  crew.left.mayTake = (vehicle, who) => mayTake(players.all, vehicle, who);
  const person: Person = createPerson({
    ...{ id, spot: pose, vehicle, pose, gauges: options.gauges, notes: { show: nothing } },
    places: {
      ...ground,
      bodiesNow: createBodies({
        ...{ ...crew.bodies, picnic: () => IDLE_PICNIC, walker: () => play.walker },
        vehicle: () => ({ car: play.car, spec: play.vehicle.spec }),
        others: () => crew.bodies.others(person),
      }),
    },
    ...{ inside: () => false, called: () => false },
    held: () => police.of(person).holds,
  });
  const { play } = person;
  play.keeps = vehicle;
  const audio = onceOnly(() => host.audio);
  const figure = openFigure(person, { scene: options.scene, audio }, blueJacket());
  const { character } = figure;
  /** The game as this player meets it. */
  const own = {
    ...host,
    ...{ who: person, play, audio, player: person.place, placeWalker: person.placeWalker },
    setMode: (mode: ModeState) => {
      seats.set(mode);
    },
  };
  const view = views.join({ player: person, page: options.page });
  const look = {
    setFov: (fov: number) => {
      view.setFov(fov);
    },
    ...{ placeCamera: placer(view.camera), stepErrands: nothing },
  };
  const driving = createDriving(own, {
    ...{ ...streetParts, ...look, who: person, id, notes: person.notes },
    ...{ jumpNotice: { land: nothing }, observe: undefined, showKeys: nothing },
    call: { cancel: nothing, step: nothing, drives: () => false },
    canStand: (x, z) => canReach(play.car)(x, z),
  });
  const taking = createTakeCar(own, {
    ...{ ...streetParts, who: person, makeOfMenu: crew.makeOfMenu, on: true, group: crew.garage },
    ...{ players: players.all, left: crew.left },
    ...{ porch: nothing, cancelCall: nothing },
    placeCar: () => {
      driving.place(0);
    },
    getIn: () => {
      seats.set(AT_WHEEL);
    },
  });
  const seats = createSeats(person, host, {
    ...{ figure, taking, pastimes: NO_PASTIMES, showControls: nothing },
    refuses: refusalOf(person, { police, door: nothing }),
  });
  const walking = createOnFoot(
    person,
    { audio, world: host.world, police },
    { ...look, pastimes: NO_PASTIMES, porch: undefined, rules: () => ({ seats: new Set() }) },
  );
  // E of the first player goes the same way (main.ts).
  person.actions.give("use", {
    press: () => {
      play.race?.press();
    },
  });
  vehicles.join(driving);
  options.frame.own(person, {
    step: {
      ...{ input: walking.read, nearDoor: walking.nearDoor },
      solids: ({ steps }) => {
        taking.step(steps);
      },
      ...{ boost: true, car: driving.move, walker: walking.walk, sounds: driving.sound },
      ...{ chase: driving.chase, sun: true },
      figure: () => {
        figure.stand();
      },
    },
    picture: {
      pose: ({ view }) => {
        if (view === "car" && play.vehicle.mount) play.vehicle.mount(character);
        else poseCharacter(character, person.walkerFrame.pose);
      },
      ...{ shake: true, mode: true, people: true, streetView: true, bikes: true, contact: true },
      ...{ world: true, steady: true },
    },
  });
  players.join(person);
  options.riders.push({
    ...{ player: person, taking, strolls: () => walking.strolls },
    getOff() {
      if (play.mode.ground === "car") seats.use();
    },
  });
  seats.set(AT_WHEEL);
  driving.place(0);
  return { person, figure, driving, seats, taking, view };
}
export type SecondPlayer = ReturnType<typeof createSecondPlayer>;
