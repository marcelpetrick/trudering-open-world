// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The missions of one game (REQ-050): which errand is offered, the running one, its result and the
 * workshop beside the car. Pure state in fixed 60 Hz steps; the pages and pictures only read `view`.
 */
import type { Rng } from "../rng";
import { errandsFrom, type Checkpoint, type Choice, type Errand, type ErrandId } from "./errands";
import { createGuide, type GuideView } from "./guide";
import { createKeptStreets } from "./keptStreets";
import {
  abortMission,
  acceptMission,
  canAccept,
  missionSeconds,
  missionTarget,
  offerMission,
  stepMission,
  type Mission,
  type MissionPlayer,
} from "./mission";
import { paintShopAt } from "./paint";
import type { Place, Spot } from "./places";
import type { HighScores } from "./score";
import type { StreetSearches } from "./streets";

/** A second press of the errand key within 3 s stops the errand. */
export const CONFIRM_STEPS = 180;
/** The result closes by itself after 12 s. */
export const RESULT_STEPS = 720;
/** Offers and workshops are looked up six times a second. */
const LOOK_STEPS = 10;
/** A pedestrian asks for help within this distance (m) ... */
const ASK_METRES = 3;
/** ... and the task stays open while the pedestrian is not farther away than this (m). */
const KEEP_METRES = 10;
/** A player slower than this (m/s) stands. */
const STAND_SPEED = 0.5;
/**
 * A step follows this many corners of the street network for the next errand of the start place
 * (REQ-073). The shipped map takes 27 such steps, so the errand is ready within half a second.
 */
const SEARCH_CORNERS = 200;
/** They take turns at the start place. The way to school is the task of a pedestrian. */
const HOME_ERRANDS: readonly ErrandId[] = ["bread", "groceries", "medicine"];

/** A pedestrian; a busy one jumps aside and asks nobody. */
export interface Person extends Spot {
  readonly id: number;
  readonly busy: boolean;
}

export interface MissionResult {
  readonly errand: Errand;
  readonly points: number;
  readonly seconds: number;
  /** 0 when the player only jumped or flew: then there is nothing to compare. */
  readonly targetSeconds: number;
  /** The place in the list of high scores, from 1 on; undefined outside the list. */
  readonly rank: number | undefined;
}

/** The latest event, for the text that a screen reader announces. */
export type MissionNews =
  | { readonly kind: "offer"; readonly errand: Errand }
  | { readonly kind: "start"; readonly target: Checkpoint }
  | { readonly kind: "checkpoint"; readonly name: string; readonly next: Checkpoint }
  | { readonly kind: "confirm" }
  | { readonly kind: "aborted" }
  | { readonly kind: "finished"; readonly result: MissionResult }
  | { readonly kind: "workshop"; readonly place: Place };

export interface MissionView {
  readonly phase: "idle" | "offered" | "running" | "finished";
  /** The offered, running or finished errand. */
  readonly errand: Errand | undefined;
  /** Who offers it. */
  readonly from: "home" | "person" | undefined;
  /** The next checkpoint of the running errand. */
  readonly target: Checkpoint | undefined;
  /** What the map points to: the target, or the start place while an errand waits there. */
  readonly goal: Spot | undefined;
  /** Checkpoints reached so far. */
  readonly reached: number;
  /** The clock of the running errand in game time. */
  readonly seconds: number;
  /** The way to the target along the streets; undefined for half a second after a new target. */
  readonly metres: number | undefined;
  readonly route: readonly Spot[] | undefined;
  /** True while a second press stops the errand. */
  readonly confirming: boolean;
  readonly result: MissionResult | undefined;
  /** How the last errand ended; undefined before that and during the next one. */
  readonly ended: "finished" | "aborted" | undefined;
  /** The car repair shop that can paint the car now. */
  readonly workshop: Place | undefined;
  readonly news: MissionNews | undefined;
}

export interface DirectorOptions {
  readonly places: readonly Place[];
  readonly streets: StreetSearches;
  /** The start position of the player. */
  readonly home: Spot;
  readonly rng: Rng;
  readonly scores: HighScores;
  /** The pedestrians now; called only when the player could talk to one. */
  people(): readonly Person[];
}

export interface MissionDirector {
  readonly view: MissionView;
  /** Call it once per fixed step, with the player of that step. */
  readonly step: (player: MissionPlayer) => void;
  /** The errand key: accept, ask and stop, or close the result. */
  readonly press: () => void;
  readonly closeResult: () => void;
  /** The running errand ends at once, as when the player stops it (REQ-100). */
  readonly fail: () => void;
}

const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

export function createDirector(options: DirectorOptions): MissionDirector {
  const { places, home, rng, scores } = options;
  const schools = places.filter(({ kind }) => kind === "school");
  // While the world loads. Later no step searches the whole network (REQ-073).
  const streets = createKeptStreets(options.streets, [home, ...schools.map(({ visit }) => visit)]);
  const guide = createGuide(streets);
  const homeErrands = errandsFrom(home, places, streets);
  const homeIds = HOME_ERRANDS.filter((id) => homeErrands.offered.includes(id));
  const start: Spot | undefined = homeIds.length > 0 ? { x: home.x, z: home.z } : undefined;
  let turn = 0;
  let homeOffer: Mission | undefined;
  /** The next errand of the start place, while the way to its shop is searched in parts. */
  let planned: { readonly choice: Choice; readonly goOn: (corners: number) => boolean } | undefined;
  pickHomeErrand();
  prepareHomeOffer(Infinity);
  /** The pedestrian who talks to the player; without an offer when no school is in reach. */
  let asking: { readonly id: number; readonly offer: Mission | undefined } | undefined;
  let offered: Mission | undefined;
  let running: Mission | undefined;
  let ended: MissionView["ended"];
  let confirmSteps = 0;
  let result: MissionResult | undefined;
  let resultSteps = 0;
  let way: GuideView | undefined;
  let workshop: Place | undefined;
  let news: MissionNews | undefined;
  let last: MissionPlayer | undefined;
  let steps = 0;

  function offer(errand: Errand | undefined): Mission | undefined {
    return errand && offerMission(errand);
  }

  function pickHomeErrand() {
    homeOffer = undefined;
    const id = homeIds[turn % homeIds.length];
    turn += 1;
    const choice = id && homeErrands.pick(id, rng);
    planned = choice && { choice, goOn: streets.prepare(choice.place.visit) };
  }

  function prepareHomeOffer(corners: number) {
    if (!planned?.goOn(corners)) return;
    homeOffer = offerMission(homeErrands.errandTo(planned.choice));
    planned = undefined;
  }

  /** False once the pedestrian is gone, far away or jumps aside, or the start is out of reach. */
  function stillAsks(player: MissionPlayer, people: readonly Person[]): boolean {
    const person = people.find(({ id }) => id === asking?.id);
    if (!person || person.busy || apart(person, player) > KEEP_METRES) return false;
    return !asking?.offer || canAccept(asking.offer, player);
  }

  function personOffer(player: MissionPlayer): Mission | undefined {
    if (player.mode !== "walk" || player.pogo) {
      asking = undefined;
      return undefined;
    }
    const people = options.people();
    if (asking && !stillAsks(player, people)) asking = undefined;
    if (!asking && player.speed < STAND_SPEED) {
      const [person] = people
        .filter((one) => !one.busy && apart(one, player) <= ASK_METRES)
        .toSorted((a, b) => apart(a, player) - apart(b, player));
      if (person) {
        const task = errandsFrom(person, schools, streets).choose("school", rng);
        asking = { id: person.id, offer: offer(task) };
      }
    }
    return asking?.offer;
  }

  function lookForOffer(player: MissionPlayer) {
    const next = homeOffer && canAccept(homeOffer, player) ? homeOffer : personOffer(player);
    if (next && next !== offered) news = { kind: "offer", errand: next.errand };
    offered = next;
  }

  function lookForWorkshop(player: MissionPlayer) {
    const next = paintShopAt(player, places);
    if (next && next !== workshop) news = { kind: "workshop", place: next };
    workshop = next;
  }

  function finish(done: Extract<Mission, { phase: "finished" }>) {
    const { errand, points, seconds, targetSeconds } = done;
    const { id, place } = errand;
    const rank = scores.add({ errand: id, place: place.name, points, seconds, targetSeconds });
    result = { errand, points, seconds, targetSeconds, rank };
    resultSteps = RESULT_STEPS;
    news = { kind: "finished", result };
    ended = "finished";
    running = undefined;
    confirmSteps = 0;
  }

  function stepRunning(mission: Mission, player: MissionPlayer) {
    confirmSteps = Math.max(0, confirmSteps - 1);
    const next = stepMission(mission, player);
    running = next.mission;
    if (next.mission.phase === "finished") finish(next.mission);
    const target = missionTarget(next.mission);
    if (target && next.event === "checkpoint") {
      const { name } = missionTarget(mission) as Checkpoint;
      news = { kind: "checkpoint", name, next: target };
    }
    way = guide.step(player, target);
  }

  function accept(mission: Mission, player: MissionPlayer) {
    const started = acceptMission(mission, player);
    if (started === mission) return;
    running = started;
    if (mission === homeOffer) pickHomeErrand();
    asking = undefined;
    offered = undefined;
    ended = undefined;
    confirmSteps = 0;
    news = { kind: "start", target: missionTarget(started) as Checkpoint };
  }

  function stop(mission: Mission, player: MissionPlayer) {
    if (confirmSteps === 0) {
      confirmSteps = CONFIRM_STEPS;
      news = { kind: "confirm" };
      return;
    }
    abort(mission, player);
  }

  function abort(mission: Mission, player: MissionPlayer) {
    ended = abortMission(mission).phase as "aborted";
    running = undefined;
    confirmSteps = 0;
    way = guide.step(player, undefined);
    news = { kind: "aborted" };
  }

  function phaseNow(): MissionView["phase"] {
    if (running) return "running";
    if (result) return "finished";
    return offered ? "offered" : "idle";
  }

  return {
    get view(): MissionView {
      const target = running && missionTarget(running);
      return {
        phase: phaseNow(),
        errand: (running ?? offered)?.errand ?? result?.errand,
        from: offered && (offered === homeOffer ? "home" : "person"),
        target,
        goal: target ?? start,
        reached: running?.phase === "running" ? running.splits.length : 0,
        seconds: running ? missionSeconds(running) : 0,
        metres: way?.metres,
        route: way?.points,
        confirming: confirmSteps > 0,
        result,
        ended,
        workshop,
        news,
      };
    },
    step(player) {
      last = player;
      prepareHomeOffer(SEARCH_CORNERS);
      const look = steps % LOOK_STEPS === 0;
      steps += 1;
      if (look) lookForWorkshop(player);
      if (running) stepRunning(running, player);
      else if (result) {
        resultSteps -= 1;
        if (resultSteps === 0) result = undefined;
      } else if (look) lookForOffer(player);
    },
    press() {
      if (!last) return;
      if (running) stop(running, last);
      else if (result) result = undefined;
      else if (offered) accept(offered, last);
    },
    closeResult() {
      result = undefined;
    },
    fail() {
      if (running && last) abort(running, last);
    },
  };
}
