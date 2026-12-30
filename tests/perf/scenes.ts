// SPDX-License-Identifier: GPL-3.0-or-later
// The typical scenes of the benchmark (REQ-073). Every number here is fixed, so that two runs do
// the same work. Change a scene only together with a new "before" run.
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice.ts";
import { OPTION_STORAGE_KEYS } from "../../src/game/options.ts";

/** What the player does before a frame. */
export type Action =
  | { readonly do: "press" | "down" | "up"; readonly code: string }
  | { readonly do: "click"; readonly selector: string }
  /** Puts the walker or a new car at a place; the speed is in m/s. */
  | {
      readonly do: "put";
      readonly who: "walker" | "car";
      readonly x: number;
      readonly z: number;
      readonly heading: number;
      readonly speed?: number;
    }
  /** Reports hits of four traffic cars, which start a police chase. */
  | { readonly do: "fourHits" }
  /** Rams the first police car that still drives, which calls more of them (REQ-061). */
  | { readonly do: "ramPolice" };

export interface BenchScene {
  readonly name: string;
  readonly what: string;
  /** Measured frames; each one is 1/60 s of play. */
  readonly frames: number;
  /** Done before the warm-up. */
  readonly setup: readonly Action[];
  /** `at` counts the measured frames. */
  readonly events: readonly (Action & { readonly at: number })[];
  /** Follows the lanes from the start (route.ts). */
  readonly drive?: { readonly kmh: number };
  /** The race for two, with a view for each: both drive, the first one RACE_GAP frames ahead. */
  readonly race?: true;
  /** What the scene adds to the address. */
  readonly query?: string;
  readonly storage?: Readonly<Record<string, string>>;
}

/** So many frames the first racer is ahead: 11 m at 40 km/h. */
export const RACE_GAP = 60;
/** The scene with a pose for each frame of both racers. */
export const posed = (scene: BenchScene): BenchScene =>
  scene.race ? { ...scene, frames: scene.frames + RACE_GAP } : scene;

const KMH = 1 / 3.6;
const press = (code: string) => ({ do: "press", code }) as const;
const down = (code: string) => ({ do: "down", code }) as const;
const up = (code: string) => ({ do: "up", code }) as const;
const put = (who: "walker" | "car", x: number, z: number, heading: number, kmh = 0) =>
  ({ do: "put", who, x, z, heading, speed: kmh * KMH }) as const;
/** A run at a thing from 12 m before it. */
const runAt = (at: number, x: number, z: number, heading: number, kmh: number) => ({
  at,
  ...put("car", x - 12 * Math.sin(heading), z - 12 * Math.cos(heading), heading, kmh),
});

const NO_POLICE = { [OPTION_STORAGE_KEYS.policeChases]: "0" };
const NO_DAMAGE = { ...NO_POLICE, [OPTION_STORAGE_KEYS.carDamage]: "0" };
const MINUTE = 3600;
/** The race: one lane after the other, as in the drives, with two views. */
const race = (time: "day" | "night"): Omit<BenchScene, "name" | "what"> => ({
  ...{ frames: 1800, setup: [], events: [], drive: { kmh: 40 }, race: true },
  ...{ query: `race2&time=${time}`, storage: NO_DAMAGE },
});

export const SCENES: readonly BenchScene[] = [
  { name: "start", what: "on foot at the start", frames: 900, setup: [], events: [] },
  {
    name: "drive50",
    what: "60 s at 50 km/h through new streets",
    frames: MINUTE,
    setup: [press("KeyF")],
    events: [],
    drive: { kmh: 50 },
    storage: NO_DAMAGE,
  },
  {
    name: "drive120",
    what: "60 s at 120 km/h through new streets",
    frames: MINUTE,
    setup: [press("KeyF")],
    events: [],
    drive: { kmh: 120 },
    storage: NO_DAMAGE,
  },
  {
    name: "junction",
    what: "a junction with full traffic and up to 200 people",
    frames: 1800,
    setup: [put("walker", 6, -360, -Math.PI * 0.75)],
    events: [],
  },
  {
    name: "police",
    what: "a police chase at 60 km/h",
    frames: 2400,
    setup: [press("KeyF")],
    events: [{ at: 60, do: "fourHits" }],
    drive: { kmh: 60 },
    storage: { [OPTION_STORAGE_KEYS.carDamage]: "0" },
  },
  {
    name: "tenCars",
    what: "60 s at 40 km/h with up to ten police cars behind",
    frames: MINUTE,
    setup: [press("KeyF")],
    events: [
      { at: 60, do: "fourHits" },
      ...[300, 420, 540, 660].map((at) => ({ at, do: "ramPolice" }) as const),
    ],
    drive: { kmh: 40 },
    storage: { [OPTION_STORAGE_KEYS.carDamage]: "0" },
  },
  {
    name: "planeLow",
    what: "60 s of flight low over the houses",
    frames: MINUTE,
    setup: [press("KeyV"), down("ShiftLeft"), down("KeyW"), down("Space")],
    events: [
      { at: 0, ...up("Space") },
      { at: 1500, ...down("KeyD") },
      { at: 1680, ...up("KeyD") },
      { at: 2600, ...down("KeyD") },
      { at: 2780, ...up("KeyD") },
    ],
  },
  {
    name: "planeHigh",
    what: "60 s of flight at the greatest height",
    frames: MINUTE,
    setup: [press("KeyV"), down("ShiftLeft"), down("KeyW"), down("Space")],
    events: [
      { at: 1500, ...down("KeyD") },
      { at: 1680, ...up("KeyD") },
      { at: 2600, ...down("KeyD") },
      { at: 2780, ...up("KeyD") },
    ],
  },
  {
    name: "forest",
    what: "standing and then walking in the densest forest",
    frames: 1200,
    setup: [put("walker", -1400, 975, 0)],
    events: [{ at: 600, ...down("KeyW") }],
  },
  {
    name: "crash",
    what: "runs at a fence, a hedge, a tree, a lamp, a parked car and a sign",
    frames: 1800,
    setup: [press("KeyF")],
    events: [
      runAt(0, -338.11, 244.02, 2.1364, 60),
      runAt(300, -345.29, -89.49, 1.6834, 60),
      runAt(600, -84.9, 49.7, 0, 70),
      runAt(900, -76.17, -90.7, 0, 60),
      runAt(1200, -40.45, 403.84, 4.103, 60),
      runAt(1500, -332.9, 19.39, Math.PI / 2, 60),
    ],
    storage: NO_POLICE,
  },
  {
    name: "menus",
    what: "opening Help, the map and the vehicle choice, and changing the vehicle",
    frames: 900,
    setup: [],
    events: [
      { at: 60, ...press("KeyH") },
      { at: 120, ...press("KeyH") },
      { at: 180, ...press("KeyN") },
      { at: 240, ...press("KeyN") },
      { at: 300, ...press("KeyG") },
      { at: 360, do: "click", selector: '#vehicles input[value="buggy"]' },
      { at: 420, do: "click", selector: '#vehicles input[value="tank"]' },
      { at: 480, do: "click", selector: '#vehicles input[value="hatchback"]' },
      { at: 540, ...press("KeyG") },
      { at: 600, ...press("KeyH") },
      { at: 660, ...press("KeyH") },
      { at: 720, ...press("KeyG") },
      { at: 780, ...press("KeyG") },
    ],
  },
  {
    name: "tank",
    what: "the tank drives through hedges and fences",
    frames: 1200,
    setup: [press("KeyF"), down("KeyW")],
    events: [
      { at: 0, ...put("car", -60, -40, 2.3562, 45) },
      { at: 400, ...put("car", 0, -100, 5.4978, 45) },
      { at: 800, ...put("car", -80, -70, Math.PI / 2, 45) },
    ],
    storage: { ...NO_POLICE, [VEHICLE_STORAGE_KEY]: "tank" },
  },
  {
    name: "lawn",
    what: "curves over the pitches of the sports ground, with tracks on the grass",
    frames: 1800,
    setup: [press("KeyF"), down("KeyW"), down("KeyA")],
    events: [0, 300, 600, 900, 1200, 1500].map((at) => ({
      at,
      ...put("car", -2190 - at / 60, -440 - at / 60, Math.PI + 0.36, 36),
    })),
    storage: NO_DAMAGE,
  },
  { name: "race", what: "the race for two by day, one car behind the other", ...race("day") },
  { name: "raceNight", what: "the race for two at night", ...race("night") },
];
