// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-098: the player takes a standing car of the street with F. Each kind of car has a line in
 * `kinds`: how it is found and how it leaves its old place. The rest is the same for all: the vehicle
 * of the player stays where it stands, and the player drives the taken car from its place. The rules
 * are in takeRules.ts. A borrowed bicycle (REQ-101) goes the same way, but the own vehicle stays the
 * own one: it is that of the player again as soon as they get off.
 */
import type { Group } from "three";
import { carAudioOptions } from "../audio/bridge";
import type { GameAudio } from "../audio/facade";
import { newCarSession, WRECK_SECONDS, type CarPose, type CarSession } from "../car/session";
import { keepDamage } from "../car/swap";
import { createTakenModel, type TakenCar } from "../car/taken";
import { isLost } from "../car/takenMenu";
import type { VehicleModel } from "../car/vehicleModel";
import { paintOf, POLICE_VARIANT, RED_CAR } from "../cars/carShapes";
import { boxContact, type Box, type CarBox } from "../cars/collision";
import type { createGuard } from "../guard";
import type { OpenHouse, Porch } from "../inside/porch";
import type { Rules } from "../modes/rules";
import type { PeopleScene } from "../npc/scene";
import type { Who } from "../npc";
import type { NpcSimulation } from "../npc/simulation";
import type { Player } from "../players/player";
import type { PoliceCase } from "../police/scene";
import { markMovers } from "../shadows";
import type { StreetLife } from "../street";
import type { Breakables } from "../street/breakables";
import { variantAt } from "../street/parkedCars";
import { say } from "../text/language";
import type { ButtonText } from "./actionTable";
import { canEnterCar, currentMode, distanceToCar, ENTER_DISTANCE } from "./mode";
import type { Play } from "./play";
import { STEP } from "./walker";
import { carsToGo, gapTo, nearestCar, sees } from "./takeRules";

/** The longest car is this much longer (m) than its half, so its middle is within this of F. */
const NEAR = ENTER_DISTANCE + 8;
/** The driver is out for this long (s) before the player sits down. */
const SIT_DOWN = 0.7;
/** Who goes this far (m) from the car, or waits so long (s) for its driver, does not want it. */
const GIVES_UP = ENTER_DISTANCE + 1.5;
const PATIENCE = 5;
/** A vehicle below this speed (m/s) stands. */
const STANDS = 0.3;
/** So near (m) to a car the page says that F takes it. */
const HINT = 2.5;
const TAKE_TEXT: ButtonText = { name: "touch.takeCar.name", label: "touch.takeCar.label" };

/** A vehicle that the player has left. A burnt one has a `wreck` in its session. */
interface Left {
  readonly vehicle: VehicleModel;
  readonly session: CarSession;
  readonly box: CarBox;
  /** Takes it out of the way. */
  readonly clear: () => void;
  /** REQ-105: nobody has driven it yet, so it does not count among those that the player has left. */
  readonly stays?: true;
}

/** REQ-101: a bicycle that the player rides, and their own vehicle, which waits for them. */
export interface Loan {
  readonly bicycle: VehicleModel;
  /** Another one after an error (REQ-080). */
  own: Left;
  /** Gets the pose in which the player left it; none when they changed it for another vehicle. */
  readonly back: (pose: CarPose | undefined) => void;
}

/** REQ-104: what stands in the street of all players. Whoever comes may take it. */
export const createLeftCars = () => ({
  cars: [] as readonly Left[],
  loans: new Set<Loan>(),
  /** The models that were made for a taking: they go when nobody has them any more. */
  made: new Set<VehicleModel>(),
  /** One player may take each of them; the rule for more of them comes with secondPlayer.ts. */
  mayTake: (() => true) as (vehicle: VehicleModel, who: Pick<Player, "play">) => boolean,
});
export type LeftCars = ReturnType<typeof createLeftCars>;

type Kind = "left" | "traffic" | "parked" | "police";

/** A car that F takes now. */
interface Target {
  readonly kind: Kind;
  /** Its number among those of its kind. */
  readonly id: number;
  readonly box: Box;
  /** What it is in the street, or the vehicle that the player has left there. */
  readonly car: TakenCar | Left;
}

/** The driver gets out. */
interface Waiting {
  readonly target: Target;
  /** A new start of the people (REQ-080) has other cars. */
  readonly people: NpcSimulation;
  seconds: number;
  /** Since when the driver is out (s). */
  out: number;
}

export interface TakeGame {
  readonly rules: Pick<Rules, "newCarAfterWreck" | "clearsCars">;
  /** REQ-104: the player who takes the cars. */
  readonly who: Who;
  readonly guard: Pick<ReturnType<typeof createGuard>, "part">;
  readonly play: Play;
  readonly npcs: Pick<PeopleScene, "now">;
  readonly audio: Pick<GameAudio, "vehicle">;
  readonly sight: { readonly canSee: (x: number, z: number) => boolean };
  readonly world: {
    readonly heightAt: (x: number, z: number) => number;
    readonly collider: { readonly insideFootprint: (x: number, z: number) => boolean };
  };
}

export interface TakeOptions {
  /** False in the scenes of the tests, whose pictures stay the same. */
  readonly on: boolean;
  /** The vehicles of the player are in it. */
  readonly group: Group;
  /** REQ-104: who takes the cars. */
  readonly who: Pick<Player, "play">;
  readonly players: readonly Player[];
  readonly left: LeftCars;
  readonly police: {
    of(
      who: Pick<Player, "play">,
    ): Pick<PoliceCase, "holds" | "tookVehicle" | "empty" | "takeAway" | "officers" | "alarm">;
  };
  readonly breakables: Pick<
    Breakables,
    "standVehicle" | "parkedCars" | "parkedWhole" | "parkedHealth" | "takeParked" | "shoved"
  >;
  /** REQ-103: the vehicles of the menu that drive in the traffic; undefined for other cars. */
  readonly makeOfMenu: (car: TakenCar) => VehicleModel | undefined;
  readonly streetLife: Pick<StreetLife, "hideParked" | "showShoved"> | undefined;
  readonly otherShapes: () => number;
  /** Where a new car appears after an explosion. */
  readonly carSpawn: CarPose;
  readonly cancelCall: () => void;
  /** Draws the vehicle where it is. */
  readonly placeCar: () => void;
  /** The player gets in, off the pogo stick and out of a picnic. */
  readonly getIn: () => void;
  /** The doors of the houses (REQ-065); undefined without them. */
  readonly porch: () => Pick<Porch<OpenHouse>, "phase" | "dark"> | undefined;
}

const poseOf = ({ x, z, heading }: CarPose): CarPose => ({ x, z, heading });
const isLeft = (car: TakenCar | Left): car is Left => "vehicle" in car;

export function createTakeCar(game: TakeGame, options: TakeOptions) {
  const { play, npcs } = game;
  const { breakables, streetLife, group, players, left } = options;
  const { made } = left;
  const police = options.police.of(options.who);
  const { insideFootprint } = game.world.collider;
  let loan: Loan | undefined;
  let waiting: Waiting | undefined;
  let target: Target | undefined;
  const part = game.guard.part("taking cars", {
    off() {
      // The driver does not wait for ever beside a car that nobody takes.
      const wait = waiting;
      waiting = target = undefined;
      wait?.people.letGo(wait.target.id, game.who);
    },
    restart: () => undefined,
  });

  interface Source {
    /** Those near the player that stand. */
    find(at: Play["walker"]): readonly Target[];
    /** The car leaves its place in the street. */
    detach(id: number): void;
  }
  const kinds: Readonly<Record<Exclude<Kind, "left">, Source>> = {
    traffic: {
      find: ({ x, z }) =>
        (npcs.now?.simulation.takeable(x, z, NEAR) ?? []).map(
          ({ id, box, variant, paint, health }) => ({
            ...{ kind: "traffic", id, box },
            car: { type: variant, colour: paint, plate: id, health },
          }),
        ),
      detach: (id) => npcs.now?.simulation.takeCar(id),
    },
    parked: {
      find: ({ x, z }) =>
        breakables.parkedCars().flatMap((box, id) => {
          if (Math.abs(box.x - x) > NEAR || Math.abs(box.z - z) > NEAR) return [];
          if (!breakables.parkedWhole(id)) return [];
          const type = variantAt(id);
          const health = Math.max(1, breakables.parkedHealth(id));
          const car = { type, colour: paintOf(type, id), plate: id, health };
          return [{ kind: "parked", id, box, car }];
        }),
      detach(id) {
        breakables.takeParked(id);
        streetLife?.hideParked(id);
        streetLife?.showShoved(breakables.shoved(), options.otherShapes());
      },
    },
    police: {
      find: () =>
        police.empty().map(({ slot, box }) => ({
          ...{ kind: "police", id: slot, box },
          car: { type: "police", colour: paintOf(POLICE_VARIANT, slot), health: 100 },
        })),
      detach: (id) => police.takeAway(id),
    },
  };
  const leftOnes = () =>
    left.cars
      .filter(
        ({ session, vehicle }) => session.wreck === undefined && left.mayTake(vehicle, options.who),
      )
      .map((car, id): Target => ({ kind: "left", id, box: car.box, car }));

  /**
   * In a house or on the way through its door. While it gets bright again nobody takes a car either:
   * the next E could darken the picture at once, and a driver would wait for a player in a house.
   */
  function atDoor(): boolean {
    const porch = options.porch();
    return porch !== undefined && (porch.phase !== "outside" || porch.dark > 0);
  }

  const afoot = () =>
    options.on &&
    currentMode(play.mode) === "walk" &&
    !play.chute &&
    !play.flight &&
    // The edge of the map throws them back (REQ-102): seated, they would take no step of that flight.
    !play.toss?.figure &&
    !play.toss?.vehicle &&
    !atDoor() &&
    !police.holds;

  /** The car that F takes now; undefined when F does what it did before. */
  function find(): Target | undefined {
    if (!afoot()) return undefined;
    const { walker, car, vehicle, session } = play;
    const enters = canEnterCar(walker, car, vehicle.spec) && session.wreck === undefined;
    const own = enters ? distanceToCar(walker, car, vehicle.spec) : undefined;
    const cars = [...leftOnes(), ...Object.values(kinds).flatMap((kind) => kind.find(walker))];
    return nearestCar(walker, cars, own);
  }

  /** A vehicle without its player, solid where it is; an impounded one is not in the street (REQ-100). */
  function stand(vehicle: VehicleModel, session: CarSession): Left {
    const { length, width, height } = vehicle.spec;
    const box = { ...poseOf(session.car), halfLength: length / 2, halfWidth: width / 2, height };
    const clear = police.tookVehicle ? () => undefined : breakables.standVehicle(box);
    return { vehicle, session, box, clear };
  }

  /** The vehicle of the player stays where it is. */
  function leave(): Left {
    const { vehicle, session } = play;
    vehicle.seat(false);
    if (police.tookVehicle) group.remove(vehicle.root);
    const car = { ...session.car, speed: 0 };
    delete car.flight;
    delete car.tyres;
    return stand(vehicle, { ...session, car });
  }

  /** It is none of the left ones any more. */
  function forget(one: Left) {
    one.clear();
    left.cars = left.cars.filter((other) => other !== one);
  }

  /** This one is the vehicle of the player from now on. */
  function seat(vehicle: VehicleModel, session: CarSession) {
    play.vehicle = vehicle;
    play.session = session;
    group.add(vehicle.root);
    game.audio.vehicle(carAudioOptions(vehicle.spec));
    options.placeCar();
    play.chase = undefined;
  }

  function change(vehicle: VehicleModel, session: CarSession) {
    options.cancelCall();
    const before = leave();
    if (!police.tookVehicle) left.cars = [...left.cars, before];
    seat(vehicle, session);
  }

  /** The model of a car that a player gets. */
  function modelOf(car: TakenCar): VehicleModel {
    const vehicle = options.makeOfMenu(car) ?? createTakenModel(car);
    made.add(vehicle);
    markMovers(vehicle.root);
    return vehicle;
  }

  function pickUp(one: Left) {
    forget(one);
    change(one.vehicle, one.session);
  }

  function take({ kind, id, box, car }: Target) {
    waiting = target = undefined;
    if (kind === "left" || isLeft(car)) {
      pickUp(car as Left);
      options.getIn();
      return;
    }
    const seen =
      kind === "police" || police.officers().some((one) => sees(one, box, insideFootprint));
    kinds[kind].detach(id);
    const vehicle = modelOf(car);
    const session = newCarSession(poseOf(box));
    change(vehicle, keepDamage(session, { ...session.damage, health: car.health }));
    options.getIn();
    if (seen) police.alarm();
  }

  /** The driver gets out, or the player goes away. */
  function wait(seconds: number) {
    // A picture without a step, as in a pause of the race, changes nothing.
    if (!waiting || seconds === 0) return;
    const { target: wanted, people } = waiting;
    const { id, box } = wanted;
    const same = npcs.now?.simulation === people;
    const now = same && people.takeable(box.x, box.z, 1).find((car) => car.id === id);
    waiting.seconds += seconds;
    if (now && people.aftermath.isOut(id)) waiting.out += seconds;
    const near = gapTo(play.walker, box) <= GIVES_UP;
    // Who is done in the race of two takes no car any more (REQ-104).
    const wants = afoot() && !play.race?.holds && near && waiting.seconds < PATIENCE;
    if (!now || !wants) {
      if (same) people.letGo(id, game.who);
      waiting = undefined;
    } else if (waiting.out >= SIT_DOWN) take(wanted);
  }

  /** All vehicles without a driver. */
  const standing = (): readonly Left[] => [...left.cars, ...[...left.loans].map(({ own }) => own)];
  function endLoan(ended: Loan): Loan {
    loan = play.parked = undefined;
    left.loans.delete(ended);
    ended.own.clear();
    return ended;
  }

  /**
   * REQ-104, A-410: an empty vehicle belongs to nobody. Once it stands, a racer on foot has the car
   * that they keep again, and whoever comes may take the other one.
   */
  function handOver() {
    const { keeps, car, session } = play;
    const own = left.cars.find(({ vehicle }) => vehicle === keeps);
    if (!own || session.wreck !== undefined || !afoot()) return;
    if (!car.flight && Math.abs(car.speed) < STANDS) pickUp(own);
  }

  /** A red car for one that an error has taken out of the game: where it was, and as whole or as burnt. */
  function redCarFor({ car, damage, wreck }: CarSession) {
    const { health } = damage;
    const vehicle = modelOf({ type: RED_CAR, colour: paintOf(RED_CAR, 0), health });
    if (wreck !== undefined) vehicle.burn();
    const session = { ...keepDamage(newCarSession(poseOf(car)), damage), wreck };
    return { vehicle, session };
  }

  /**
   * REQ-080: an error in a vehicle costs only this one (takenMenu.ts). One that nobody needs leaves the
   * street, and a player gets a red car for theirs. The error can come in the middle of anything, so
   * this waits for the next picture. `tidy` frees the model.
   */
  function replaceLost() {
    // Also one that did not come with F.
    for (const { vehicle } of [play, ...standing()]) if (isLost(vehicle)) made.add(vehicle);
    for (const one of left.cars) if (isLost(one.vehicle)) forget(one);
    if (loan && isLost(loan.own.vehicle)) {
      const { vehicle, session } = redCarFor(loan.own.session);
      vehicle.seat(false);
      vehicle.place(session.car, game.world.heightAt, 0);
      if (!police.tookVehicle) group.add(vehicle.root);
      loan.own.clear();
      loan.own = stand(vehicle, session);
      play.parked = session;
    }
    if (!isLost(play.vehicle)) return;
    options.cancelCall();
    const { vehicle, session } = redCarFor(play.session);
    seat(vehicle, session);
    // The sound, the keys and the words of the new one.
    if (currentMode(play.mode) === "car") options.getIn();
  }

  /** The left cars that are too many or that somebody has again, and the models that nobody has. */
  function tidy() {
    if (loan && loan.bicycle !== play.vehicle) {
      // The player has chosen another vehicle in the menu: it takes the place of the own one.
      const { own, back } = endLoan(loan);
      if (own.vehicle !== play.vehicle) group.remove(own.vehicle.root);
      back(undefined);
    }
    for (const one of left.cars) if (one.vehicle === play.vehicle) forget(one);
    handOver();
    // After it: a racer on foot has their own car again, and needs no red one.
    replaceLost();
    const many = game.rules.clearsCars ? left.cars.filter(({ stays }) => !stays) : [];
    for (const one of carsToGo(many, play.walker, game.sight.canSee)) {
      forget(one);
      group.remove(one.vehicle.root);
    }
    for (const model of made) {
      if (players.some((one) => one.play.vehicle === model)) continue;
      if (standing().some(({ vehicle }) => vehicle === model)) continue;
      made.delete(model);
      model.root.removeFromParent();
      // The menu has freed it already when it gave another vehicle for it; a second time does nothing.
      model.dispose?.();
    }
  }

  /** The new car after an explosion never appears in a left one: that one is the new car then. */
  function clearSpawn() {
    const { wreck } = play.session;
    if (!game.rules.newCarAfterWreck || wreck === undefined || wreck < WRECK_SECONDS - 0.5) return;
    const { length, width } = play.vehicle.spec;
    const spawn = { ...options.carSpawn, halfLength: length / 2, halfWidth: width / 2 };
    const there = left.cars.find(({ box }) => boxContact(spawn, box));
    if (!there) return;
    if (there.session.wreck === undefined) pickUp(there);
    else {
      forget(there);
      group.remove(there.vehicle.root);
    }
  }

  return {
    /** F on foot, outside. False when it does what it did before. */
    press: (): boolean =>
      part.run(() => {
        if (waiting) return true;
        const wanted = find();
        if (!wanted) return false;
        const people = npcs.now?.simulation;
        if (wanted.kind !== "traffic" || !people) take(wanted);
        else {
          // The driver may be on the way out for another player: then nobody waits here.
          const mine = people.rob(wanted.id, wanted.box, game.who);
          if (mine) waiting = { target: wanted, people, seconds: 0, out: 0 };
        }
        return true;
      }, false),
    /** Once per picture, before the vehicle moves. */
    step(steps: number) {
      if (!options.on) return;
      part.run(() => {
        clearSpawn();
        wait(steps * STEP);
        tidy();
        target = waiting ? undefined : find();
      }, undefined);
    },
    /**
     * REQ-105: a vehicle comes from outside, stands here without a driver, and F takes it like a left
     * one. It goes with `dispose` once nobody has it any more, like a taken car.
     */
    arrive(vehicle: VehicleModel, pose: CarPose) {
      const { length, width, height } = vehicle.spec;
      const box = { ...poseOf(pose), halfLength: length / 2, halfWidth: width / 2, height };
      made.add(vehicle);
      group.add(vehicle.root);
      const clear = breakables.standVehicle(box);
      const session = newCarSession(pose);
      left.cars = [...left.cars, { vehicle, session, box, clear, stays: true }];
    },
    /** REQ-101: the player rides this bicycle now; `back` hears where they leave it. */
    borrow(bicycle: VehicleModel, pose: CarPose, back: Loan["back"]) {
      options.cancelCall();
      loan = { bicycle, own: leave(), back };
      left.loans.add(loan);
      play.parked = loan.own.session;
      seat(bicycle, newCarSession(pose));
      options.getIn();
    },
    /** The player is on foot or in the air: a borrowed bicycle stays, and theirs is the own vehicle. */
    giveBack() {
      if (loan?.bicycle !== play.vehicle) return;
      const pose = poseOf(play.car);
      const { bicycle, own, back } = endLoan(loan);
      group.remove(bicycle.root);
      seat(own.vehicle, own.session);
      back(pose);
    },
    /** The driver of a car gets out for the player. */
    get waits(): boolean {
      return waiting !== undefined;
    },
    /** True when F takes a car now, also while its driver gets out. */
    get offers(): boolean {
      return target !== undefined || waiting !== undefined;
    },
    /** What stands on the touch button; undefined for the text of the own vehicle. */
    get text(): ButtonText | undefined {
      return target && target.kind !== "left" ? TAKE_TEXT : undefined;
    },
    /** What the page says beside a car of the street, "" elsewhere. */
    hint(touch: boolean): string {
      if (!target || target.kind === "left" || gapTo(play.walker, target.box) > HINT) return "";
      return say().take[touch ? "touch" : "keys"];
    },
    /** The vehicles that stand without the player, for the shade under them. */
    get left(): readonly Left[] {
      return standing();
    },
    /** For the tests. */
    get state() {
      return {
        offers: target?.kind,
        waits: waiting?.target.id,
        left: left.cars.map(({ box, vehicle, session }) => ({
          ...poseOf(box),
          vehicle: vehicle.spec.id,
          health: session.damage.health,
        })),
      };
    },
  };
}
export type TakeCar = ReturnType<typeof createTakeCar>;
