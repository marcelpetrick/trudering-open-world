// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: brings the rule of pictureSize.ts into the game. The governor of the crowd (src/npc/governor.ts)
 * loads after the first picture, gives its readings to this part, and lets nobody new come while the
 * picture is smaller. So the crowd shrinks first, and the picture is sharp again before the crowd grows.
 */
import type { Game } from "../game/features";
import type { Computer } from "../npc/governor";
import type { Reading } from "../npc/levels";
import { soloPlayer } from "../players/player";
import { soloView } from "../views/view";
import { createPictureSize, type PictureSize, type Sight, type SizeState } from "./pictureSize";

export type SizeGame = Pick<Game, "players" | "views"> & {
  readonly computer: Pick<Computer, "quality" | "smooth">;
};

/** After a crash no buffers change for this long (s). */
const SHOCK = 1;
/** No vehicle changes its speed by more than this in one picture without a crash (m/s, m/s²). */
const JOLT = { least: 2, rate: 40 };
/** A picture that takes this many times as long as usual is a late one. */
const HITCH = 2;
/** So high above the ground (m) a player is in the air. */
const AIR = 0.1;

/** Tells the rule where the player and the camera are, and whether the moment is a calm one. */
function watchPlayer(game: SizeGame) {
  const player = soloPlayer(game);
  const { play } = player;
  const { camera } = soloView(game);
  let before: { now: number; speed: number; wreck: boolean } | undefined;
  /** The usual time between two pictures (s). */
  let usual = 0;
  let shock = -Infinity;
  return (now: number): Sight => {
    const { x, z, speed, height, state } = player.place();
    const wreck = play.session.wreck !== undefined;
    const { position: eye, quaternion: turn } = camera;
    const gap = before ? now - before.now : 0;
    const jolt = before ? Math.abs(speed - before.speed) : 0;
    if (jolt > JOLT.least + JOLT.rate * gap || (wreck && !before?.wreck)) shock = now;
    const late = gap > HITCH * usual;
    usual += (gap - usual) / 10;
    before = { now, speed, wreck };
    const thrown = play.toss?.vehicle ?? play.toss?.figure;
    const inAir = height > AIR || play.car.flight !== undefined || thrown !== undefined;
    return {
      // Half a degree of a turn weighs as much as 5 cm.
      view: [x, z, eye.x, eye.y, eye.z, ...[turn.x, turn.y, turn.z, turn.w].map((of) => 12 * of)],
      indoors: state === "inside",
      calm: !late && !inAir && now - shock >= SHOCK,
    };
  };
}

/** The rule in the game. The option of the player turns it off at once, and on as if it were new. */
export function openPictureSize(game: SizeGame) {
  const { quality, smooth } = game.computer;
  let size: PictureSize | undefined;
  let watch = watchPlayer(game);
  let last = -Infinity;
  return {
    window(reading: Reading | undefined, level: number) {
      size?.window(reading, level);
    },
    /** Before each picture, at `now` (s): the share of its size. */
    picture(now: number): number {
      // The clock goes back only when a test puts its own one in place.
      const restarts = now < last;
      last = now;
      if (restarts || !smooth()) {
        size = undefined;
        watch = watchPlayer(game);
        return 1;
      }
      size ??= createPictureSize(quality);
      return size.picture(now, watch(now));
    },
    /** Nobody new may come: the picture has to be sharp again first. */
    get small() {
      return size?.small ?? false;
    },
    /** For the tests. */
    get state(): SizeState {
      return { share: size?.share ?? 1, changes: size?.changes ?? [] };
    },
  };
}
