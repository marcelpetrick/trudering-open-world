// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police in the game (REQ-051, REQ-061): the chase, the arrest scene, and what the player sees and
 * hears of both. The rules are in patrol.ts, custody.ts and arrest.ts. An error stays here (REQ-080):
 * the player is free where they are, and the police start again. So `patrol` and `custody` do not live
 * as long as the game: read them each time.
 */
import type { Camera, Object3D } from "three";
import { soundMode } from "../audio/bridge";
import type { GameAudio } from "../audio/facade";
import { travelOf } from "../cars/collision";
import type { CarEffects } from "../fx";
import type { createGuard } from "../guard";
import { blanketOf, type BodiesNow } from "../game/bodies";
import type { Moment } from "../game/frame";
import { START_MODE, type ModeState } from "../game/mode";
import type { GameOptions } from "../game/options";
import { figureOut, type Play } from "../game/play";
import { onFoot, playerEar, type PlayerPlace } from "../game/playerPlace";
import { STEP } from "../game/walker";
import type { Footing } from "../game/walkerPlace";
import type { PeopleScene } from "../npc/scene";
import { endPicnic } from "../picnic/state";
import type { Solids } from "../plane/solids";
import type { PointXZ } from "../street/posts";
import type { createPoliceBanner } from "../ui/policeBanner";
import { createArrest, type ArrestCue, type Outside, type Player3D } from "./arrest";
import { arrestRoom, arrestSetting } from "./arrestPlace";
import type { createArrestStage } from "./arrestStage";
import { pickView } from "./arrestView";
import type { HitKind } from "./chase";
import type { ChecksView, CheckNews } from "./checks/checks";
import { createCustody, type Custody } from "./custody";
import type { PolicePose } from "./drive";
import type { Grab, GrabView } from "./grab";
import type { createPoliceModel } from "./model";
import { createPatrol, type Parked, type Patrol } from "./patrol";
import { apart } from "./footpath";
import { POLICE, steps } from "./rules";
import { longerBy } from "./space";
import { bodyOf, PARKED_SLOT, type Squad } from "./squad";
import { wrapAngle } from "./steer";

/** Half the width of somebody on foot, for the traffic that waits for them. */
const HALF_BODY = 0.35;
/** The people around look at the scene again after so many steps (REQ-028). */
const ALARM_STEPS = 120;
/**
 * CR-09: officers stay so much farther (m) from a fence than from a wall. So nobody gets out behind a
 * fence that touches the side of their car: its door is there, but the place before it is not free.
 */
const TO_FENCE = 0.05;
/** Slower than this (m/s) everybody stands, and the scene may begin. */
const STANDS = 0.2;

type Spot = Pick<PlayerPlace, "x" | "z">;
type View = ReturnType<typeof pickView>;

/** What the police need of the game. */
export interface PoliceGame {
  readonly guard: Pick<ReturnType<typeof createGuard>, "part">;
  readonly play: Play;
  readonly player: () => PlayerPlace;
  readonly npcs: Pick<PeopleScene, "part" | "now" | "cars" | "everybody">;
  readonly world: {
    readonly heightAt: (x: number, z: number) => number;
    readonly area: { readonly contains: (x: number, z: number) => boolean };
  };
  readonly solids: Pick<Solids, "prepare" | "touch">;
  readonly bodiesNow: BodiesNow;
  readonly footing: Pick<Footing, "hasRoom" | "canReach">;
  readonly gameOptions: { readonly current: Pick<GameOptions, "policeChases" | "arrestScene"> };
  readonly rules: { readonly police: boolean };
  /** The sound of now: after an error there is a new one. */
  readonly audio: Pick<GameAudio, "siren" | "setMode" | "crash" | "shout">;
  /** How loud a sound from a place is for the player, 0 to 1. */
  readonly level: (x: number, z: number) => number;
  readonly effects: Pick<CarEffects, "dust">;
  readonly camera: Pick<Camera, "position">;
  /** The player's figure in the scene. */
  readonly figure: Pick<Object3D, "visible" | "position" | "rotation">;
  readonly sight: { readonly canSee: (x: number, z: number) => boolean };
  /** A car runs into a post (REQ-041). */
  readonly knock: (point: PointXZ, normal: PointXZ, push: number, travel: PointXZ) => unknown;
  readonly dismount: () => void;
  readonly placeWalker: (spot: Spot, heading: number) => void;
  readonly setMode: (mode: ModeState) => void;
  /** Puts the camera at a view. */
  readonly watch: (view: View) => void;
}

/** What is made while the game loads; without lanes there is no chase and nothing of it. */
export interface PoliceParts {
  readonly squad: Squad | undefined;
  readonly model: ReturnType<typeof createPoliceModel> | undefined;
  readonly stage: ReturnType<typeof createArrestStage> | undefined;
  readonly banner: ReturnType<typeof createPoliceBanner> | undefined;
}

/** The speed checks (REQ-094) as the chase needs them; they load late (checks/inGame.ts). */
export interface StreetChecks extends Parked {
  /** One fixed step, after that of the player's vehicle. */
  step(view: ChecksView): CheckNews | undefined;
  /** Where the officer of the open check stands (REQ-098). */
  officer?(): Spot | undefined;
  /** How strong the red flash on the screen is, 0 to 1. */
  flash(): number;
  /** The police start again: no check is open. */
  clear(): void;
}

/** What the police have to do with one player (REQ-104): how they hold them, and what they hear. */
export interface PoliceCase {
  /** The arrest scene runs or the police ask: the player can do nothing. */
  readonly busy: boolean;
  /** The police cars have stopped the vehicle of the player. */
  readonly stopped: boolean;
  /** The police hold the vehicle, the arrest scene runs, or they ask. */
  readonly holds: boolean;
  /** The player's figure is out of the vehicle in the running scene. */
  readonly out: boolean;
  /** What the officer at a tank does, while one is out of their car. */
  readonly atTank: Exclude<TankOfficer["state"], "watch"> | undefined;
  /** The vehicle of the player is off the map since a wrong answer (REQ-100). */
  readonly tookVehicle: boolean;
  readonly custody: Pick<Custody, "breakOff"> | undefined;
  /** The player's figure in the running scene, as drawn. */
  readonly arrested: Player3D | undefined;
  /** REQ-051: a hit of the player's car; the fourth one within 30 s starts a police chase. */
  hit(kind: HitKind, id: number): void;
  /** REQ-067: the player's vehicle comes down on the police car with this place in `patrol.boxes`. */
  land(id: number, speed: number): void;
  /** REQ-098: the police cars that stand without an officer, which the player can take. */
  empty(): readonly { readonly slot: number; readonly box: ReturnType<typeof bodyOf> }[];
  /** REQ-098: the player drives off with one of them. */
  takeAway(slot: number): void;
  /** REQ-098: where the officers are: in their cars, at a speed check and at a tank. */
  officers(): readonly Spot[];
  /** REQ-098: an officer has seen the player take a car. */
  alarm(): void;
}

/** The police have nothing to do with this player. */
const NO_CASE: PoliceCase = {
  ...{ busy: false, stopped: false, holds: false, out: false, atTank: undefined },
  ...{
    tookVehicle: false,
    custody: undefined,
    arrested: undefined,
    empty: () => [],
    officers: () => [],
  },
  ...{ hit: () => undefined, land: () => undefined },
  ...{ takeAway: () => undefined, alarm: () => undefined },
};

export type OfficerView = Omit<GrabView, "still">;

/** The officer who gets the player out of a tank (REQ-095); they load late (tankOfficer.ts). */
export interface TankOfficer extends Pick<
  Grab,
  "state" | "from" | "holds" | "drawOfficer" | "release" | "reset"
> {
  /** One fixed step before that of the chase. Not `chased`: whoever is out goes back to their car. */
  step(view: OfficerView, chased: boolean): ReturnType<Grab["step"]>;
}

/** The question after a catch (REQ-100); it loads late (quizScene.ts). */
export interface Quiz {
  ask(): void;
  /** The player has the question, or is on the way to the start: no key of the game does anything. */
  readonly open: boolean;
  /** The world stands still. */
  readonly still: boolean;
  /** The vehicle of the player is off the map since a wrong answer. */
  readonly away: boolean;
  /** The time of the pound runs, also when the player has another vehicle by now (REQ-098). */
  readonly impounded: boolean;
  /** Ends the question; the player is free. */
  reset(): void;
}

export function createPoliceScene(game: PoliceGame, { squad, model, stage, banner }: PoliceParts) {
  const { play, player, npcs, world, bodiesNow, figure } = game;
  let patrol: Patrol | undefined;
  let custody: Custody | undefined;
  /** The police cars as drawn, the nearest to the player first. */
  let drawn: readonly PolicePose[] = [];
  /** The view of the running scene, and the player's figure in it as drawn. */
  let view: View | undefined;
  let arrested: Player3D | undefined;
  /** The camera of the scene takes this picture. */
  let films = false;
  let checks: StreetChecks | undefined;
  let officer: TankOfficer | undefined;
  let quiz: Quiz | undefined;
  /** The officer at the tank was in the last picture. */
  let walking = false;
  /** So many steps longer the player reads who got them out. */
  let pulled = 0;
  /** The vehicle of the player at the end of the step before. */
  let before = play.car;
  /** The room for the officers of the checks is that of this step. */
  let fresh = false;
  const arrest = createArrest({ heightAt: world.heightAt, seed: 3 });
  const part = game.guard.part("police", {
    off() {
      // The player is free where they are.
      patrol = custody = undefined;
      drawn = [];
      arrested = view = undefined;
      films = walking = false;
      pulled = 0;
      arrest.stop();
      checks?.clear();
      officer?.reset();
      quiz?.reset();
      game.audio.siren(undefined);
      banner?.show("idle");
      model?.clear();
      if (stage) stage.group.visible = false;
      figure.visible = figureOut(play);
      // The arrest scene stops the engine of the car that the player sits in.
      game.audio.setMode(soundMode(player(), play.vehicle.spec));
    },
    restart: add,
  });
  /** A police car that is done for is one of the wrecks (REQ-039), if there is room for it. */
  const toWreck = (pose: PolicePose): boolean =>
    npcs.part.run(() => {
      const { now } = npcs;
      if (!now?.simulation.wreckRoom()) return false;
      now.overrun([pose]);
      return true;
    }, false);
  function add() {
    if (!squad) return;
    patrol = part.wrap(
      createPatrol(
        squad,
        () => game.rules.police && game.gameOptions.current.policeChases,
        () => checks,
        toWreck,
      ),
      {
        nearestTo: () => [],
        sirens: () => [],
        stopCar: () => undefined,
        takeKnocks: () => [],
        empty: () => [],
      },
    );
    custody = part.wrap(
      createCustody(arrest, () => game.gameOptions.current.arrestScene),
      { step: () => [] },
    );
  }
  add();

  const { hasRoom, canReach } = game.footing;
  const room = arrestRoom(
    (x, z, radius) => hasRoom(x, z, radius, radius + TO_FENCE),
    () => bodiesNow({ without: ["people", "walker", "picnic"] }),
  );
  /** Everybody stands: the scene may begin (REQ-061). */
  const allStand = (police: Patrol) =>
    Math.abs(player().speed) < STANDS && Math.abs(police.pose?.speed ?? 0) < STANDS;

  /** The best view of a figure at a place, clear of walls, trees and vehicles. */
  function viewOf({ x, z }: Spot, police: Patrol) {
    game.solids.prepare(x, z);
    const { car, vehicle } = play;
    const { length, width, height } = vehicle.spec;
    return pickView({
      figure: { x, y: world.heightAt(x, z), z },
      police: police.nearestTo({ x, z })[0] ?? { x, z },
      camera: game.camera.position,
      vehicles: [
        // Cars have a height of their own; a railing and a tree on the ground count as this high.
        ...bodiesNow({ without: ["vehicle", "people", "walker", "picnic"] }).map((box) => ({
          ...box,
          height: box.height ?? 1.6,
        })),
        {
          ...{ x: car.x, z: car.z, heading: car.heading, height },
          ...{ halfLength: length / 2, halfWidth: width / 2 },
        },
      ],
      solid: (px, py, pz, room = 0.3) => game.solids.touch(px, py, pz, room) > 0,
    });
  }

  /** The officer at the tank, if they are out of their car. */
  const seen = (t: number): Player3D | undefined => {
    if (!officer || officer.state === "watch") return undefined;
    const drawn = officer.drawOfficer(t);
    return drawn?.shown ? drawn : undefined;
  };

  /** The same officer for the arrest scene, which goes on with them where they stand. */
  function outside(police: Patrol, cars: readonly PolicePose[]): Outside | undefined {
    const at = seen(1);
    if (!officer || !at || !room.free(at.x, at.z, 0)) return undefined;
    const { from = -1, state } = officer;
    const own = police.places[from];
    return { at, car: cars.findIndex((pose) => pose === own), pulls: state === "pull" };
  }

  /** The place of the scene; on foot the player leaves the pogo stick and the picnic. */
  function placeOf(police: Patrol) {
    const driving = play.mode.ground === "car";
    if (!driving) {
      game.dismount();
      play.picnic = endPicnic(play.picnic);
    }
    room.refresh();
    const cars = police.nearestTo(driving ? play.car : play.walker);
    const setting = arrestSetting({
      walker: play.walker,
      vehicle: driving ? { car: play.car, spec: play.vehicle.spec } : undefined,
      cars,
      free: room.free,
      reaches: canReach(play.car),
      outside: outside(police, cars),
    });
    if (!setting) return undefined;
    const at = viewOf(setting.figure, police);
    // From high above, nobody can walk through the picture.
    const low = at.eye.y < at.target.y + 3;
    return { ...setting, view: at, viewer: low ? at.eye : undefined };
  }

  function playCue({ kind, x, z }: ArrestCue) {
    const level = game.level(x, z);
    if (kind === "dust") game.effects.dust({ x, y: world.heightAt(x, z), z }, 8);
    else if (kind === "thump") game.audio.crash("baton", level);
    else if (kind === "whistle") game.audio.crash("whistle", level);
    else game.audio.shout(0.6 * level);
  }

  /** The player is free beside the vehicle, with the camera on the side where it was. */
  function free({ x, z, heading }: NonNullable<Custody["released"]>) {
    game.placeWalker({ x, z }, heading);
    // Only a scene that ran frees them (custody.ts), and it has its view until then.
    const { eye } = view as View;
    play.orbit = { ...play.orbit, yaw: Math.atan2(x - eye.x, z - eye.z) };
    if (play.mode.ground === "car") game.setMode(START_MODE);
  }

  /** One fixed step of the arrest scene (REQ-061), after the step of the chase. */
  function stepArrest(police: Patrol) {
    // The part can end in the middle of this step (REQ-080).
    const now = custody;
    if (!now) return;
    const before = arrest.running;
    if (before) room.refresh();
    const cues = now.step({
      phase: police.phase,
      standing: () => allStand(police),
      setting: () => {
        const place = placeOf(police);
        view = place?.view;
        return place;
      },
    });
    if (custody !== now) {
      // The scene can have begun after the part went off.
      arrest.stop();
      view = undefined;
      return;
    }
    cues.forEach(playCue);
    const { place, busy, released } = now;
    if (!before && place) officer?.reset();
    // The engine stops and the door opens.
    if (!before && place && play.mode.ground === "car") game.audio.setMode("walk");
    if (!arrest.running && !busy && !released) view = undefined;
    // People nearby stop and watch (REQ-028).
    if (place && Math.round(arrest.seconds / STEP) % ALARM_STEPS === 1) {
      npcs.part.run(() => npcs.now?.simulation.alarm(place.x, place.z), undefined);
    }
    if (released) free(released);
  }

  /** One fixed step of the speed checks (REQ-094), after the vehicle has moved and before the chase. */
  function runChecks(police: Patrol, from: Play["car"]) {
    if (!checks) return;
    const { car, session, vehicle } = play;
    const drives = player().state === "car" && !car.flight && session.wreck === undefined;
    const { length, width } = vehicle.spec;
    const news = checks.step({
      driven: drives
        ? {
            ...{ x: car.x, z: car.z, heading: car.heading, speed: car.speed },
            ...{ halfLength: length / 2, halfWidth: width / 2, from },
          }
        : undefined,
      vehicles: () => [
        ...bodiesNow({
          without: [
            ...(["parked", "police", "people", "walker", "picnic"] as const),
            ...(drives ? (["vehicle"] as const) : []),
          ],
        }),
        ...police.poses.map(bodyOf),
      ],
      people: npcs.everybody,
      phase: police.phase,
      hasPlace: police.places[PARKED_SLOT] === undefined,
      eye: game.camera.position,
      canSee: game.sight.canSee,
    });
    // The next check is too far away for a second hit within the time of one object.
    if (news?.felled) police.hit("camera", 0, true);
    if (news?.ticket) police.call();
  }

  /** One fixed step of the officer at a tank (REQ-095): what they do to the chase. */
  function runOfficer(police: Patrol, from: Play["car"]) {
    if (!officer) return undefined;
    const { car, session, vehicle } = play;
    const chased =
      police.phase === "chasing" &&
      player().state === "car" &&
      Boolean(vehicle.spec.tracks) &&
      !car.flight &&
      session.wreck === undefined;
    if (!chased) {
      // With the last police car they are gone too.
      if (officer.state === "watch" || police.phase === "idle") {
        officer.reset();
        return undefined;
      }
      // The player is caught without an arrest scene: they stay at the hull until the end of it.
      if (officer.state === "pull" && police.phase === "caught") return undefined;
      officer.release();
    }
    const grab = officer.step(
      {
        tank: car,
        yawRate: wrapAngle(car.heading - from.heading) * POLICE.stepsPerSecond,
        vehicles: bodiesNow({ without: ["vehicle", "police", "people", "walker", "picnic"] }),
        cars: police.places.map((pose) => (pose?.dead ? undefined : pose)),
        canSee: game.sight.canSee,
      },
      chased,
    );
    if (grab === "done") pulled = steps(POLICE.noticeTime);
    return grab;
  }

  /** The speed over the ground: the tracks of a tank also run while it pushes a wall. */
  const overGround = (now: PlayerPlace, from: Play["car"]): PlayerPlace => {
    const { car } = play;
    const speed = Math.sign(car.speed) * apart(from, car) * POLICE.stepsPerSecond;
    return { ...now, speed };
  };

  function runPatrol(police: Patrol) {
    const from = before;
    before = play.car;
    fresh = false;
    pulled = Math.max(0, pulled - 1);
    runChecks(police, from);
    const grab = runOfficer(police, from);
    const now = player();
    const driving = now.state === "car";
    const out = seen(1);
    const { phase } = police;
    police.step({
      driving,
      player: driving && play.vehicle.spec.tracks ? overGround(now, from) : now,
      longer: driving ? longerBy(play.vehicle.spec) : 0,
      afoot: onFoot(now),
      hidden: now.state === "inside",
      blanket: blanketOf(play.picnic),
      // The car grid has the parked cars; the people and the blanket come on their own.
      boxes: () => bodiesNow({ without: ["parked", "police", "people", "walker", "picnic"] }),
      people: () => (out ? [...npcs.everybody(), out] : npcs.everybody()),
      traffic: npcs.cars,
      canSee: game.sight.canSee,
      scene: custody?.scene,
      grab,
      waits: officer?.holds,
    });
    // The police cars knock posts over by the rules of the player's car (REQ-041).
    for (const pose of police.poses) {
      if (!pose.post) continue;
      game.knock(pose.post.point, pose.post.normal, pose.post.impactSpeed, travelOf(pose));
    }
    stepArrest(police);
    // REQ-100: the scene or the hold is over. Not when the player turns the chases off.
    if (phase === "caught" && police.phase === "leaving") quiz?.ask();
  }

  return {
    part,
    arrest,
    /** The chase of now, and what follows the catch; undefined without police. */
    get patrol() {
      return patrol;
    },
    get custody() {
      return custody;
    },
    get drawn() {
      return drawn;
    },
    get arrested() {
      return arrested;
    },
    /** Brings the speed checks into the chase; the result takes them out. */
    attach(late: StreetChecks): () => void {
      checks = late;
      return () => {
        checks = undefined;
      };
    },
    /** Brings the officer who gets the player out of a tank; the result takes them out again. */
    attachOfficer(late: TankOfficer): () => void {
      officer = late;
      return () => {
        officer = undefined;
      };
    },
    /** Brings the question after a catch; the result takes it out again. */
    attachQuiz(late: Quiz): () => void {
      quiz = late;
      return () => {
        quiz = undefined;
      };
    },
    /** The world stands still for the question (REQ-100). */
    get asks(): boolean {
      return quiz?.still === true;
    },
    /** The vehicle of the player is off the map since a wrong answer (REQ-100). */
    get tookVehicle(): boolean {
      return quiz?.away === true;
    },
    /** The time of the pound runs: the menu gives no vehicle. */
    get impounded(): boolean {
      return quiz?.impounded === true;
    },
    /** What the officer at a tank does, while one is out of their car. */
    get atTank(): Exclude<TankOfficer["state"], "watch"> | undefined {
      return !officer || officer.state === "watch" ? undefined : officer.state;
    },
    /** How strong the red flash of a speed check on the screen is, 0 to 1. */
    get flash(): number {
      return checks?.flash() ?? 0;
    },
    /** One of the officers, whose shape and material another one can share. */
    officer: stage?.officers[0],
    /** True where an officer has room now. */
    free: (x: number, z: number, margin: number): boolean => {
      if (!fresh) room.refresh();
      fresh = true;
      return room.free(x, z, margin);
    },
    /** The arrest scene runs or the police ask: the player can do nothing. */
    get busy(): boolean {
      return custody?.busy === true || quiz?.open === true;
    },
    /** The police cars have stopped the vehicle of the player. */
    get stopped(): boolean {
      return patrol?.held === true;
    },
    /** The police hold the vehicle, the arrest scene runs, or they ask. */
    get holds(): boolean {
      return custody?.busy === true || patrol?.held === true || quiz?.open === true;
    },
    /** The player's figure is out of the vehicle in the running scene. */
    get out(): boolean {
      return arrest.out;
    },
    /** REQ-051: a hit of the player's car; the fourth one within 30 s starts a police chase. */
    hit(kind: HitKind, id: number) {
      patrol?.hit(kind, id, player().state === "car");
    },
    /** REQ-098: the police cars that stand without an officer, which the player can take. */
    empty: () => {
      const out = officer && officer.state !== "watch" ? officer.from : undefined;
      return (patrol?.empty(out) ?? []).map(({ slot, pose }) => ({ slot, box: bodyOf(pose) }));
    },
    /** REQ-098: the player drives off with one of them. */
    takeAway(slot: number) {
      patrol?.takeAway(slot);
    },
    /** REQ-098: where the officers are: in their cars, at a speed check and at a tank. */
    officers(): readonly Spot[] {
      const inCars = patrol?.nearestTo(player()) ?? [];
      return [...inCars, checks?.officer?.(), seen(1)].filter((one) => one !== undefined);
    },
    /** REQ-098: an officer has seen the player take a car. */
    alarm() {
      patrol?.alarm();
    },
    /** REQ-067: the player's vehicle comes down on the police car with this place in `patrol.boxes`. */
    land(id: number, speed: number) {
      patrol?.land(id, speed);
    },
    /** REQ-104: what the police have to do with this player. They chase only the first one. */
    of(who: { readonly play: Play }): PoliceCase {
      return who.play === play ? this : NO_CASE;
    },
    /** One fixed step of the chase (REQ-051), after the step of the player's car. */
    step: () => {
      part.run(() => {
        if (patrol) runPatrol(patrol);
      }, undefined);
    },
    /** The police cars, their banner and the siren, once per frame. */
    draw: ({ ticks }: Pick<Moment, "ticks">) => {
      if (!patrol) return;
      drawn = patrol.nearestTo(player());
      model?.update(patrol.places, game.camera.position, patrol.flashing, ticks * STEP);
      const out = pulled > 0 && patrol.held;
      banner?.show(patrol.phase, out ? "tank" : patrol.more ? "more" : undefined);
      game.audio.siren(...patrol.sirens(playerEar(player())));
    },
    /**
     * Places the officers and the player's figure of the arrest scene (REQ-061), and gives the figure
     * back to the walker after it. Returns the bodies for which traffic and people make way.
     */
    show({ rest, ticks }: Pick<Moment, "rest" | "ticks">) {
      const before = arrested;
      const share = rest / STEP;
      arrested = arrest.figure(share);
      const walker = arrested ? undefined : seen(share);
      const officers = arrested ? arrest.drawOfficers(share) : walker ? [walker] : [];
      if (arrested) {
        figure.visible = arrested.shown;
        figure.position.set(arrested.x, arrested.y, arrested.z);
        figure.rotation.y = arrested.heading;
      } else if (before) {
        figure.visible = figureOut(play);
      }
      // Also in the picture after they have gone.
      if (arrested ?? before ?? (walker || walking)) {
        stage?.update(officers, arrested, ticks * STEP);
      }
      walking = walker !== undefined;
      const people = arrested ? [...officers, arrested] : officers;
      return people
        .filter(({ shown }) => shown)
        .map(({ x, z, heading }) => {
          return { x, z, heading, speed: 0, halfLength: HALF_BODY, halfWidth: HALF_BODY };
        });
    },
    /** The camera of the scene takes this picture: nobody may stand right before it. */
    get films(): boolean {
      return films;
    },
    /** The camera of the running scene. */
    watch: () => {
      films = view !== undefined;
      if (!view) return;
      game.watch(view);
      // The frame in which the scene ends still shows it; the next one has the normal view.
      if (!custody?.busy) view = undefined;
    },
  };
}

export type PoliceScene = ReturnType<typeof createPoliceScene>;
