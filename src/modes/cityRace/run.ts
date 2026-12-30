// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the race in the game: it reads where the two racers are, hands them their keys while they may
 * drive, keeps the start free of traffic, and says what each half shows. The rules are in race.ts, and
 * what is drawn is in view/.
 */
import type { RaceSound } from "../../audio/raceSound";
import { resume, steer, type RaceKeys, type RaceSet } from "../../input/raceKeys";
import type { OwnId } from "../../input/keyTable";
import type { Person } from "../../players/open";
import type { RaceDesk } from "../../race/desk";
import type { Course, CourseGate, Place } from "./course";
import type { Standing } from "./events";
import { STEPS_PER_SECOND, createCityRace } from "./race";
import type { HudState, PromptId } from "./view/contract";

export interface Racer {
  readonly set: RaceSet;
  readonly player: Pick<Person, "play" | "place" | "actions" | "held" | "gauges">;
  /** The cars of the street that they can take now. */
  readonly taking: { readonly offers: boolean };
  /** Their own vehicle is whole, and so near that they can get in. */
  readonly nearOwn: () => boolean;
}

/** The cars of the traffic, to take them off the start. */
export interface Traffic {
  states(): { readonly cars: readonly (Place & { readonly id: number })[] };
  removeCar(id: number): void;
}

export interface RunHost {
  readonly keys: Pick<RaceKeys, "held">;
  readonly traffic: () => Traffic | undefined;
  /** The garage of the tank (REQ-105), when it has loaded. */
  readonly garage: () => { press(from: Place): boolean; offers(from: Place): boolean } | undefined;
  readonly sound: (sound: RaceSound) => void;
  /** Stops the whole city, or lets it go on. */
  readonly freeze: (still: boolean) => void;
  /** A racer is done: the police want nothing of them any more. */
  readonly endChase: (racer: number) => void;
  /** A racer is done and sits in a vehicle: it goes off the road. */
  readonly leaveRoad: (racer: number) => void;
  /** Nobody races any more. */
  readonly done: (standings: readonly Standing[]) => void;
}

/** So long START stands in the picture (s). */
const START_SHOWS = 1;
/** So many steps the vehicle of who is done brakes, before it goes off the road. */
const ROLLS = 90;
/** The start stays free so far (m) ahead of the line, behind it, and to each side of the middle. */
const FREE = { ahead: 40, behind: 14, aside: 7 } as const;
/** A vehicle that is slower (m/s) stands, and the page says how to get out. */
const STANDS = 0.5;
const KMH = 3.6;
/** On foot the camera of a racer turns after them at this rate (1/s), as there is no mouse. */
const TURNS = 1.8;
/** How it stands behind them: flat, so that the arrow and the sky are in half a picture. */
const ON_FOOT = { pitch: 0.12, distance: 6.5 } as const;
/** No race of another kind shows on a map. */
const NO_MAP = { starts: [], round: undefined } as const;

/** True for a place where the cars wait for START, or on the 40 m ahead of them. */
export function onStart({ gates }: Pick<Course, "gates">, { x, z }: Place): boolean {
  const line = gates[0] as CourseGate;
  const [sin, cos] = [Math.sin(line.heading), Math.cos(line.heading)];
  const [dx, dz] = [x - line.x, z - line.z];
  const ahead = dx * sin + dz * cos;
  const aside = Math.abs(dx * cos - dz * sin);
  return ahead <= FREE.ahead && ahead >= -FREE.behind && aside <= FREE.aside;
}

export function createRun(course: Course, racers: readonly Racer[], host: RunHost) {
  const race = createCityRace(
    course,
    racers.map(({ player }) => player.place()),
  );
  const givingUp = new Set<RaceSet>();
  const begun = new Set<number>();
  /** The steps until the vehicle of a racer leaves the road. */
  const rolls = new Map<number, number>();
  let count: number | undefined;
  /** The clock of a racer may drive: from START until they are done, but for a pause. */
  const free = (at: number) => !race.holds && race.racers[at]?.status === "racing";

  const isPaused = () => race.phase === "paused";
  const footOf = ({ player: { play } }: Racer) =>
    play.mode.ground === "walk" ? play.walker : undefined;
  const desks = racers.map((racer, at): RaceDesk => ({
    running: true,
    get holds() {
      return !free(at);
    },
    offer: undefined,
    // In the race the key opens the garage and nothing else.
    press() {
      const foot = footOf(racer);
      if (foot && free(at)) host.garage()?.press(foot);
      return true;
    },
    close: () => false,
    map: NO_MAP,
  }));

  function letGo() {
    givingUp.clear();
    for (const { player } of racers) player.actions.clear();
  }
  /** What is down already counts from now on, for who still races. */
  function takeKeys() {
    racers.forEach(({ set, player }, at) => {
      if (free(at)) resume(player.actions, host.keys.held(set));
    });
  }
  function keepStartFree() {
    const traffic = host.traffic();
    for (const car of traffic?.states().cars ?? [])
      if (onStart(course, car)) traffic?.removeCar(car.id);
  }

  function turnCamera(racer: Racer) {
    const walker = footOf(racer);
    const { play } = racer.player;
    // Who walks straight towards the eye goes on so: the camera stays.
    if (walker && walker.speed > 0)
      play.orbit.yaw += (TURNS * Math.sin(walker.heading - play.orbit.yaw)) / STEPS_PER_SECOND;
  }
  for (const { player } of racers) player.play.orbit = { ...player.play.orbit, ...ON_FOOT };

  function clearRoad() {
    for (const [at, left] of rolls) {
      if (left > 1) rolls.set(at, left - 1);
      else {
        rolls.delete(at);
        if (!footOf(racers[at] as Racer)) host.leaveRoad(at);
      }
    }
  }

  function promptsOf(racer: Racer, at: number): readonly PromptId[] {
    if (!free(at) || racer.player.held()) return [];
    const { play } = racer.player;
    const foot = footOf(racer);
    if (!foot) return Math.abs(play.car.speed) < STANDS ? ["leave"] : [];
    return [
      ...(racer.nearOwn() || racer.taking.offers ? (["enter"] as const) : []),
      ...(host.garage()?.offers(foot) ? (["garage"] as const) : []),
    ];
  }
  function vehicleOf({ player: { play, gauges } }: Racer): HudState["vehicle"] {
    if (play.mode.ground === "walk" || play.session.wreck !== undefined) return undefined;
    const { car, session, boost } = play;
    return {
      ...{ speed: Math.abs(car.speed) * KMH, health: session.damage.health },
      boost: boost?.reading,
      reload: gauges.read("reload"),
    };
  }
  function bigWord(): HudState["big"] {
    if (race.phase === "paused") return "paused";
    if (race.phase === "countdown") return count;
    return race.phase === "running" && race.seconds < START_SHOWS ? "start" : undefined;
  }

  return {
    get phase() {
      return race.phase;
    },
    get racers() {
      return race.racers;
    },
    get seconds() {
      return race.seconds;
    },
    start() {
      race.start();
    },
    /** A key of a racer goes down or up. */
    key(set: RaceSet, id: OwnId, isDown: boolean) {
      const at = racers.findIndex((racer) => racer.set === set);
      const { player } = racers[at] as Racer;
      if (id === "giveUp") {
        if (isDown) givingUp.add(set);
        else givingUp.delete(set);
      } else if (!isDown || free(at)) steer(player.actions, id, isDown);
    },
    /** Stops everything, or goes on; false when there is nothing to stop. */
    pause(): boolean {
      if (isPaused()) {
        race.resume();
        takeKeys();
      } else {
        race.pause();
        if (!isPaused()) return false;
        letGo();
      }
      host.freeze(isPaused());
      return true;
    },
    /** The window has lost the focus. */
    lost() {
      letGo();
      race.pause();
      if (isPaused()) host.freeze(true);
    },
    /** One fixed step, after everybody has moved. */
    step() {
      racers.forEach(({ player }, at) => {
        player.play.race = desks[at];
      });
      if (race.phase === "grid" || race.phase === "countdown") keepStartFree();
      racers.forEach(turnCamera);
      clearRoad();
      const events = race.step(
        racers.map(({ set, player }) => ({ place: player.place(), givesUp: givingUp.has(set) })),
      );
      for (const event of events) {
        if (event.kind === "count") {
          count = event.left;
          host.sound("count");
        } else if (event.kind === "start") {
          takeKeys();
          host.sound("go");
        } else if (event.kind === "gate" || event.kind === "lap") {
          begun.add(event.racer);
          host.sound("gate");
        } else if (event.kind === "finish" || event.kind === "gaveUp") {
          racers[event.racer]?.player.actions.clear();
          host.endChase(event.racer);
          rolls.set(event.racer, ROLLS);
          if (event.kind === "finish") host.sound("finish");
        } else if (event.kind === "results") host.done(event.standings);
      }
    },
    /** What the half of a racer shows now. */
    hud(at: number): HudState {
      const racer = race.racers[at] as HudState["racer"];
      return {
        ...{ racer, big: bigWord(), laps: course.laps, checkpoints: course.gates.length - 1 },
        ...{ begun: begun.has(at), seconds: race.seconds },
        waiting: racer.status !== "racing" && race.racers.some(({ status }) => status === "racing"),
        prompts: promptsOf(racers[at] as Racer, at),
        vehicle: vehicleOf(racers[at] as Racer),
      };
    },
  };
}
export type Run = ReturnType<typeof createRun>;
