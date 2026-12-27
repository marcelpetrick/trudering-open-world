// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The vehicle of the player (REQ-058): its model, its paint (REQ-050) and its decal (REQ-083), and
 * another vehicle in its place. Only the model of now is in the scene. The others are built ahead in
 * small steps between the pictures (REQ-073).
 */
import { Group, type Object3D } from "three";
import { carAudioOptions } from "../audio/bridge";
import type { GameAudio } from "../audio/facade";
import type { BodiesNow } from "../game/bodies";
import { currentMode } from "../game/mode";
import type { Play } from "../game/play";
import {
  createVehicleChoice,
  stepAside,
  swapProblem,
  type VehicleProblem,
} from "../game/vehicleChoice";
import { RADIUS } from "../game/walker";
import { createCarPaint, type CarColour } from "../missions/paint";
import type { PoliceScene } from "../police/scene";
import { markMovers } from "../shadows";
import type { Breakables } from "../street/breakables";
import type { Breaks } from "./breakThrough";
import { createBuildAhead } from "./buildAhead";
import { isBlocked } from "./collision";
import { createDecalChoice } from "./decalChoice";
import type { CarPose, stepCarSession } from "./session";
import { redHatchback, VEHICLES, vehicleSpec, type VehicleId, type VehicleSpec } from "./spec";
import { keepDamage, settle } from "./swap";
import type { VehicleModel } from "./vehicleModel";

type Spot = Pick<CarPose, "x" | "z">;

export interface GarageOptions {
  /** Where the choices of the player are; undefined in the scenes of the tests, which have none. */
  readonly storage: (() => Pick<Storage, "getItem" | "setItem">) | undefined;
  readonly build: (id: VehicleId) => Generator<undefined, VehicleModel>;
  /** Builds the shaders of a model that is not in the scene yet. */
  readonly compile: (root: Object3D) => void;
  readonly audio: Pick<GameAudio, "vehicle">;
}

/** All vehicles with what the player chose for them. */
export function createGarage(options: GarageOptions) {
  const { storage, build, compile } = options;
  const paint = storage && createCarPaint(storage);
  const decals = storage && createDecalChoice(storage, () => paint?.current.id);
  const choice = storage && createVehicleChoice(storage);
  const group = new Group();
  const models = createBuildAhead(
    VEHICLES.map(({ id }) => id),
    build,
    ({ root }) => {
      markMovers(root);
      // The start compiles the first one with the rest of the scene.
      if (group.parent) compile(root);
    },
  );
  /** The one answer to which paint a vehicle has; undefined where nobody chooses one. */
  const carPaint: { readonly of: (vehicle: VehicleSpec) => CarColour | undefined } = {
    of: () => paint?.current,
  };

  function paintIt(model: VehicleModel) {
    const colour = carPaint.of(model.spec);
    if (colour) model.paint(colour.hex);
  }
  function decorate(model: VehicleModel) {
    if (decals) model.wear.decals.show(decals.of(model.spec.id));
  }
  /** Puts the model of a vehicle into the scene; the one before must be out. */
  function show({ id }: VehicleSpec) {
    const model = models.take(id);
    paintIt(model);
    decorate(model);
    group.add(model.root);
    options.audio.vehicle(carAudioOptions(model.spec));
    return model;
  }

  return {
    group,
    models,
    carPaint,
    /** The vehicle of the last visit. */
    first: show(choice?.current ?? redHatchback),
    /** The chosen vehicle in place of the old one; the next visit begins with it. */
    swap(before: VehicleModel, next: VehicleSpec) {
      choice?.set(next.id);
      group.remove(before.root);
      return show(next);
    },
    /** The paint shop (REQ-050). The red car in blue brings a decal of its own (CR-11). */
    colour(model: VehicleModel, id: string) {
      paint?.set(id);
      paintIt(model);
      decorate(model);
    },
    /** True when this vehicle would have white stripes in blue. */
    finish: ({ spec }: VehicleModel) => decals?.finish(spec.id) ?? false,
    decal(model: VehicleModel, id: string) {
      decals?.set(model.spec.id, id);
      decorate(model);
    },
  };
}
export type Garage = ReturnType<typeof createGarage>;

/** What a change needs of the game. */
export interface ChangeGame {
  readonly play: Play;
  readonly bodiesNow: BodiesNow;
  readonly placeWalker: (spot: Spot, heading: number) => void;
}

export interface ChangeOptions {
  readonly garage: Garage;
  readonly police: Pick<PoliceScene, "busy" | "patrol">;
  readonly breakables: Pick<Breakables, "grid" | "gives">;
  readonly breaking: { readonly breaks: Breaks };
  readonly canStand: (x: number, z: number) => boolean;
  readonly cancelCall: () => void;
  readonly resetCar: (pose: CarPose) => void;
  readonly applySession: (step: ReturnType<typeof stepCarSession>) => void;
  readonly placeCar: (seconds: number) => void;
}

/** REQ-058: a new vehicle in place of the old one. It says why it cannot be changed here. */
export function createVehicleChange(
  { play, bodiesNow, placeWalker }: ChangeGame,
  { garage, police, breakables, breaking, canStand, ...car }: ChangeOptions,
) {
  return (id: string): VehicleProblem | undefined => {
    const next = vehicleSpec(id);
    if (next === play.vehicle.spec) return undefined;
    car.cancelCall();
    if (police.busy) return "police";
    // On foot the player steps aside for a bigger vehicle, but not from a picnic or the pogo stick.
    const free = (x: number, z: number) =>
      play.picnic.phase === "idle" && !play.pogo && canStand(x, z);
    const walking = currentMode(play.mode) === "walk" && !play.chute;
    const aside = walking ? stepAside(play.walker, play.car, next, RADIUS, free) : play.walker;
    const problem = swapProblem(play.car, next, {
      wrecked: play.session.wreck !== undefined,
      // What the tank stands on breaks under its weight (breakUnder in breakThrough.ts).
      blocked: (spec) =>
        isBlocked(breakables.grid, play.car, spec, spec.crushes ? breakables.gives : undefined),
      others: bodiesNow({ without: ["vehicle", "parked", "people", "walker"] }),
      walkerFits: () => aside !== undefined,
    });
    if (problem) return problem;
    play.vehicle = garage.swap(play.vehicle, next);
    const { damage } = play.session;
    car.resetCar(play.car);
    if (police.patrol?.flashing) play.session = keepDamage(play.session, damage);
    car.applySession(settle(play.session, breakables.grid, next, breaking.breaks));
    car.placeCar(0);
    if (aside && aside !== play.walker) placeWalker(aside, play.walker.heading);
    play.chase = undefined;
    return undefined;
  };
}
