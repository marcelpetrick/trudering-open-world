// SPDX-License-Identifier: GPL-3.0-or-later
// The six recorded runs (REQ-104): fixed keys at fixed steps. A step is 1/60 s of play. Change a run
// only together with its stored texts: npm run recorded -- --write
import { OPTION_STORAGE_KEYS } from "../../src/game/options.ts";
import { TRACKS, type Gate } from "../../src/race/tracks.ts";
import type { Action } from "./scenes.ts";

/** What the page of the recorded runs can do before a step. */
export type RunAction = Exclude<Action, { readonly do: "click" | "ramPolice" }>;

export interface RecordedRun {
  readonly name: string;
  readonly what: string;
  /** A multiple of 60, so that the last state is that of the end. */
  readonly steps: number;
  /**
   * `at` counts the steps. It is even, so that a key comes at the same step when a picture has two
   * steps.
   */
  readonly events: readonly (RunAction & { readonly at: number })[];
  readonly storage?: Readonly<Record<string, string>>;
  /** Whether the run did what its name says. Else its text would guard nothing. */
  readonly did: (states: readonly RunState[]) => boolean;
}

/** What `did` reads of a state (recordedPage.ts). */
export interface RunState {
  readonly mode: string;
  readonly walker: { readonly x: number; readonly z: number };
  readonly car: { readonly x: number; readonly z: number; readonly speed: number };
  readonly own: { readonly respawns: number };
  readonly damage: { readonly health: number };
  readonly broken: readonly unknown[];
  readonly chase: { readonly phase: string };
  readonly race: { readonly result?: unknown };
  readonly bikes: { readonly riding?: number; readonly moved: readonly number[] };
}

/** The state is written every so many steps. */
export const EVERY = 60;

const KMH = 1 / 3.6;
const press = (at: number, code: string) => ({ at, do: "press", code }) as const;
/** A key that is down from one step to another. */
const hold = (from: number, to: number, code: string) =>
  [
    { at: from, do: "down", code },
    { at: to, do: "up", code },
  ] as const;
const put = (at: number, who: "walker" | "car", { x, z, heading }: Gate, kmh = 0) =>
  ({ at, do: "put", who, x, z, heading, speed: kmh * KMH }) as const;
/** In the order of the steps; at the same step in the given order. */
const inOrder = (events: RecordedRun["events"]) => events.toSorted((a, b) => a.at - b.at);
/** The place so many metres before another one, with the same heading. */
const before = ({ x, z, heading }: Gate, metres: number): Gate => ({
  x: x - metres * Math.sin(heading),
  z: z - metres * Math.cos(heading),
  heading,
});
/** A run at a thing from 12 m before it. */
const runAt = (at: number, x: number, z: number, heading: number, kmh: number) =>
  put(at, "car", before({ x, z, heading }, 12), kmh);

/** Metres between the walker and the car. */
const apart = (state: RunState | undefined) =>
  state ? Math.hypot(state.car.x - state.walker.x, state.car.z - state.walker.z) : Infinity;

const NO_POLICE = { [OPTION_STORAGE_KEYS.policeChases]: "0" };

const [SHORT] = TRACKS;
const GATES = SHORT?.gates ?? [];
/** The race starts at this step, and its countdown takes 180 steps. */
const RACE_START = 60;
const FIRST_GATE = RACE_START + 240;
const GATE_STEPS = 80;
/** A bicycle at the station, which looks this way. */
const BICYCLE: Gate = { x: -2399.4726, z: -1371.5469, heading: -1.5855 };

/** A straight street near the start. */
const STREET: Gate = { x: -96, z: -78.9, heading: -0.9088 };

export const RUNS: readonly RecordedRun[] = [
  {
    name: "walk",
    what: "walks, turns and runs, and calls the car",
    steps: 1500,
    events: inOrder([
      // Round the own car, which stands in front of the player at the start.
      ...hold(60, 180, "KeyD"),
      ...hold(150, 780, "KeyW"),
      ...hold(360, 780, "ShiftLeft"),
      ...hold(480, 510, "KeyA"),
      ...hold(840, 850, "KeyS"),
    ]),
    did: ([first, ...later]) =>
      later.some(({ car }) => car.x !== first?.car.x) && apart(later.at(-1)) < 10,
  },
  {
    name: "drive",
    what: "drives with boost, handbrake and reverse",
    steps: 1500,
    events: inOrder([
      press(0, "KeyF"),
      ...hold(60, 640, "KeyW"),
      ...hold(300, 420, "ShiftLeft"),
      ...hold(330, 340, "KeyA"),
      ...hold(350, 360, "KeyD"),
      ...hold(640, 840, "Space"),
      ...hold(900, 1140, "KeyS"),
      ...hold(960, 1020, "KeyA"),
      ...hold(1200, 1440, "KeyW"),
    ]),
    did: (states) =>
      states.some(({ car }) => car.speed > 60 * KMH) &&
      states.some(({ car }) => car.speed < -5 * KMH),
  },
  {
    name: "crash",
    what: "drives into a fence, a tree, a lamp and a parked car, repairs, and loses the car",
    steps: 1800,
    events: inOrder([
      press(0, "KeyF"),
      runAt(60, -338.11, 244.02, 2.1364, 60),
      runAt(240, -84.9, 49.7, 0, 70),
      runAt(420, -76.17, -90.7, 0, 60),
      runAt(600, -40.45, 403.84, 4.103, 60),
      ...hold(840, 1080, "KeyR"),
      runAt(1140, -84.9, 49.7, 0, 220),
    ]),
    storage: NO_POLICE,
    did: (states) =>
      // At the steps 840 and 1080, before and after the repair.
      Number(states[840 / EVERY]?.damage.health) < 100 &&
      states[1080 / EVERY]?.damage.health === 100 &&
      states.at(-1)?.broken.length === 4 &&
      states.at(-1)?.own.respawns === 1,
  },
  {
    name: "chase",
    what: "flees from the police, stops in front of them and is caught",
    steps: 1860,
    events: inOrder([
      press(0, "KeyF"),
      { at: 60, do: "fourHits" },
      ...hold(62, 330, "KeyW"),
      // The first patrol car comes along this street, and the player drives in front of it.
      put(240, "car", { x: -156, z: -150, heading: -0.566 }, 40),
      ...hold(330, 420, "Space"),
    ]),
    did: (states) =>
      states.some(({ chase }) => chase.phase === "caught") && states.at(-1)?.mode === "walk",
  },
  {
    name: "race",
    what: "drives the short race from the countdown to the finish",
    steps: FIRST_GATE + GATE_STEPS * (GATES.length + 1),
    events: inOrder([
      press(0, "KeyF"),
      ...GATES.slice(0, 1).map((line) => put(2, "car", before(line, 8))),
      press(RACE_START, "KeyE"),
      ...[...GATES.slice(1), ...GATES.slice(0, 1)].map((gate, i) =>
        put(FIRST_GATE + i * GATE_STEPS, "car", before(gate, 3), 90),
      ),
      press(FIRST_GATE + GATES.length * GATE_STEPS, "Escape"),
    ]),
    storage: NO_POLICE,
    did: (states) => states.some(({ race }) => race.result !== undefined),
  },
  {
    name: "bicycle",
    what: "gets on a bicycle, rides, rings its bell and gets off",
    steps: 1200,
    events: inOrder([
      put(0, "walker", { ...before(BICYCLE, -4.5), heading: BICYCLE.heading + Math.PI }),
      ...hold(60, 660, "KeyW"),
      put(300, "car", STREET, 8),
      ...hold(400, 410, "KeyA"),
      ...hold(420, 430, "KeyD"),
      press(480, "KeyB"),
      ...hold(660, 780, "KeyS"),
      press(840, "KeyF"),
      ...hold(960, 1100, "KeyW"),
    ]),
    did: (states) =>
      states.some(({ bikes }) => bikes.riding !== undefined) &&
      states.at(-1)?.bikes.riding === undefined &&
      states.at(-1)?.bikes.moved.length === 1,
  },
];
