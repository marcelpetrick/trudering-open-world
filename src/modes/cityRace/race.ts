// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one race for any number of racers, without a picture: the grid, the countdown, the gates of each
 * racer in their order, the laps, the one clock, the pause, giving up, the finish and the results. It runs
 * once for each fixed step of the game, after all racers have moved. It knows places only, so a racer may be
 * on foot or in any vehicle and may change it.
 */
import type { Course, CourseGate, Place } from "./course";
import { crossing } from "./crossing";
import type { CityRaceEvent, Standing } from "./events";

/** The fixed steps of the game; the test compares it with STEP. */
export const STEPS_PER_SECOND = 60;
/** The countdown says 5, 4, 3, 2, 1, one second each, and then START. */
const SECONDS_BEFORE = 5;
/** So long a racer holds the key to give up (A-410). */
export const GIVE_UP_STEPS = 3 * STEPS_PER_SECOND;
/**
 * A longer way in one step (m) is a jump to another place and crosses nothing. Getting into a long vehicle or
 * out of it is shorter, and the fastest vehicle goes about 1 m.
 */
export const LONGEST_WAY = 10;
/** Times are equal to the millionth of a second, so the last digits of a sum decide nothing. */
const PARTS = 1e6;

/** `results`: nobody races any more, so the names may be typed. */
export type RacePhase = "grid" | "countdown" | "running" | "paused" | "results";
export type RacerStatus = "racing" | "finished" | "gaveUp";

/** What the race reads of a racer in each step. */
export interface RacerStep {
  /** Of the figure on foot, else of the vehicle. */
  readonly place: Place;
  /** The key to give up is down. */
  readonly givesUp: boolean;
}

/** What the display and the arrow of a racer read. */
export interface RacerState {
  readonly status: RacerStatus;
  /** Full laps, 0 to 3. */
  readonly laps: number;
  /** The index of the next gate in the course; undefined when the racer is done. */
  readonly next: number | undefined;
  /** The time of a finisher (s). */
  readonly seconds: number | undefined;
  /** How far the key to give up is held, 0 to 1. */
  readonly givingUp: number;
}

interface Racer {
  readonly id: number;
  place: Place;
  status: RacerStatus;
  /** All gates in their order; the first one is the start line, which earns no lap. */
  crossed: number;
  seconds: number | undefined;
  /** Steps for which the key to give up is down. */
  held: number;
}

/** `places` are those on the grid, one for each racer. The number of a racer is the index in it. */
export function createCityRace({ gates, laps }: Course, places: readonly Place[]) {
  const racers = places.map(({ x, z }, id): Racer => ({
    ...{ id, place: { x, z }, status: "racing", crossed: 0, seconds: undefined, held: 0 },
  }));
  let stage: Exclude<RacePhase, "paused"> = "grid";
  let paused = false;
  let waited = 0;
  let steps = 0;

  const lapsOf = ({ crossed }: Racer) => Math.max(0, Math.floor((crossed - 1) / gates.length));

  function countDown(): CityRaceEvent[] {
    const second = waited / STEPS_PER_SECOND;
    waited += 1;
    if (second === SECONDS_BEFORE) {
      stage = "running";
      return [{ kind: "start" }];
    }
    return Number.isInteger(second) ? [{ kind: "count", left: SECONDS_BEFORE - second }] : [];
  }

  /** One gate in the right order; the last one ends the race of this racer. */
  function credit(racer: Racer, share: number): CityRaceEvent {
    const { id } = racer;
    const seconds = Math.round(((steps - 1 + share) / STEPS_PER_SECOND) * PARTS) / PARTS;
    const gate = racer.crossed % gates.length;
    racer.crossed += 1;
    const lap = lapsOf(racer);
    if (gate > 0 || lap === 0) return { kind: "gate", racer: id, gate, seconds };
    if (lap === laps) {
      racer.status = "finished";
      racer.seconds = seconds;
    }
    return { kind: "lap", racer: id, lap, seconds };
  }

  /** The finishers, the best first. No later step gives a smaller time, so their places stay. */
  const finishers = () =>
    racers
      .flatMap(({ id, seconds }) => (seconds === undefined ? [] : [{ racer: id, seconds }]))
      .toSorted((a, b) => a.seconds - b.seconds)
      .map((one, _index, all) => ({
        ...one,
        place: 1 + all.filter(({ seconds }) => seconds < one.seconds).length,
      }));

  function cross(ways: readonly (readonly [from: Place, to: Place])[]): CityRaceEvent[] {
    const found = racers
      .flatMap((racer) => {
        const [from, to] = ways[racer.id] as (typeof ways)[number];
        const { status, crossed } = racer;
        if (status !== "racing" || Math.hypot(to.x - from.x, to.z - from.z) > LONGEST_WAY)
          return [];
        const share = crossing(gates[crossed % gates.length] as CourseGate, from, to);
        return share === undefined ? [] : [{ racer, share }];
      })
      .toSorted((a, b) => a.share - b.share);
    const credits = found.map(({ racer, share }) => credit(racer, share));
    return [...credits, ...finishes(new Set(found.map(({ racer }) => racer.id)))];
  }

  /** The finishers among the racers who crossed a gate in this step, and who has the same time. */
  function finishes(crossed: ReadonlySet<number>): CityRaceEvent[] {
    const all = finishers();
    const fresh = all.filter(({ racer }) => crossed.has(racer));
    const draws = [...new Set(fresh.map(({ place }) => place))].flatMap((place) => {
      const tied = all.filter((one) => one.place === place).map(({ racer }) => racer);
      return tied.length > 1 ? [{ kind: "draw", place, racers: tied } as const] : [];
    });
    return [...fresh.map((one) => ({ kind: "finish", ...one }) as const), ...draws];
  }

  function giveUp(racer: Racer, down: boolean): CityRaceEvent[] {
    racer.held = down && racer.status === "racing" ? racer.held + 1 : 0;
    if (racer.held < GIVE_UP_STEPS) return [];
    racer.held = 0;
    racer.status = "gaveUp";
    return [{ kind: "gaveUp", racer: racer.id }];
  }

  const standings = (): Standing[] => [
    ...finishers(),
    ...racers
      .filter(({ status }) => status === "gaveUp")
      .map(({ id }) => ({ racer: id, place: undefined, seconds: undefined })),
  ];

  return {
    get phase(): RacePhase {
      return paused ? "paused" : stage;
    },
    /** The vehicles and the figures get no input: before START, in a pause, and with the results. */
    get holds() {
      return paused || stage !== "running";
    },
    /** The one clock for all, from START to the results (s). */
    get seconds() {
      return steps / STEPS_PER_SECOND;
    },
    get racers(): readonly RacerState[] {
      return racers.map((racer) => ({
        status: racer.status,
        laps: lapsOf(racer),
        next: racer.status === "racing" ? racer.crossed % gates.length : undefined,
        seconds: racer.seconds,
        givingUp: racer.held / GIVE_UP_STEPS,
      }));
    },
    /** Either racer presses Start; the first press counts. */
    start() {
      if (stage === "grid") stage = "countdown";
    },
    /** For all: the clock and the countdown stand still, and the city has to as well. */
    pause() {
      paused = stage === "countdown" || stage === "running";
      for (const racer of racers) racer.held = 0;
    },
    resume() {
      paused = false;
    },
    /** One fixed step, with one entry for each racer. */
    step(now: readonly RacerStep[]): readonly CityRaceEvent[] {
      const ways = racers.map((racer) => {
        const { x, z } = (now[racer.id] as RacerStep).place;
        const from = racer.place;
        racer.place = { x, z };
        return [from, racer.place] as const;
      });
      if (paused || stage === "grid" || stage === "results") return [];
      if (stage === "countdown") return countDown();
      steps += 1;
      const events = [
        ...cross(ways),
        ...racers.flatMap((racer) => giveUp(racer, (now[racer.id] as RacerStep).givesUp)),
      ];
      if (racers.some(({ status }) => status === "racing")) return events;
      stage = "results";
      return [...events, { kind: "results", standings: standings() }];
    },
  };
}

export type CityRace = ReturnType<typeof createCityRace>;
