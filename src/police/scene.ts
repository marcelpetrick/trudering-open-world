// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police of the city (REQ-051, REQ-061, REQ-104): a case for each player (case.ts), and what they
 * share: ten police cars at most, the speed checks, and the sirens. While both of two players are wanted,
 * the worse one gets more of the ten cars (record.ts). A police car belongs to one case
 * and stays there; for the other players it is solid. An error stays here (REQ-080): the players are
 * free where they are, and the police start again.
 */
import type { Moment, PlayerMoment } from "../game/frame";
import type { Play } from "../game/play";
import { STEP } from "../game/walker";
import { arrestRoom } from "./arrestPlace";
import {
  createCase,
  NO_CASE,
  type CaseParts,
  type OneCase,
  type PoliceCase,
  type PoliceGame,
  type Quiz,
  type Spot,
  type TankOfficer,
} from "./case";
import type { ChasePhase } from "./chase";
import type { ChecksView, CheckNews, Whom } from "./checks/checks";
import type { PolicePose } from "./drive";
import { apart } from "./footpath";
import type { createPoliceModel } from "./model";
import type { Parked, Patrol } from "./patrol";
import { createShares } from "./record";
import { POLICE } from "./rules";
import { bodyOf, PARKED_SLOT, withParked, type Others } from "./slots";

export type { OfficerView, PoliceCase, PoliceGame, Quiz, TankOfficer } from "./case";

/**
 * CR-09: officers stay so much farther (m) from a fence than from a wall. So nobody gets out behind a
 * fence that touches the side of their car: its door is there, but the place before it is not free.
 */
const TO_FENCE = 0.05;
/** From the busiest one down. */
const PHASES: readonly ChasePhase[] = ["chasing", "caught", "leaving"];

/** What is made while the game loads, for the first player and for the city. */
export interface PoliceParts extends CaseParts {
  readonly model: ReturnType<typeof createPoliceModel> | undefined;
}

/** The speed checks (REQ-094) as the chase needs them; they load late (checks/inGame.ts). */
export interface StreetChecks extends Parked {
  /** One fixed step, after those of the vehicles. */
  step(view: ChecksView): readonly CheckNews[];
  /** Where the officer of the open check stands (REQ-098). */
  officer?(): Spot | undefined;
  /** How strong the red flash on the screen of a player is, 0 to 1. */
  flash(who: Whom): number;
  /** The police start again: no check is open. */
  clear(): void;
}

type Places = readonly (PolicePose | undefined)[];
interface Who {
  readonly play: Play;
}
/** A case with its chase in this step; after an error in the middle of it, still the old one. */
type Running = readonly [one: OneCase, patrol: Patrol];

export function createPoliceScene(game: PoliceGame, { model, ...parts }: PoliceParts) {
  const { npcs, bodiesNow } = game;
  let cases: readonly OneCase[] = [];
  let checks: StreetChecks | undefined;
  /** Makes the officer at the tank of a case. */
  let makeOfficer: (() => TankOfficer) | undefined;
  /** The room for the officers of the checks is that of this step. */
  let fresh = false;
  const shares = createShares();
  /**
   * The places with a car since the last picture. The model forgets the dents of a car only when a
   * picture shows its place empty. So no other car gets the place before, however many steps that takes.
   */
  const drawn = new Set<number>();
  const markPlaces = (now: readonly Running[]) => {
    for (const [, { own }] of now)
      own.forEach((pose, slot) => {
        if (pose) drawn.add(slot);
      });
  };
  const part = game.guard.part("police", {
    off() {
      // The cars of whoever has left are gone too.
      cases = cases.filter(({ closed }) => !closed);
      for (const one of cases) one.free();
      checks?.clear();
      game.audio.siren(undefined);
      model?.clear();
    },
    restart() {
      for (const one of cases) one.add();
    },
  });
  /** A police car that is done for is one of the wrecks (REQ-039), if there is room for it. */
  const toWreck = (pose: PolicePose): boolean =>
    npcs.part.run(() => {
      const { now } = npcs;
      if (!now?.simulation.wreckRoom()) return false;
      now.overrun([pose]);
      return true;
    }, false);

  const { hasRoom } = game.footing;
  const room = arrestRoom(
    (x, z, radius) => hasRoom(x, z, radius, radius + TO_FENCE),
    () => bodiesNow({ without: ["people", "walker", "picnic"] }),
  );

  const running = (): Running[] =>
    cases.flatMap((one): Running[] => (one.patrol ? [[one, one.patrol]] : []));
  /** The cars of some cases, each one at its place in the list. */
  function placesOf(some: readonly Running[]): Places {
    const [first = [], ...more] = some.map(([, patrol]) => patrol.own);
    if (more.length === 0) return first;
    const all = [first, ...more];
    return Array.from({ length: POLICE.most }, (_, slot) => all.find((own) => own[slot])?.[slot]);
  }
  /** Whose the parked patrol car of a speed check is: the player whose camera is nearest to it. */
  function owner(): OneCase | undefined {
    if (cases.length < 2) return cases[0];
    const car = checks?.car;
    const near = running().filter(([{ closed }]) => !closed);
    if (!car || near.length === 0) return undefined;
    const away = near.map(([{ camera }]) => apart(camera.position, car));
    return near[away.indexOf(Math.min(...away))]?.[0];
  }
  /** The police cars that do not belong to a case, by their places; empty without any. */
  function placesBeside(one: OneCase): Places {
    if (cases.length < 2) return [];
    const places = placesOf(running().filter(([other]) => other !== one));
    const parked = owner() === one ? undefined : checks?.car;
    return parked || places.some(Boolean) ? withParked(places, parked) : [];
  }
  const all = (): Places => (cases.length > 0 ? withParked(placesOf(running()), checks?.car) : []);
  /** The case that has the car at a place now. */
  const caseAt = (slot: number) => running().find(([, patrol]) => patrol.own[slot])?.[0] ?? owner();

  function join(host: PoliceGame, own: CaseParts): OneCase {
    const one: OneCase = createCase(host, own, {
      ...{ part, room, wreck: toWreck },
      parked: () => (owner() === one ? checks : undefined),
      fellows: {
        places: () => placesBeside(one),
        lose: (slot, pose) => caseAt(slot)?.patrol?.lose(slot, pose) === true,
      },
      officers: (from) =>
        [
          ...running().flatMap(([, patrol]) => patrol.nearestTo(from)),
          checks?.officer?.(),
          ...cases.map((other) => other.officer()),
        ].filter((spot) => spot !== undefined),
      flash: () => checks?.flash(host.who) ?? 0,
    });
    one.setOfficer(makeOfficer?.());
    cases = [...cases, one];
    if (part.on) one.add();
    return one;
  }
  const first = join(game, parts);
  const caseOf = (who: Who) => cases.find(({ play, closed }) => play === who.play && !closed);

  /** One fixed step of the speed checks (REQ-094), after the vehicles have moved and before the chases. */
  function runChecks(now: readonly Running[]) {
    const here = now.filter(([{ closed }]) => !closed);
    if (!checks || here.length === 0) return;
    const players = here.map(([one, patrol]) => one.motorist(patrol));
    // The vehicles of the players come apart from the others as soon as one of them drives.
    const apartFrom = players.some(({ driven }) => driven);
    const news = checks.step({
      players,
      vehicles: () => [
        ...bodiesNow({
          without: [
            ...(["parked", "police", "people", "walker", "picnic"] as const),
            ...(apartFrom ? (["vehicle", "others"] as const) : []),
          ],
        }),
        ...(apartFrom ? here.flatMap(([one], i) => (players[i]?.driven ? [] : [one.box()])) : []),
        ...now.flatMap(([, patrol]) => patrol.poses.map(bodyOf)),
      ],
      people: npcs.everybody,
      hasPlace: all()[PARKED_SLOT] === undefined,
      canSee: game.sight.canSee,
    });
    for (const { who, felled, ticket } of news) {
      const patrol = here.find(([one]) => one.who === who)?.[1];
      // The next check is too far away for a second hit within the time of one object.
      if (felled) patrol?.hit("camera", 0, true);
      if (ticket) patrol?.call();
    }
  }

  /**
   * What the other cases have before anybody moves, so that the order of the list does not count.
   * Undefined while they have nothing: a chase is then the one of a game with one player.
   */
  function lookBeside(now: readonly Running[]) {
    const isActive = ([, patrol]: Running) => patrol.phase !== "idle" || patrol.poses.length > 0;
    markPlaces(now);
    const given = shares.step(
      now.filter(isActive).map(([{ who }, patrol]) => {
        return { id: who.id, points: patrol.points, wanted: patrol.flashing };
      }),
    );
    const others = now.map((entry): Others | undefined => {
      const [one] = entry;
      const beside = now.filter((other) => other !== entry);
      const active = beside.filter(isActive).length;
      const cars = placesBeside(one).filter((pose) => pose !== undefined);
      if (active === 0 && cars.length === 0) return undefined;
      // Who has no chase and no car needs no share yet.
      const { share, more } = given.get(one.who.id) ?? { share: POLICE.most, more: 0 };
      const theirs = beside.flatMap(([, patrol]) =>
        patrol.poses.filter(({ dead }) => !dead),
      ).length;
      return {
        cars,
        taken: (slot) => drawn.has(slot) || placesBeside(one)[slot] !== undefined,
        share,
        least: more > 0 ? more + theirs : 0,
        first: (one.who.id * Math.floor(POLICE.most / 2)) % POLICE.most,
      };
    });
    const people = now.map(([one]) => one.people());
    return now.map((_, i) => ({
      others: others[i],
      folk: people.filter((_, other) => other !== i).flat(),
    }));
  }

  function run() {
    const now = running();
    if (now.length === 0) return;
    fresh = false;
    for (const [one] of now) one.begin();
    runChecks(now);
    const beside = lookBeside(now);
    now.forEach(([one, patrol], i) => {
      const { others, folk } = beside[i] as (typeof beside)[number];
      one.chase(patrol, others, folk);
    });
    for (const [one, patrol] of now) one.hold(patrol);
    // Whoever has left is forgotten with their last police car.
    if (cases.some(({ closed }) => closed))
      cases = cases.filter(({ closed, patrol }) => !closed || patrol?.poses.length);
  }

  return {
    part,
    /** The case of the player that the game starts with; it lives as long as the game. */
    first,
    /** All police cars, each at its place in the list, also a parked one and dead ones. */
    get places(): Places {
      return all();
    },
    /** The bodies of the same cars, for whoever must not drive or walk through them. */
    get boxes() {
      return all().flatMap((pose) => (pose ? [bodyOf(pose)] : []));
    },
    /** The police cars that chase, as drawn. */
    get drawn(): readonly PolicePose[] {
      return cases.flatMap(({ drawn }) => drawn);
    },
    /** The arrest scenes of all players, for the lines that somebody says there. */
    get arrests(): readonly Pick<OneCase, "arrest" | "arrested">[] {
      return cases;
    },
    /** What the busiest chase does. */
    get phase(): ChasePhase {
      return PHASES.find((phase) => cases.some(({ patrol }) => patrol?.phase === phase)) ?? "idle";
    },
    /** The world stands still for a question (REQ-100). */
    get asks(): boolean {
      return cases.some(({ asks }) => asks);
    },
    /** REQ-104: what the police have to do with this player; nothing before they have joined. */
    of: (who: Who): PoliceCase => caseOf(who) ?? NO_CASE,
    /**
     * REQ-104: one more player gets a case. `host` has what is theirs, and `own` the cars, the figures
     * and the banner that only they have (joinCase.ts).
     */
    join: (host: PoliceGame, own: CaseParts): PoliceCase => join(host, own),
    /** The player has left the game: they are free at once, and the police cars drive off. */
    leave(who: Who) {
      caseOf(who)?.close();
    },
    /** Brings the speed checks into the chases; the result takes them out. */
    attach(late: StreetChecks): () => void {
      checks = late;
      return () => {
        checks = undefined;
      };
    },
    /** Brings an officer for each player who gets them out of a tank; the result takes them out. */
    attachOfficer(make: () => TankOfficer): () => void {
      makeOfficer = make;
      for (const one of cases) if (!one.closed) one.setOfficer(make());
      return () => {
        makeOfficer = undefined;
        for (const one of cases) one.setOfficer(undefined);
      };
    },
    /** Brings the question after a catch of this player; the result takes it out again. */
    attachQuiz(late: Quiz, who: Who): () => void {
      const one = caseOf(who);
      one?.setQuiz(late);
      return () => {
        one?.setQuiz(undefined);
      };
    },
    /** One of the officers, whose shape and material another one can share. */
    officer: parts.stage?.officers[0],
    /** True where an officer has room now. */
    free: (x: number, z: number, margin: number): boolean => {
      if (!fresh) room.refresh();
      fresh = true;
      return room.free(x, z, margin);
    },
    /** One fixed step of all chases (REQ-051), after the step of the vehicles. */
    step: () => {
      part.run(run, undefined);
    },
    /** The police cars, the banners and the sirens, once per frame. */
    draw: ({ ticks }: Pick<Moment, "ticks">) => {
      const now = running();
      if (now.length === 0) return;
      for (const [one, patrol] of now) one.draw(patrol);
      const flashes = (slot: number) => caseAt(slot)?.patrol?.flashing === true;
      model?.update(
        all(),
        cases.map(({ camera }) => camera.position),
        flashes,
        ticks * STEP,
      );
      drawn.clear();
      markPlaces(now);
      // Nobody listens where a player was who has left.
      const ears = cases.filter(({ closed }) => !closed).map((one) => one.ear());
      const sirens = now.flatMap(([, patrol]) => patrol.sirens(...ears));
      game.audio.siren(...sirens.sort((a, b) => a - b).slice(0, 2));
    },
    /** The arrest scenes of all cases (case.ts). Returns everybody for whom the city makes way. */
    show: (now: Pick<Moment, "rest" | "ticks">) => cases.flatMap((one) => one.show(now)),
    /** An arrest scene has this camera: nobody may stand right before it. */
    films: (camera: PoliceGame["camera"]) =>
      cases.some((one) => one.films && one.camera === camera),
    /** What the browser tests read (src/game/debug.ts). */
    get values() {
      const { patrol, arrested, drawn } = first;
      return { patrol, arrested, policeDrawn: drawn };
    },
    /** The camera of the running scene, in the view of whom it is about. */
    watch: (_now: PlayerMoment | undefined, { player }: { readonly player: Who }) => {
      caseOf(player)?.watch();
    },
  };
}

export type PoliceScene = ReturnType<typeof createPoliceScene>;
