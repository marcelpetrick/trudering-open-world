// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The vehicle of the player (REQ-058): its model, its paint (REQ-050) and its decal (REQ-083), and
 * another vehicle in its place. Only the model of now is in the scene. The others are built ahead in
 * small steps between the pictures (REQ-073). All but the red car load late (lateVehicles.ts).
 */
import { Group, type Object3D } from "three";
import { carAudioOptions } from "../audio/bridge";
import type { GameAudio } from "../audio/facade";
import type { BodiesNow } from "../game/bodies";
import { currentMode } from "../game/mode";
import type { LateParking } from "../game/lateParking";
import type { Play } from "../game/play";
import {
  createVehicleChoice,
  stepAside,
  swapProblem,
  type VehicleAnswer,
  type VehicleProblem,
} from "../game/vehicleChoice";
import { RADIUS } from "../game/walker";
import type { Parts } from "../guard/parts";
import type { Steps } from "../guard/steps";
import { colourOf, createCarPaint, FIRST_COLOUR, type CarColour } from "../missions/paint";
import type { PoliceCase } from "../police/scene";
import type { Rules } from "../modes/rules";
import { markMovers } from "../shadows";
import type { Breakables } from "../street/breakables";
import type { Breaks } from "./breakThrough";
import { createBuildAhead } from "./buildAhead";
import { isBlocked } from "./collision";
import type { DamageState } from "./damage";
import { createDecalChoice } from "./decalChoice";
import { createLateVehicles, type LateOptions } from "./lateVehicles";
import type { CarPose, stepCarSession } from "./session";
import { redHatchback, vehicleSpec, type VehicleId, type VehicleSpec } from "./spec";
import { START_VEHICLES } from "./startVehicles";
import { keepDamage, settle } from "./swap";
import type { VehicleModel } from "./vehicleModel";

type Spot = Pick<CarPose, "x" | "z">;

/** So long the start waits for the late vehicle of the last visit (ms); then the red car comes. */
export const STORED_WAIT = 8000;

export interface GarageOptions {
  /** Where the choices of the player are; undefined in the scenes of the tests, which have none. */
  readonly storage: (() => Pick<Storage, "getItem" | "setItem">) | undefined;
  readonly build: (id: VehicleId) => Generator<undefined, VehicleModel>;
  /** Builds the shaders of a model that is not in the scene yet, and answers when they are there. */
  readonly compile: (root: Object3D) => Promise<unknown>;
  readonly audio: Pick<GameAudio, "vehicle" | "ride">;
  readonly late: LateOptions;
}

/** All vehicles with what the player chose for them. A late one of the last visit loads first. */
export async function createGarage(options: GarageOptions) {
  const { storage, build, compile } = options;
  const paint = storage && createCarPaint(storage);
  const decals = storage && createDecalChoice(storage, () => paint?.current?.id);
  const choice = storage && createVehicleChoice(storage);
  const group = new Group();
  async function finish({ root }: VehicleModel) {
    markMovers(root);
    // The start compiles the first one with the rest of the scene.
    if (group.parent) await compile(root);
  }
  /** How to build a vehicle whose code came later than the start. */
  const builds = new Map<VehicleId, () => Steps<VehicleModel>>();
  const models = createBuildAhead(
    START_VEHICLES,
    (id) => builds.get(id)?.() ?? build(id),
    (model) => void finish(model),
  );
  let whenLost: (id: VehicleId) => void = () => undefined;
  const late = createLateVehicles(options.late, {
    came(id, make) {
      builds.set(id, make);
      models.add(id);
    },
    async finished(id, model) {
      await finish(model);
      models.put(id, model);
    },
    // The sound of now: after an error the guard makes a new one.
    sound: (sound) => {
      options.audio.ride(sound);
    },
    lost: (id) => {
      whenLost(id);
    },
  });
  late.soon();
  /**
   * The one answer to which paint a vehicle has: the choice of the player, else the first paint of
   * the vehicle. Undefined where nobody chooses one.
   */
  const carPaint: { readonly of: (vehicle: VehicleSpec) => CarColour | undefined } = {
    of: ({ colour }) => paint && (paint.current ?? colourOf(colour) ?? FIRST_COLOUR),
  };

  function paintIt(model: VehicleModel) {
    const colour = carPaint.of(model.spec);
    if (colour) model.paint(colour.hex);
  }
  function decorate(model: VehicleModel) {
    // A car of the street shows no decals (taken.ts).
    if (decals && model.spec.taken === undefined) model.wear.decals.show(decals.of(model.spec.id));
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
  const ready = ({ id }: VehicleSpec) => late.of(id)?.ready ?? true;
  /** Loads a late vehicle for the player, who waits for it; false when it did not come. */
  const load = ({ id }: VehicleSpec) => late.of(id)?.get(true) ?? Promise.resolve(true);

  const stored = choice?.current ?? redHatchback;
  // One that does not load now stays the choice for the next visit. The game waits for no file for
  // ever (REQ-080).
  const waited = new Promise<boolean>((go) => setTimeout(go, STORED_WAIT, false));
  const first = show((await Promise.race([load(stored), waited])) ? stored : redHatchback);

  function clear(model: VehicleModel) {
    group.remove(model.root);
    // Only a taken car: the others wait for the next time.
    model.dispose?.();
  }
  function replace(before: VehicleModel, next: VehicleSpec) {
    clear(before);
    return show(next);
  }
  return {
    ...{ group, models, carPaint, ready, load, replace },
    /** Loads the late vehicles in the idle time. */
    ahead: () => late.ahead(),
    /** The vehicle of the last visit. */
    first,
    /** REQ-098: a car of the street in place of the old one. It keeps its paint, and no choice changes. */
    take(before: VehicleModel, next: VehicleModel) {
      clear(before);
      markMovers(next.root);
      group.add(next.root);
      options.audio.vehicle(carAudioOptions(next.spec));
      return next;
    },
    /** The chosen vehicle in place of the old one; the next visit begins with it. */
    swap(before: VehicleModel, next: VehicleSpec) {
      choice?.set(next.id);
      return replace(before, next);
    },
    /** Hears of a late vehicle that an error has taken out of the game (REQ-080). */
    onLost(listener: (id: VehicleId) => void) {
      whenLost = listener;
    },
    /** The paint shop (REQ-050). The red car in blue brings a decal of its own (CR-11). */
    colour(model: VehicleModel, id: string) {
      paint?.set(id);
      paintIt(model);
      decorate(model);
    },
    /** True when this vehicle would have white stripes in blue. */
    finish: ({ spec }: VehicleModel) =>
      spec.taken === undefined && (decals?.finish(spec.id) ?? false),
    decal(model: VehicleModel, id: string) {
      if (model.spec.taken !== undefined) return;
      decals?.set(model.spec.id, id);
      decorate(model);
    },
  };
}
export type Garage = Awaited<ReturnType<typeof createGarage>>;

/**
 * The vehicle that the menu marks and that gets the chosen decal. Undefined for a car of the street
 * (REQ-098) and a borrowed bicycle (REQ-101), so the player can choose their own bicycle there.
 */
export const ofMenu = ({ vehicle, parked }: Pick<Play, "vehicle" | "parked">) =>
  parked || vehicle.spec.taken !== undefined ? undefined : vehicle;

/** What a change needs of the game. */
export interface ChangeGame {
  readonly guard: Pick<Parts, "part">;
  readonly rules: Pick<Rules, "repair">;
  readonly play: Play;
  readonly bodiesNow: BodiesNow;
  readonly placeWalker: (spot: Spot, heading: number) => void;
}

export interface ChangeOptions {
  readonly garage: Garage;
  readonly police: Pick<PoliceCase, "busy" | "patrol" | "impounded">;
  readonly breakables: Pick<Breakables, "grid" | "gives">;
  readonly breaking: { readonly breaks: Breaks };
  readonly canStand: (x: number, z: number) => boolean;
  /** Finds another place when there is no room, and says where. It loads late. */
  readonly parking: LateParking;
  readonly cancelCall: () => void;
  readonly resetCar: (pose: CarPose) => void;
  readonly applySession: (step: ReturnType<typeof stepCarSession>) => void;
  readonly placeCar: (seconds: number) => void;
  /** Another vehicle stands there now: its sound, and whether the figure is seen on it. */
  readonly changed: () => void;
}

/** A choice of the player; a later one is another wish, also for the same vehicle. */
interface Wish {
  readonly next: VehicleSpec;
}
/** The old vehicle has left its place when it is so far away (m). */
const LEFT = 1;

/**
 * REQ-058: a new vehicle in place of the old one, or on the nearest free place when it has no room
 * there. It says why it cannot be changed now. A vehicle that has not loaded yet comes later, and a
 * long search takes some pictures; until then the old one stays, and only the last wish counts.
 */
export function createVehicleChange(
  game: ChangeGame,
  { garage, police, breakables, breaking, canStand, parking, ...car }: ChangeOptions,
) {
  const { play, bodiesNow, placeWalker } = game;
  // The search alone: an error in it leaves the old vehicle where it is (REQ-080).
  const nothing = () => undefined;
  const search = game.guard.part("free place", { off: nothing, restart: nothing });
  let wish: Wish | undefined;
  /** The damage that the next vehicle takes over, as nothing hurts the bicycle (see `change`). */
  let owed: DamageState | undefined;

  /** The new vehicle, whole, where the old one stands or at another place. */
  function stand(vehicle: VehicleModel, health: "whole" | "same", pose: CarPose = play.car) {
    play.vehicle = vehicle;
    // On a borrowed bicycle it is the damage of the own vehicle that counts (REQ-101).
    const damage = owed ?? (play.parked ?? play.session).damage;
    owed = undefined;
    car.resetCar(pose);
    if (health === "same" && vehicle.spec.damageShare === 0) owed = damage;
    else if (health === "same") play.session = keepDamage(play.session, damage);
    car.applySession(settle(play.session, breakables.grid, vehicle.spec, breaking.breaks));
    car.placeCar(0);
    play.chase = undefined;
    car.changed();
  }
  garage.onLost((id) => {
    // One from the traffic (REQ-103) has a model of its own.
    if (play.vehicle.spec.id !== id || play.vehicle.spec.taken !== undefined) return;
    stand(garage.replace(play.vehicle, redHatchback), "whole");
  });

  const walks = () => currentMode(play.mode) === "walk" && !play.chute;
  /** Why it cannot change now, or where the player on foot has to stand. */
  function look(next: VehicleSpec) {
    if (police.busy) return { problem: "police" as const };
    if (police.impounded) return { problem: "impounded" as const };
    // On foot the player steps aside for a bigger vehicle, but not from a picnic or the pogo stick.
    const free = (x: number, z: number) =>
      play.picnic.phase === "idle" && !play.pogo && canStand(x, z);
    const aside = walks() ? stepAside(play.walker, play.car, next, RADIUS, free) : play.walker;
    const problem = swapProblem(play.car, next, {
      wrecked: play.session.wreck !== undefined,
      // What the tank stands on breaks under its weight (breakUnder in breakThrough.ts).
      blocked: (spec) =>
        isBlocked(breakables.grid, play.car, spec, spec.crushes ? breakables.gives : undefined),
      others: bodiesNow({ without: ["vehicle", "parked", "walker"] }),
      walkerFits: () => aside !== undefined,
    });
    return { problem, aside };
  }

  function put(next: VehicleSpec, pose?: CarPose) {
    const keeps = police.patrol?.flashing === true || !game.rules.repair;
    stand(garage.swap(play.vehicle, next), keeps ? "same" : "whole", pose);
  }

  function change(mine: Wish): VehicleAnswer {
    const { problem, aside } = look(mine.next);
    if (problem === "crowded") return elsewhere(mine);
    if (problem) return problem;
    put(mine.next);
    if (aside && aside !== play.walker) placeWalker(aside, play.walker.heading);
    return undefined;
  }

  /** On the nearest free place. A player on foot stays where they are. */
  function elsewhere(mine: Wish): VehicleAnswer {
    const places = parking.now;
    if (!places) return changeLate(mine, parking.load());
    const { x, z } = play.car;
    const from = { x, z };
    const size = { long: mine.next.length / 2, wide: mine.next.width / 2 };
    // Who sits in the vehicle has their figure somewhere else.
    const bodies = () =>
      bodiesNow({ without: ["vehicle", "parked", ...(walks() ? [] : (["walker"] as const))] });
    const arrive = (pose: CarPose | undefined) => {
      put(mine.next, pose);
      places.tell(from, play.car);
    };
    const found = search.run<ReturnType<typeof places.find> | "notLoaded">(
      () => places.find({ from, size, bodies }, () => wish === mine),
      "notLoaded",
    );
    if (found === "notLoaded") return found;
    if (!(found instanceof Promise)) {
      arrive(found);
      return undefined;
    }
    const come = (pose: CarPose | undefined): VehicleAnswer => {
      if (wish !== mine) return undefined;
      // A call that began since then looks for a place for the old vehicle.
      car.cancelCall();
      // Meanwhile the player may have driven off, or the place has room now.
      const left = Math.hypot(play.car.x - x, play.car.z - z) > LEFT;
      if (left || look(mine.next).problem !== "crowded") return change(mine);
      arrive(pose);
      return undefined;
    };
    // Only errors of the search: one of the vehicle itself must be seen.
    return found.then(come, (error: unknown) => {
      search.fail(error);
      return wish === mine ? "notLoaded" : undefined;
    });
  }

  /** As soon as its code, or that of the search, is there; false when that did not load. */
  async function changeLate(
    mine: Wish,
    coming: Promise<boolean>,
  ): Promise<VehicleProblem | undefined> {
    const there = await coming;
    if (wish !== mine) return undefined;
    car.cancelCall();
    // The player may have driven off meanwhile.
    return there ? change(mine) : "notLoaded";
  }

  /**
   * REQ-098: the player has a car of the street now, with the damage it had. Who may take it, and
   * what becomes of the old vehicle, is not asked here.
   */
  function take(next: VehicleModel, health: number) {
    wish = undefined;
    car.cancelCall();
    stand(garage.take(play.vehicle, next), "whole");
    play.session = keepDamage(play.session, { ...play.session.damage, health });
  }

  function choose(id: string): VehicleAnswer {
    const next = vehicleSpec(id);
    const mine = (wish = { next });
    if (next === play.vehicle.spec) return undefined;
    car.cancelCall();
    if (garage.ready(next)) return change(mine);
    const { problem } = look(next);
    return problem && problem !== "crowded" ? problem : changeLate(mine, garage.load(next));
  }
  return Object.assign(choose, { take });
}
