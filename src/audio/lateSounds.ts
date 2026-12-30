// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-086, REQ-080: the sounds that load after the start, in one part, so that they take nothing from
 * the start of the game. Without it they are silent, and everything else goes on. webAudio.ts loads it.
 */
import { createApplause } from "./applause";
import { createElectricMotor } from "./electricMotor";
import { createRaceSounds } from "./raceSound";
import type { OneShots } from "./oneShots";
import type { HornId, HornStarts } from "./ownHorn";
import { createOwnHorn } from "./ownHornSound";
import type { Random } from "./random";
import type { Recording } from "./recording";
import { createRideSounds } from "./rideSound";
import { createSmokeLine } from "./smokeLine";
import { createTalk } from "./talkSound";
import { createThrowSounds } from "./throwSound";

/** A press of the horn that came before this part: when (s), and whether the key is still held. */
export interface PressedHorn {
  readonly horn: HornId;
  readonly least: number | undefined;
  readonly at: number;
  readonly held: boolean;
}
/** A short press sounds late by so many seconds at most. */
const LATE = 0.3;

export interface LateGraph {
  readonly ctx: BaseAudioContext;
  readonly output: AudioNode;
  readonly noise: AudioBuffer;
  readonly random: Random;
  readonly shots: OneShots;
  /** The level of the engine and the wind, which go back for the crowd. */
  readonly ducked: AudioParam;
  /** The words of the driver who smokes (REQ-088). */
  readonly smokeLine: Pick<Recording, "buffer"> | undefined;
}

/**
 * REQ-104: what each player has of their own: the horn, and the electric motor, which plays where their
 * engine does.
 */
function createOwnSounds(
  ctx: BaseAudioContext,
  output: AudioNode,
  engine: AudioNode,
  pressed: PressedHorn | undefined,
) {
  const own = createOwnHorn(ctx, output);
  let starts: HornStarts = {};
  const horn = {
    play(id: HornId, least?: number): void {
      starts = { ...starts, [id]: (starts[id] ?? 0) + 1 };
      own.play(id, least);
    },
    release: () => own.release(),
    /** Mute, hidden page: ends it at once. */
    cut: () => own.cut(),
    /** For the test view: each reading stays as it is. */
    get starts() {
      return starts;
    },
  };
  if (pressed && (pressed.held || ctx.currentTime - pressed.at <= LATE)) {
    horn.play(pressed.horn, pressed.least);
    if (!pressed.held) horn.release();
  }
  return { horn, motor: createElectricMotor(ctx, engine) };
}
export type OwnSounds = ReturnType<typeof createOwnSounds>;

export function createLateSounds(graph: LateGraph) {
  const { ctx, output, noise, random, shots, ducked } = graph;
  const crowd = createApplause(ctx, output, noise, random, ducked);
  const smokeLine = createSmokeLine(ctx, output, graph.smokeLine);
  return {
    own: (engine: AudioNode, pressed: PressedHorn | undefined) =>
      createOwnSounds(ctx, output, engine, pressed),
    crowd,
    talk: createTalk(ctx, output, shots, random, smokeLine),
    smokeLine,
    ride: createRideSounds(ctx, output, shots),
    throws: createThrowSounds(ctx, shots, random),
    race: createRaceSounds(ctx, shots),
    /** Mute, hidden page: ends what would go on after it. */
    stop(): void {
      crowd.stop();
      smokeLine.stop();
    },
  };
}
