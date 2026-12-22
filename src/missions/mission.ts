// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A timed errand as a state machine (REQ-050): offered, running with checkpoints, finished or
 * aborted. Pure state in fixed 60 Hz steps. The clock is game time: it stands still while the
 * game does not step.
 */
import type { Mode } from "../game/mode";
import { STEP } from "../game/walker";
import type { Checkpoint, Errand } from "./errands";
import type { Spot } from "./places";
import { pointsFor, targetSeconds, type Moved } from "./score";

/** A checkpoint counts within this distance (m) on foot and in the car. */
export const FOOT_REACH = 6;
export const CAR_REACH = 10;
/** The car must be slower than this (m/s): 10 km/h. */
export const CAR_STOP_SPEED = 10 / 3.6;
/** A longer move in one step is a jump, such as a new car at the start, and does not count (m). */
const MAX_STEP_METRES = 2;
const STEPS_PER_SECOND = Math.round(1 / STEP);

/** The player in one step; in the car this is the pose and the signed speed (m/s) of the car. */
export interface MissionPlayer extends Spot {
  readonly mode: Mode;
  /** On the pogo stick; it counts only on foot. */
  readonly pogo: boolean;
  readonly speed: number;
}

interface Running extends Moved {
  readonly phase: "running";
  readonly errand: Errand;
  readonly steps: number;
  /** The seconds at each checkpoint reached so far. */
  readonly splits: readonly number[];
  /** The player one step ago. */
  readonly last: MissionPlayer;
}

interface Finished {
  readonly phase: "finished";
  readonly errand: Errand;
  readonly seconds: number;
  /** The seconds at each checkpoint; the last one is the final time. */
  readonly splits: readonly number[];
  readonly targetSeconds: number;
  readonly points: number;
}

export type Mission =
  | { readonly phase: "offered"; readonly errand: Errand }
  | Running
  | Finished
  | { readonly phase: "aborted"; readonly errand: Errand; readonly seconds: number };

export interface MissionStep {
  readonly mission: Mission;
  /** Set in the step in which a checkpoint counts; "finished" for the last one. */
  readonly event?: "checkpoint" | "finished";
}

export function offerMission(errand: Errand): Mission {
  return { phase: "offered", errand };
}

/**
 * True for an offered mission with the player within reach of its start, as at a checkpoint. The
 * target time covers the whole way, so nobody may start halfway.
 */
export function canAccept(mission: Mission, player: MissionPlayer): boolean {
  return mission.phase === "offered" && reaches(player, mission.errand.start);
}

/** Starts the clock of an offered mission; without canAccept it returns the same mission. */
export function acceptMission(mission: Mission, player: MissionPlayer): Mission {
  if (!canAccept(mission, player)) return mission;
  const { errand } = mission;
  const moved: Moved = { footMetres: 0, pogoMetres: 0, carMetres: 0 };
  return { phase: "running", errand, steps: 0, splits: [], ...moved, last: { ...player } };
}

/** Declines an offer or gives up a running mission. */
export function abortMission(mission: Mission): Mission {
  if (mission.phase === "finished" || mission.phase === "aborted") return mission;
  return { phase: "aborted", errand: mission.errand, seconds: missionSeconds(mission) };
}

/** Game time since the start in seconds; it stands still after the end. */
export function missionSeconds(mission: Mission): number {
  if (mission.phase === "offered") return 0;
  return mission.phase === "running" ? mission.steps / STEPS_PER_SECOND : mission.seconds;
}

/** Where to go next; undefined after the end. */
export function missionTarget(mission: Mission): Checkpoint | undefined {
  if (mission.phase === "offered") return mission.errand.checkpoints[0];
  return mission.phase === "running"
    ? mission.errand.checkpoints[mission.splits.length]
    : undefined;
}

/** True in the car within its reach of a spot and below 10 km/h, forwards or in reverse. */
export function carStopsAt(player: MissionPlayer, spot: Spot): boolean {
  return (
    player.mode === "car" &&
    Math.abs(player.speed) < CAR_STOP_SPEED &&
    Math.hypot(player.x - spot.x, player.z - spot.z) <= CAR_REACH
  );
}

function reaches(player: MissionPlayer, spot: Spot): boolean {
  if (player.mode !== "walk") return carStopsAt(player, spot);
  return Math.hypot(player.x - spot.x, player.z - spot.z) <= FOOT_REACH;
}

/** The metres of one step; getting in or out of the car and a jump count nothing. */
function stepMetres(player: MissionPlayer, last: MissionPlayer): number {
  const metres = Math.hypot(player.x - last.x, player.z - last.z);
  return player.mode !== last.mode || metres > MAX_STEP_METRES ? 0 : metres;
}

/** One fixed 60 Hz step. Only a running mission changes. */
export function stepMission(mission: Mission, player: MissionPlayer): MissionStep {
  if (mission.phase !== "running") return { mission };
  const { errand } = mission;
  const metres = stepMetres(player, mission.last);
  const onFoot = player.mode === "walk" ? metres : 0;
  const moved: Moved = {
    footMetres: mission.footMetres + (player.pogo ? 0 : onFoot),
    pogoMetres: mission.pogoMetres + (player.pogo ? onFoot : 0),
    carMetres: mission.carMetres + (player.mode === "car" ? metres : 0),
  };
  const next = { ...mission, ...moved, steps: mission.steps + 1, last: { ...player } };
  const target = missionTarget(mission) as Checkpoint;
  if (!reaches(player, target)) return { mission: next };
  const seconds = missionSeconds(next);
  const splits = [...mission.splits, seconds];
  if (splits.length < errand.checkpoints.length) {
    return { mission: { ...next, splits }, event: "checkpoint" };
  }
  const fair = targetSeconds(errand, moved);
  const points = pointsFor(seconds, fair);
  return {
    mission: { phase: "finished", errand, seconds, splits, targetSeconds: fair, points },
    event: "finished",
  };
}
