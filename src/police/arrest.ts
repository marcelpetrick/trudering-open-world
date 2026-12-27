// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The arrest scene (REQ-061) as a play without a stage: who gets out, where everybody stands, and
 * what is heard. Three acts: the officers run up while the player's figure gets out, they beat it
 * up as in a cartoon, and they go back while it sits, shakes its head and gets up. Each act has a
 * time limit, so the scene always ends. arrestStage.ts shows it. It has no scene and no page.
 */
import { createFigurePose, type FigurePose } from "../character/pose";
import {
  blendWalker,
  RUN_SPEED,
  spawnWalker,
  STEP,
  stepWalker,
  type WalkerState,
  type WalkerWorld,
} from "../game/walker";
import { createRng } from "../rng";
import {
  DIZZY_LINES,
  EXCUSE_LINES,
  FIGURE_LINES,
  GOODBYE_LINE,
  OFFICER_LINES,
  PULL_LINE,
} from "./arrestLines";
import {
  doorPose,
  HIT,
  pulledPose,
  pullPose,
  recoverPose,
  smooth,
  staggerPose,
  swingPose,
} from "./arrestPoses";
import { apart, findFootpath, lengthOf, type Spot } from "./footpath";
import { HALF_WIDTH } from "./space";

/** Two officers of the nearest police car and two of the second one. */
export const MOST_OFFICERS = 4;
/** Radius of an officer and the space that they keep around it (m). */
export const OFFICER_RADIUS = 0.3;

/** Times in seconds and lengths in metres; first guesses for the owner to judge (A-61). */
export const SCENE = {
  /** The figure begins to get out, and takes this long; the officers the same. */
  figureOut: 0.2,
  outTime: 0.9,
  /** An officer pulls so long before the figure comes out of a tank (REQ-095). */
  pull: 0.6,
  doorTime: 0.5,
  /** Each officer gets out this much later than the one before. */
  apart: 0.15,
  /** The longest run up, the beating, the time on the ground, getting up, and the longest way back. */
  approachMost: 4.3,
  beat: 3.2,
  sit: 1.6,
  rise: 1,
  backMost: 4.5,
  /** The figure falls this long before the end of the beating. */
  fall: 0.9,
  /** The officers want to be there in this time, but no slower and no faster than this (m/s). */
  walkTime: 2.4,
  slowest: 1.7,
  /** One swing of the baton. */
  swing: 0.62,
  /** They stand this far from the figure. */
  reach: 0.85,
  /** A second car this near sends two officers, or one. */
  nearCar: 12,
  farCar: 14,
  /** The figure makes an excuse this long after the start. */
  excuse: 1.6,
  /** A line stays this long. */
  bubble: 1.5,
  /** The scene begins this long after the catch at the latest, also when a car still rolls. */
  settle: 2,
  /** No scene is longer. With settle it stays within POLICE.sceneMost. */
  longest: 12,
} as const;

/** Nobody says more lines of one list in a scene; each list is longer than that. */
const MOST_LINES = 3;

interface Pose extends Spot {
  readonly heading: number;
}

/** An officer who has run to a tank before the scene. */
export interface Outside {
  readonly at: Pose;
  /** The place of their car in `cars`, or -1 when it has gone. */
  readonly car: number;
  /** They stand at the hull and pull the figure out. */
  readonly pulls: boolean;
}

/** Where the scene takes place. */
export interface ArrestSetting {
  /** Where the figure stands. */
  readonly figure: Pose;
  /** Its seat, and how high that is above the ground; without it the player was on foot. */
  readonly from?: (Spot & { readonly height: number }) | undefined;
  /** The police cars, the nearest first. */
  readonly cars: readonly Pose[];
  /** True where an officer has room now, with `margin` metres more around them than they need. */
  readonly free: (x: number, z: number, margin: number) => boolean;
  /** An officer who is on foot already (REQ-095): the first one of the scene. */
  readonly outside?: Outside | undefined;
  /** Where the camera stands: nobody blocks its view while there is another place. */
  readonly viewer?: Spot | undefined;
}

/** Something to hear or to see in this step. */
export type ArrestCue =
  | { readonly kind: "thump" | "dust" | "whistle"; readonly x: number; readonly z: number }
  | { readonly kind: "shout"; readonly x: number; readonly z: number; readonly line: string };

export type ArrestAct = "approach" | "beat" | "back";

/** Somebody as drawn now. */
export interface Player3D extends Pose {
  readonly y: number;
  readonly pose: FigurePose;
  readonly shown: boolean;
  /** Stars fly round the head. */
  readonly dizzy: boolean;
  /** The line in the bubble over the head. */
  readonly line: string | undefined;
}

interface Officer {
  walker: WalkerState;
  before: WalkerState;
  /** The way from the door to the figure, and how far along it they are (m). */
  readonly way: readonly Spot[];
  readonly length: number;
  readonly speed: number;
  along: number;
  /** The seat behind the door, and how far out of the car they are, from 0 to 1. */
  readonly seat: Spot;
  out: number;
  readonly delay: number;
  readonly pose: FigurePose;
  frame: ReturnType<typeof blendWalker> | undefined;
  line: string | undefined;
  lineUntil: number;
}

/** The doors of a police car: to its left (1) or right (-1), and how far ahead of its middle. */
export const DOORS = [
  [1, 0.35],
  [-1, 0.35],
  [1, -0.6],
  [-1, -0.6],
] as const;
/** Places round the figure, and how far apart (rad) two officers stand at least. */
const PLACES = 12;
const ELBOW_ROOM = 0.95;
/** The seats are this far (m) from the middle of the car. */
export const SEAT_SIDE = 0.45;
/** A way is planned with this much more room (m), so that nobody stops at a corner that they pass. */
export const WAY_MARGIN = 0.1;
/** An officer gets out this far from the side of the car: clear of the margin, not on its limit. */
export const DOOR_GAP = OFFICER_RADIUS + WAY_MARGIN + 0.03;
/** Closer than this to the direction of the camera (a cosine), an officer hides the figure. */
const IN_VIEW = 0.75;
const BLOCKED_VIEW = 100;
/** Nobody walks closer than this past the camera (m). */
const LENS = 0.9;
/** Tries to find a way for one door. */
const TRIES = 2;
/** An officer who is outside looks for a seat in the nearest cars only. */
const HOMES = 3;
/** The arms of the officer who pulls go up in this time (s), and down after the figure is out. */
const REACH = 0.25;

const headingTo = (from: Spot, to: Spot) => Math.atan2(to.x - from.x, to.z - from.z);
const between = (a: number, b: number, t: number) => a + (b - a) * t;

/** The place `along` metres down a way. */
export function placeOn(way: readonly Spot[], along: number): Spot {
  let left = along;
  for (let i = 1; i < way.length; i++) {
    const [from, to] = [way[i - 1] as Spot, way[i] as Spot];
    const length = apart(from, to);
    if (left <= length) {
      const t = left / length;
      return { x: between(from.x, to.x, t), z: between(from.z, to.z, t) };
    }
    left -= length;
  }
  return way.at(-1) as Spot;
}

export function createArrest({
  heightAt,
  seed,
}: {
  readonly heightAt: (x: number, z: number) => number;
  readonly seed: number;
}) {
  const random = createRng(seed);
  let setting: ArrestSetting | undefined;
  let act: ArrestAct = "approach";
  /** Seconds since the start of the scene and of the act. */
  let clock = 0;
  let inAct = 0;
  let officers: Officer[] = [];
  let stand: WalkerState | undefined;
  let figureLine: string | undefined;
  let figureUntil = 0;
  let cues: ArrestCue[] = [];
  const figurePose = createFigurePose();

  /** Where the walker's own step puts an officer: on their way, see walk. */
  let place: Spot = { x: 0, z: 0 };
  const world: WalkerWorld = { resolve: () => place, heightAt };
  /** Of each list, the lines of this round that were not said yet, and all that were said. */
  const rounds = new Map<readonly string[], { left: readonly string[]; said: readonly string[] }>();
  /** Every line of a list comes once before one comes again, and none soon after itself. */
  const pick = (lines: readonly string[]) => {
    const { left, said } = rounds.get(lines) ?? { left: [], said: [] };
    const now = left.length > 0 ? left : lines;
    const recent = said.slice(-MOST_LINES);
    const free = now.filter((line) => !recent.includes(line));
    const line = free[random.int(free.length)] as string;
    rounds.set(lines, { left: now.filter((other) => other !== line), said: [...recent, line] });
    return line;
  };

  /** The officers who have a free door, a free place beside the figure and a way in between. */
  function callOut({ figure, cars, free, viewer, outside }: ArrestSetting): Officer[] {
    const squares = new Map<number, boolean>();
    const clear = (x: number, z: number) =>
      apart({ x, z }, figure) >= SCENE.reach - 0.15 &&
      (!viewer || apart({ x, z }, viewer) >= LENS) &&
      free(x, z, WAY_MARGIN);
    const turns = Array.from({ length: PLACES }, (_, i) => (i * 2 * Math.PI) / PLACES);
    /** How much a place costs beside the way there (m). */
    const blocksView = (turn: number) =>
      viewer && Math.cos(turn - headingTo(figure, viewer)) > IN_VIEW ? BLOCKED_VIEW : 0;
    const taken: number[] = [];
    const found: Officer[] = [];
    /** The doors of a car with room before them, and the seats behind them. */
    const doorsOf = (car: Pose) => {
      const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
      const at = (side: number, ahead: number): Spot => ({
        x: car.x + side * cos + ahead * sin,
        z: car.z - side * sin + ahead * cos,
      });
      return DOORS.map(([side, ahead]) => ({
        door: at(side * (HALF_WIDTH + DOOR_GAP), ahead),
        seat: at(side * SEAT_SIDE, ahead),
      })).filter(({ door }) => clear(door.x, door.z));
    };
    /** A way to a place beside the figure that nobody else has; it takes the place. */
    function wayUp(from: Spot): Spot[] | undefined {
      const places = turns
        .filter((turn) => taken.every((other) => Math.cos(turn - other) < Math.cos(ELBOW_ROOM)))
        .map((turn) => ({
          turn,
          x: figure.x + Math.sin(turn) * SCENE.reach,
          z: figure.z + Math.cos(turn) * SCENE.reach,
        }))
        .filter(({ x, z, turn }) => clear(x, z) && (found.length < 2 || blocksView(turn) === 0))
        .sort((a, b) => apart(from, a) + blocksView(a.turn) - apart(from, b) - blocksView(b.turn))
        .slice(0, TRIES);
      for (const { x, z, turn } of places) {
        const way = findFootpath(from, { x, z }, clear, squares);
        if (!way) continue;
        taken.push(turn);
        return way;
      }
      return undefined;
    }
    function join(
      { x, z, heading }: Pose,
      { way, seat, along, out, delay }: Pick<Officer, "way" | "seat" | "along" | "out" | "delay">,
    ) {
      const length = lengthOf(way);
      const walker = spawnWalker(x, z, heading, world);
      found.push({
        walker,
        before: walker,
        way,
        length,
        speed: Math.min(RUN_SPEED, Math.max(SCENE.slowest, (length - along) / SCENE.walkTime)),
        along,
        seat,
        out,
        delay,
        pose: createFigurePose(),
        frame: undefined,
        line: undefined,
        lineUntil: 0,
      });
    }
    /** The seat to which an officer on foot goes back in the end: in their own car, if they can. */
    function homeFor({ at, car }: Outside) {
      const own = cars[car];
      const homes = [...(own ? [own] : []), ...cars.filter((other) => other !== own)];
      for (const home of homes.slice(0, HOMES)) {
        for (const { door, seat } of doorsOf(home)) {
          const way = findFootpath(door, at, clear, squares);
          if (way) return { car: home, seat, way };
        }
      }
      return undefined;
    }
    /** The officer who is on foot already: from their door to where they are, and on to the figure. */
    function fetch(who: Outside) {
      const { at } = who;
      const home = homeFor(who);
      const back = home?.way ?? [{ x: at.x, z: at.z }];
      const beside = apart(at, figure) <= SCENE.reach + WAY_MARGIN;
      if (beside) taken.push(headingTo(figure, at));
      const on = beside ? undefined : wayUp(at);
      // Without a car they stay where they are.
      join(at, {
        way: [...back, ...(on ?? []).slice(1)],
        seat: home?.seat ?? at,
        along: lengthOf(back),
        out: 1,
        delay: -SCENE.doorTime,
      });
      return home;
    }

    const home = outside && fetch(outside);
    cars.slice(0, 2).forEach((car, index) => {
      const away = apart(car, figure);
      let wanted = index === 0 || away <= SCENE.nearCar ? 2 : away <= SCENE.farCar ? 1 : 0;
      if (car === home?.car) wanted -= 1;
      for (const { door, seat } of doorsOf(car)) {
        if (wanted === 0 || found.length === MOST_OFFICERS) break;
        if (home && apart(home.seat, seat) < SEAT_SIDE) continue;
        const way = wayUp(door);
        if (!way) continue;
        const heading = headingTo(car, door);
        join(
          { ...door, heading },
          { way, seat, along: 0, out: 0, delay: found.length * SCENE.apart },
        );
        wanted -= 1;
      }
    });
    return found;
  }

  /** Moves an officer along their way, forwards (1) or back (-1), or lets them face a place. */
  function walk(
    officer: Officer,
    { figure, free }: ArrestSetting,
    towards: 1 | -1,
    face: Spot = figure,
  ) {
    const { way, length, walker, speed } = officer;
    const goal = towards > 0 ? length : 0;
    const left = Math.abs(goal - officer.along);
    // They start and stop within a step or two.
    const pace = Math.min(speed, 0.6 + 4 * left) * STEP;
    const next = officer.along + towards * Math.min(left, pace);
    const spot = placeOn(way, next);
    const moves = left > 0 && free(spot.x, spot.z, 0);
    if (moves) officer.along = next;
    const yaw = moves ? headingTo(walker, spot) : headingTo(walker, face);
    officer.before = walker;
    // The walker's own step turns the body and sets the feet; the way gives the place.
    const input = { forward: moves ? speed / RUN_SPEED : 0.01, strafe: 0, run: true };
    place = moves ? spot : walker;
    officer.walker = stepWalker(walker, input, yaw, world);
  }

  function say(officer: Officer | undefined, line: string, { figure }: ArrestSetting) {
    const until = clock + SCENE.bubble;
    if (officer) {
      officer.line = line;
      officer.lineUntil = until;
    } else {
      figureLine = line;
      figureUntil = until;
    }
    const { x, z } = officer?.walker ?? figure;
    cues.push({ kind: "shout", x, z, line });
  }

  function enter(next: ArrestAct) {
    act = next;
    inAct = 0;
  }

  const passed = (time: number) => inAct >= time && inAct - STEP < time;

  /** The figure begins to get out: at once, or when the officer at the hull has pulled. */
  const leaves = ({ outside }: ArrestSetting) => (outside?.pulls ? SCENE.pull : SCENE.figureOut);
  /** How far the arms of the officer who pulls are up, from 0 to 1. */
  const pullOf = (index: number, now: number) => {
    if (index > 0 || act !== "approach" || !setting?.outside?.pulls) return 0;
    return smooth(now / REACH) * (1 - smooth((now - SCENE.pull - SCENE.outTime / 2) / REACH));
  };

  function approach(now: ArrestSetting) {
    if (passed(0.5)) say(officers[0], now.outside?.pulls ? PULL_LINE : pick(OFFICER_LINES), now);
    if (passed(SCENE.excuse)) say(undefined, pick(EXCUSE_LINES), now);
    let there = inAct >= leaves(now) + SCENE.outTime;
    officers.forEach((officer, index) => {
      const since = inAct - officer.delay;
      officer.out = Math.min(1, Math.max(0, since / SCENE.doorTime));
      const pulls = pullOf(index, inAct) > 0;
      if (officer.out === 1) walk(officer, now, 1, pulls ? now.from : now.figure);
      if (officer.along < officer.length) there = false;
    });
    if (there || inAct >= SCENE.approachMost) enter("beat");
  }

  /** Where an officer is in their swing, from 0 to 1, or undefined before the first one. */
  const swingOf = (index: number) => {
    const since = inAct - (index * SCENE.swing) / Math.max(2, officers.length);
    return since < 0 ? undefined : (since / SCENE.swing) % 1;
  };

  function beat(now: ArrestSetting) {
    const { figure } = now;
    officers.forEach((officer, index) => {
      walk(officer, now, 1);
      const share = swingOf(index);
      if (share === undefined || officer.along < officer.length) return;
      const before = share - STEP / SCENE.swing;
      if (share < HIT || before >= HIT) return;
      cues.push({ kind: "thump", x: figure.x, z: figure.z });
    });
    if (Math.floor(inAct / 0.12) > Math.floor((inAct - STEP) / 0.12)) {
      const turn = random.next() * 2 * Math.PI;
      const [x, z] = [figure.x + 0.5 * Math.sin(turn), figure.z + 0.5 * Math.cos(turn)];
      cues.push({ kind: "dust", x, z });
    }
    if (passed(0.2)) say(undefined, pick(FIGURE_LINES), now);
    if (passed(1)) say(officers.at(-1), pick(OFFICER_LINES), now);
    if (passed(1.3)) say(undefined, pick(FIGURE_LINES), now);
    if (passed(2.4)) say(undefined, pick(FIGURE_LINES), now);
    if (inAct >= SCENE.beat) enter("back");
  }

  function goBack(now: ArrestSetting) {
    const { x, z } = now.figure;
    if (passed(STEP)) {
      cues.push({ kind: "whistle", x, z });
      say(officers[0], GOODBYE_LINE, now);
    }
    if (passed(0.8)) say(undefined, pick(DIZZY_LINES), now);
    let gone = inAct >= SCENE.sit + SCENE.rise;
    for (const officer of officers) {
      if (inAct < officer.delay + 0.3) walk(officer, now, 1);
      else if (officer.along > 0) walk(officer, now, -1);
      else officer.out = Math.max(0, officer.out - STEP / SCENE.doorTime);
      if (officer.out > 0) gone = false;
    }
    if (gone || inAct >= SCENE.backMost) stop();
  }

  function stop() {
    setting = undefined;
    officers = [];
    stand = undefined;
    figureLine = undefined;
  }

  const lineOf = (line: string | undefined, until: number) => (clock < until ? line : undefined);

  function drawOfficer(officer: Officer, index: number, t: number): Player3D {
    const { walker, before, seat, out, pose } = officer;
    officer.frame = blendWalker(before, walker, t, officer.frame);
    const { frame } = officer;
    const share = act === "beat" ? swingOf(index) : undefined;
    const pull = pullOf(index, inAct + (t - 1) * STEP);
    if (share !== undefined && officer.along >= officer.length) swingPose(frame.pose, share, pose);
    else if (pull > 0) pullPose(frame.pose, pull, pose);
    else doorPose(frame.pose, out, pose);
    const inward = smooth(out);
    const line = lineOf(officer.line, officer.lineUntil);
    return {
      x: between(seat.x, frame.x, inward),
      y: frame.figureY,
      z: between(seat.z, frame.z, inward),
      heading: frame.heading,
      pose,
      shown: out > 0,
      dizzy: false,
      line,
    };
  }

  return {
    get running(): boolean {
      return setting !== undefined;
    },
    get act(): ArrestAct | undefined {
      return setting && act;
    },
    /** Seconds since the start. */
    get seconds(): number {
      return clock;
    },
    /** The figure is out of its vehicle. */
    get out(): boolean {
      return setting !== undefined && (act !== "approach" || inAct > leaves(setting));
    },
    /** Begins the scene, unless no officer gets to the figure. */
    start(at: ArrestSetting): boolean {
      stop();
      officers = callOut(at);
      if (officers.length === 0) return false;
      setting = at;
      clock = 0;
      enter("approach");
      const { x, z, heading } = at.figure;
      stand = spawnWalker(x, z, heading, world);
      return true;
    },
    /** One fixed step of 1/60 s. Returns what is heard and seen in it. */
    step(): readonly ArrestCue[] {
      if (!setting) return [];
      cues = [];
      clock += STEP;
      inAct += STEP;
      if (act === "approach") approach(setting);
      else if (act === "beat") beat(setting);
      else goBack(setting);
      return cues;
    },
    /** Breaks the scene off. */
    stop,
    /** The officers, `t` of a step after the one before the last. */
    get officers(): readonly Player3D[] {
      return officers.map((officer, index) => drawOfficer(officer, index, 1));
    },
    drawOfficers(t: number): readonly Player3D[] {
      return officers.map((officer, index) => drawOfficer(officer, index, t));
    },
    /** The player's figure while the scene runs. */
    figure(t: number): Player3D | undefined {
      if (!setting || !stand) return undefined;
      const { figure, from } = setting;
      const now = inAct + (t - 1) * STEP;
      const ground = heightAt(figure.x, figure.z);
      let place = { x: figure.x, y: ground, z: figure.z };
      let shown = true;
      const pose = blendWalker(stand, stand, 0).pose;
      if (act === "approach") {
        const share = from ? Math.min(1, Math.max(0, (now - leaves(setting)) / SCENE.outTime)) : 1;
        if (from) {
          const way = smooth(share);
          // From a high vehicle it is a jump: over the edge first, then down.
          const drop = from.height * (1 - share * share) + 0.9 * from.height * share * (1 - share);
          place = {
            x: between(from.x, figure.x, way),
            y: ground + drop,
            z: between(from.z, figure.z, way),
          };
          shown = share > 0;
        }
        (setting.outside?.pulls ? pulledPose : doorPose)(pose, share, figurePose);
      } else if (act === "beat") {
        const fall = (now - SCENE.beat + SCENE.fall) / (0.6 * SCENE.fall);
        staggerPose(pose, now, fall, figurePose);
      } else {
        recoverPose(
          pose,
          now,
          Math.min(1, Math.max(0, (now - SCENE.sit) / SCENE.rise)),
          figurePose,
        );
      }
      return {
        ...place,
        heading: figure.heading,
        pose: figurePose,
        shown,
        dizzy: (act === "beat" && now > 1) || (act === "back" && now < SCENE.sit + 0.5),
        line: lineOf(figureLine, figureUntil),
      };
    },
  };
}

export type Arrest = ReturnType<typeof createArrest>;
