// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-042: which engine a vehicle has. Each kind has recordings of its own: loops at fixed engine
 * speeds, cut by tools/cut_car_sounds.py (credits.ts names the authors). The electric motor has none,
 * electricMotor.ts makes it in code. Pure.
 */
import type { EngineKind, EngineSpec, EngineTimbre, RecordedKind } from "./engine";

/** Sample rate of the loop files. */
export const LOOP_RATE = 16000;

/** name: the rounded engine speed in the file name; length: samples of the loop. */
type Cut = readonly [name: number, cycles: number, length: number];

const loops = (file: string, cuts: readonly Cut[]) =>
  cuts.map(([name, cycles, length]) => ({
    // The exact engine speed of the file, a little off the rounded one.
    rpm: (cycles * 120 * LOOP_RATE) / length,
    cycles,
    file: `sounds/${file}-${name}.wav`,
    seconds: length / LOOP_RATE,
  }));
export type EngineLoop = ReturnType<typeof loops>[number];

export interface RecordedEngine {
  /** From idle up. */
  readonly loops: readonly EngineLoop[];
  /**
   * The engine speeds of the recording that stand for idle and the redline of the vehicle. All cars
   * of the street turn as fast as the red car in the game, but a real diesel does not. Without it the
   * recording turns as fast as the engine of the game.
   */
  readonly span?: readonly [idle: number, redline: number];
  /** The air that the turbo lets off when the gear changes under load. */
  readonly release?: string;
}

export const RECORDED: Readonly<Record<RecordedKind, RecordedEngine>> = {
  compact: {
    loops: loops("engine", [
      [930, 7, 14400],
      [1800, 13, 13920],
      [2700, 20, 14240],
      [4050, 30, 14240],
      [5250, 40, 14560],
      [6250, 46, 14080],
    ]),
  },
  small: {
    span: [783, 6500],
    loops: loops("small-engine", [
      [780, 6, 14720],
      [1450, 10, 13280],
      [2450, 18, 14080],
      [4000, 28, 13440],
      [5700, 42, 14080],
    ]),
  },
  sports: {
    span: [1100, 7600],
    release: "sounds/sports-release.wav",
    loops: loops("sports-engine", [
      [1140, 8, 13440],
      [2800, 20, 13760],
      [4000, 28, 13440],
      [6900, 50, 13920],
    ]),
  },
  diesel: {
    span: [847, 4500],
    loops: loops("diesel-engine", [
      [850, 6, 13600],
      [1450, 10, 13280],
      [2200, 16, 13920],
      [4200, 30, 13760],
    ]),
  },
  bus: {
    span: [690, 2100],
    loops: loops("bus-engine", [
      [690, 5, 13920],
      [1080, 7, 12480],
      [1800, 13, 13920],
    ]),
  },
};

/** The engine of a vehicle that names none, by its cylinders. */
export function engineTimbre(cylinders: number): EngineTimbre {
  // The buggy's twin rattles; the tank has the big diesel of the bus, lower and duller.
  if (cylinders <= 2) return { pitch: 1, bright: 1.3, rough: 0.6, lever: 1.15 };
  if (cylinders >= 8) return { kind: "bus", pitch: 0.8, bright: 0.6, rough: 0.3, lever: 0.7 };
  return { pitch: 1, bright: 1, rough: 0, lever: 1 };
}

type Engine = Pick<EngineSpec, "timbre" | "cylinders">;

export const timbreOf = ({ timbre, cylinders }: Engine): EngineTimbre =>
  timbre ?? engineTimbre(cylinders);

export const engineKind = (spec: Engine): EngineKind => timbreOf(spec).kind ?? "compact";

/** Unburnt petrol pops in the exhaust when the driver lifts the foot; a diesel has none. */
export const popsOffGas = (kind: EngineKind): boolean =>
  kind === "compact" || kind === "small" || kind === "sports";

/**
 * How fast the recorded engine turns when that of the vehicle turns at `rpm`. Idle meets idle and the
 * redline meets the redline, and a gear change stays the same share of the way between them.
 */
export function recordedRpm(
  rpm: number,
  { idleRpm, redlineRpm }: Pick<EngineSpec, "idleRpm" | "redlineRpm">,
  { span }: Pick<RecordedEngine, "span">,
): number {
  if (!span) return rpm;
  const [idle, redline] = span;
  const share = Math.log(redline / idle) / Math.log(redlineRpm / idleRpm);
  return idle * (Math.max(rpm, 0) / idleRpm) ** share;
}
