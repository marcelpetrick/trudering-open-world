// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The driving of one player: the steps of their vehicle with all that it can run into, its sounds,
 * the repair and the camera behind it. The rules are in src/car/. The called car (REQ-071) takes the
 * steps of the vehicle while it drives by itself; what it does is in `call`.
 * REQ-104: each player has a driving of their own. `move` is the step of the vehicle itself. Then
 * src/game/vehicles.ts asks each driving, in its order, for what comes after it, and steps the city.
 */
import { rollingNoise, trackSpeed } from "../audio/bridge";
import type { GameAudio } from "../audio/facade";
import { createPressing } from "../audio/pressing";
import { updateChaseCamera } from "../car/camera";
import { collideCar } from "../car/collision";
import { AHEAD, freeTurn, lookView, stepLook } from "../car/look";
import { stepDamage, WHEEL_NAMES } from "../car/damage";
import { createCarEvents, type EventGame, type EventOptions } from "../car/events";
import { carTelemetry } from "../car/physics";
import { canRepair, stepRepair } from "../car/repair";
import { scrapeSources, scrapeVoice, type ScrapeSource } from "../car/scrape";
import { limitCar, newCarSession, stepCarSession, type CarPose } from "../car/session";
import { newWheels, type createStunts } from "../car/stunts";
import { wheelRotation } from "../car/wheelDamage";
import { beforeGarage } from "../city/garage/view";
import type { Part } from "../guard/parts";
import type { Rules } from "../modes/rules";
import type { PeopleScene } from "../npc/scene";
import { tankGround } from "../npc/tankGround";
import type { Solids } from "../plane/solids";
import type { Player } from "../players/player";
import type { createPoliceModel } from "../police/model";
import type { PoliceScene } from "../police/scene";
import type { StreetLife } from "../street";
import type { Breakables } from "../street/breakables";
import type { createBreakScene } from "../street/breakScene";
import type { loadWorld } from "../loadWorld";
import { say } from "../text/language";
import type { Notes } from "../ui/notes";
import type { PlayerMoment } from "./frame";
import { carInput, looksBack, repairPressed, type TouchInput } from "./input";
import { distanceToCar, DRIVERLESS, type Mode } from "./mode";
import type { PlayerPlace } from "./playerPlace";
import { RADIUS, STEP } from "./walker";

type World = Awaited<ReturnType<typeof loadWorld>>;
type View = NonNullable<EventGame["play"]["chase"]>;

/** What the driving needs of the game. */
export interface DrivingGame extends EventGame {
  readonly world: Pick<World, "heightAt" | "roads"> & {
    readonly area: Pick<World["area"], "contains">;
  };
  readonly npcs: Pick<PeopleScene, "now" | "of">;
  /** The sound of now: after an error there is a new one. */
  readonly audio: EventGame["audio"] &
    Pick<GameAudio, "crash" | "update" | "scrape" | "propeller" | "tracks" | "squeal" | "rolling">;
  readonly player: () => PlayerPlace;
  readonly solids: Pick<Solids, "prepare" | "touch" | "wall">;
  /** What the mode of now allows. */
  readonly rules: Pick<Rules, "repair" | "newCarAfterWreck" | "police" | "chase">;
}

/** The car that comes to the player by itself (REQ-071). */
export interface CalledCar {
  /** It stays where it is. */
  cancel(): void;
  /** Goes on with the search for a place, one part in each picture; true once the car drives. */
  drives(): boolean;
  /** One fixed step of its drive. */
  step(): void;
}

/** What a step does with the vehicle: it flies back from the edge of the map, comes by itself, … */
type Way = "thrown" | "called" | "drives" | "stands";

export interface DrivingOptions extends Omit<EventOptions, "phases" | "placeCar"> {
  /** The number of the player. */
  readonly id: number;
  /** REQ-104: who drives: their keys, and their case at the police. */
  readonly who: Pick<Player, "play" | "actions">;
  readonly call: CalledCar;
  readonly police: EventOptions["police"] & Pick<PoliceScene, "part">;
  readonly policeModel: Pick<ReturnType<typeof createPoliceModel>, "dent"> | undefined;
  readonly breakables: EventOptions["breakables"] & Pick<Breakables, "grid" | "roofs">;
  readonly breaking: EventOptions["breaking"] & Pick<ReturnType<typeof createBreakScene>, "breaks">;
  readonly streetLife: Pick<StreetLife, "showShoved" | "observeCar"> | undefined;
  readonly stunts: Pick<ReturnType<typeof createStunts>, "land" | "drive"> | undefined;
  /** After an error in the effects the last slide stays there (REQ-080). */
  readonly effectsPart: Pick<Part, "on">;
  /** Where the new car appears after a wreck. */
  readonly carSpawn: CarPose;
  /** Scene tests record each contact of the car. */
  readonly observe: ((obstacle: SceneObstacle, incomingSpeedMps: number) => void) | undefined;
  readonly notes: Pick<Notes, "show">;
  /** The time of the streets (ms), for the speed trap. */
  readonly now: () => number;
  /** REQ-081: the map of the soft ground is read when the player first drives. */
  readonly readSoftGround: () => void;
  /** One fixed step of the errands (REQ-050). On foot the walker steps them. */
  readonly stepErrands: () => void;
  readonly setFov: (fov: number) => void;
  readonly placeCamera: (view: {
    readonly eye: View["position"];
    readonly target: View["lookAt"];
  }) => void;
  /** Reduced motion: the view jumps where it would swing. */
  readonly calm: () => boolean;
}

export function createDriving(game: DrivingGame, options: DrivingOptions) {
  const { play, world, npcs, player } = game;
  const { who, call, police, breakables, stunts } = options;
  const touch = who.actions.touched;
  /** What the police have to do with this player. */
  const own = police.of(who);
  const { contains } = world.area;
  /** The turn of each wheel. */
  const phases = WHEEL_NAMES.map(() => 0);
  const pressing = createPressing((kind, gain) => {
    game.audio.crash(kind, gain);
  });
  let scraping: readonly ScrapeSource[] = [];
  /** Held R time not yet turned into a whole health point (REQ-030). */
  let repairCarry = 0;
  let repairing = false;
  let driving = false;
  /** What this step does with the vehicle, and the view of the player when it began. */
  let way: Way = "stands";
  let view: Mode = "walk";
  /** Where the vehicle was before this step, and whether it was no wreck there. */
  let start = play.car;
  let whole = true;
  const wheels = newWheels(options.id);
  /** The turn of the view to a side without leaves, while an officer comes to the tank (REQ-095). */
  let aside: number | undefined;
  const walls: Pick<Solids, "touch"> = {
    touch: (x, y, z, radius) => game.solids.wall(x, y, z, radius),
  };

  /** Draws the vehicle where it is, its springs and wheels moved by so many seconds. */
  function place(seconds: number) {
    const { crushes } = play.vehicle.spec;
    const hit = crushes
      ? [...npcs.of((people) => people.simulation.wrecks), ...breakables.shoved()]
      : [];
    pressing.step(hit, seconds);
    play.vehicle.place(
      play.car,
      crushes ? tankGround(play.car, hit, world.heightAt) : world.heightAt,
      seconds,
    );
    play.vehicle.aim?.(play.car, breakables.grid, seconds);
  }
  const events = createCarEvents(game, { ...options, phases, placeCar: place });

  /** Puts a fresh car at a pose, with full health. */
  function reset(pose: CarPose, speed = 0) {
    const fresh = newCarSession(pose);
    play.session = { ...fresh, car: { ...fresh.car, speed } };
    phases.fill(0);
    play.vehicle.repair();
  }

  /** A bent wheel thumps once in each turn. */
  function thump() {
    const travel = (play.car.speed * STEP) / (2 * Math.PI * play.vehicle.spec.wheelRadius);
    WHEEL_NAMES.forEach((name, index) => {
      const bent = play.session.damage.wear?.wheels[name] ?? 0;
      const locked = name.startsWith("rear") && play.car.tyres?.rearLocked;
      const { phase, turns } = wheelRotation(phases[index] as number, locked ? 0 : travel);
      phases[index] = phase;
      for (let turn = 0; turn < turns && bent > 0; turn++) game.audio.wheelThump(bent);
    });
  }

  /** The loose bumpers that drag over the road now, for the sparks and the scratches (REQ-038). */
  function drag() {
    scraping =
      play.session.wreck === undefined && play.vehicle.panelsComeOff && !play.car.flight
        ? scrapeSources(
            play.session.damage,
            play.car,
            world.roads?.surfaceAt ?? (() => "carriageway"),
          )
        : [];
    return scraping;
  }

  /** The touch controls; the button of the boost presses the gas pedal too (REQ-085). */
  const pedals = (): TouchInput =>
    play.boost?.gas ? { ...touch, held: new Set([...touch.held, "accelerate"]) } : touch;
  /** The keys while the player sits at the wheel, and neither the police nor a countdown holds them. */
  const input = (atWheel: boolean) =>
    atWheel && !own.stopped && !play.race?.holds
      ? carInput(who, play.car.speed, pedals())
      : DRIVERLESS;
  /** Nothing hurts the bicycle (REQ-093), so it has no health to show or to repair. */
  const canBreak = () => play.vehicle.spec.damageShare > 0;

  /** The step of the vehicle with what it runs into on the map. */
  function stepSession() {
    const { vehicle } = play;
    const { spec } = vehicle;
    // The end of an arrest puts the player on foot in the middle of a frame (REQ-061).
    const asked = input(view === "car" && play.mode.ground === "car");
    const wished = vehicle.wish?.(asked, play.car.speed) ?? asked;
    // In the other views the charge of the boost comes back without the vehicle (REQ-085).
    const boost = view === "car" ? play.boost : undefined;
    events.mark();
    events.apply(
      stepCarSession(play.session, boost?.step(play.car, wished) ?? wished, breakables.grid, {
        breaks: events.breaks,
        spawn: options.carSpawn,
        // The new car appears only when the player does not stand on its spot, and by the rules.
        canRespawn:
          game.rules.newCarAfterWreck &&
          distanceToCar(play.walker, options.carSpawn, spec) > RADIUS,
        observe: options.observe,
        // Half the drive force off the asphalt carriageway (REQ-027).
        surfaceAt: world.roads?.surfaceAt,
        road: world.roads,
        contains,
        damage: game.gameOptions.current.carDamage,
        spec,
        roofs: () => [
          ...breakables.roofs(),
          ...npcs.of((people) => people.simulation.roofs()),
          ...(own.patrol?.boxes ?? []).map((box, id) => ({
            ...box,
            kind: "police" as const,
            id,
          })),
        ],
      }),
    );
  }

  /** The speed trap sees who drives past it. */
  function passTrap() {
    if (!game.rules.police) return;
    const hit = options.streetLife?.observeCar(
      start,
      play.car,
      start.speed,
      options.now(),
      play.car.speed,
    );
    if (!hit) return;
    const { kmh: speed, limit } = hit;
    options.notes.show("ticket", () => say().ticket.speed({ speed, limit }));
  }

  /**
   * Traffic cars are solid; a crash into one goes to the "traffic-crash" listener. In the air the car
   * passes over those that are lower (REQ-067).
   */
  function meetTraffic() {
    const npc = npcs.now;
    if (!npc || play.session.wreck !== undefined) return;
    const { spec } = play.vehicle;
    if (spec.crushes) own.patrol?.rollOver(play.car, spec);
    const freed = limitCar(play.car, npc.collideCar(play.car, spec, game.who), contains);
    if (freed !== play.car) play.session = { ...play.session, car: freed };
  }

  /** The police cars are solid too; the way out of them never leads into a wall. */
  function meetPolice() {
    const { spec } = play.vehicle;
    const stopped =
      play.session.wreck === undefined ? own.patrol?.stopCar(play.car, spec) : undefined;
    for (const knock of own.patrol?.takeKnocks() ?? []) {
      const loose = police.part.run(() => options.policeModel?.dent(knock.index, knock), undefined);
      if (loose) npcs.now?.scatter(loose);
    }
    if (!stopped) return;
    const { car: clear } = collideCar(breakables.grid, start, stopped, undefined, 0, spec);
    play.session = { ...play.session, car: limitCar(start, clear, contains) };
  }

  /** The vehicle drives, rolls or burns by itself, with its damage. */
  function drive() {
    start = play.car;
    whole = play.session.wreck === undefined;
    stepSession();
    const { spec } = play.vehicle;
    const intact = play.session.wreck === undefined;
    if (intact && play.car.speed !== 0 && !spec.tracks && !play.car.flight) thump();
  }

  /**
   * The step of the vehicle itself. One that was left while it rolled brakes to a stop by itself, the
   * handbrake on; a wreck burns out and, where the rules say so, a new car appears at the spawn.
   */
  function move(now: Pick<PlayerMoment, "steps" | "view">) {
    ({ view } = now);
    // Anything else that happens to the player ends the drive of the called car.
    const waits = view === "walk" && !play.chute && !play.toss?.figure && !own.holds;
    if (!waits || play.session.wreck !== undefined) call.cancel();
    // It flies over everything, and nothing hurts it (REQ-102).
    const thrown = play.toss?.vehicle;
    const goes =
      view === "car" ||
      play.car.speed !== 0 ||
      play.car.flight !== undefined ||
      play.session.wreck !== undefined;
    way = thrown ? "thrown" : call.drives() ? "called" : goes ? "drives" : "stands";
    if (now.steps === 0) return;
    if (way === "thrown") thrown?.step();
    else if (way === "called") call.step();
    else if (way === "drives") drive();
  }

  /** The speed trap, the traffic and the police cars, for a vehicle that drives. */
  function meet() {
    if (way !== "drives") return;
    if (view === "car" && whole && play.session.wreck === undefined) passTrap();
    meetTraffic();
    meetPolice();
  }

  return {
    /** The number of the player. */
    id: options.id,
    play,
    events,
    place,
    reset,
    move,
    drag,
    meet,
    /** The springs and the wheels follow the ground where the vehicle stands after all contacts. */
    ride() {
      if (way === "drives") play.vehicle.ride?.(play.car, world.heightAt);
    },
    /** The outline of the vehicle that pushes trunks and shoved cars away; a tank `crushes`. */
    get hull() {
      const { length, width, crushes } = play.vehicle.spec;
      return { ...play.car, length, width, crushes };
    },
    /** What its tyres leave on the ground (REQ-066, REQ-081). */
    track() {
      if (view === "car") options.readSoftGround();
      stunts?.drive(wheels, STEP, play.car, play.vehicle.spec);
    },
    /** The end of the step: the errands, and the vehicle drawn where it is now, with its driver. */
    stand({ steps }: Pick<PlayerMoment, "steps">) {
      const seconds = steps * STEP;
      // On foot the steps of the walker, which come after these, step the errands.
      if (steps > 0 && view !== "walk") options.stepErrands();
      if (way === "stands" && play.session.damage.contacts.size > 0) {
        const { state } = stepDamage(play.session.damage, undefined, seconds);
        play.session = { ...play.session, damage: state };
      }
      if (steps > 0) place(seconds);
      play.vehicle.showDamage(play.session.damage, seconds, events.separation);
      play.vehicle.seat(player().state === "car" && play.session.wreck === undefined && !own.out);
    },
    /** The player sits in the vehicle, since the last sounds. */
    get driving() {
      return driving;
    },
    /** The player holds R and it works. */
    get repairing() {
      return repairing;
    },
    canBreak,

    /**
     * The chase view widens with speed; the walk and fly views use the base view. The player can
     * look around from it, and it finds a free side of a tank that waits for an officer. Behind a
     * tank before the garage it stands out of the house (REQ-105).
     */
    chase: ({ seconds }: Pick<PlayerMoment, "seconds">) => {
      const { car, chase, vehicle } = play;
      const spec = game.rules.chase(vehicle.spec);
      const usual = updateChaseCamera(car, vehicle.root.position.y, seconds, chase, spec);
      const rear = vehicle.spec.id === "tank" ? beforeGarage(usual, car) : usual;
      const { atTank } = own;
      if (atTank === undefined || atTank === "back") aside = undefined;
      else if (aside === undefined) {
        game.solids.prepare(car.x, car.z);
        aside = freeTurn(rear, car, game.solids);
      }
      const look = stepLook(chase?.look ?? AHEAD, {
        ...{ seconds, speed: car.speed, aside: aside ?? 0 },
        ...{ back: looksBack(who), calm: options.calm() },
      });
      if (look.yaw + look.swing !== 0 || look.pitch !== 0) game.solids.prepare(car.x, car.z);
      const { eye, target, reach } = lookView(rear, car, look, seconds, walls);
      play.chase = { ...usual, look: { ...look, reach } };
      options.setFov(rear.fov);
      options.placeCamera({ eye, target });
    },

    /**
     * The engine, brakes, tyres and wind follow the car only on frames that stepped it, and the
     * tracks too. In the airplane the vehicle is off (REQ-057).
     */
    sound: ({ steps, view }: Pick<PlayerMoment, "steps" | "view">) => {
      const { audio } = game;
      const { spec } = play.vehicle;
      driving = player().state === "car";
      audio.propeller(play.flight?.plane.power);
      if (steps === 0) return;
      const surface = driving ? world.roads?.surfaceAt(play.car.x, play.car.z) : undefined;
      if (driving) {
        const now = input(view === "car");
        const telemetry = carTelemetry(play.car, now, spec, surface);
        audio.update({ ...telemetry, handbrake: now.handbrake }, steps * STEP);
      }
      // REQ-038: the scrape sounds while a loose bumper drags; repair or tear-off ends it.
      const [dragging] = scraping;
      audio.scrape(scrapeVoice(dragging ? play.car.speed : 0, dragging?.surface ?? "other"));
      audio.tracks(driving ? trackSpeed(spec, play.car) : undefined);
      audio.rolling(driving ? rollingNoise(spec, play.car, surface) : undefined);
      audio.squeal(driving && options.effectsPart.on ? wheels.slide : undefined);
    },

    /** REQ-030: hold R in the car or within 4 m of it: from 0 to 100 % in 3 s. */
    repair: ({ seconds, view }: Pick<PlayerMoment, "seconds" | "view">) => {
      repairing =
        game.rules.repair &&
        repairPressed(who) &&
        canBreak() &&
        !own.busy &&
        !play.chute &&
        canRepair(
          view,
          distanceToCar(play.walker, play.car, play.vehicle.spec),
          play.session.wreck !== undefined,
        );
      const done = stepRepair(play.session.damage, repairCarry, seconds, repairing);
      repairCarry = done.carry;
      if (done.fraction === 0) return;
      play.session = { ...play.session, damage: done.damage };
      // The next picture shows the rest of the damage with it.
      play.vehicle.restore(done.fraction);
    },
  };
}
export type Driving = ReturnType<typeof createDriving>;
