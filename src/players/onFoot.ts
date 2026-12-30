// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: a player on foot, on the pogo stick, under the parachute or in a house: what they want,
 * their steps, and the view around them. Each call is for one player and one view.
 */
import { groundSurface, landings } from "../audio/bridge";
import type { GameAudio } from "../audio/facade";
import { stepIntensity } from "../audio/footsteps";
import { CHASE_BASE_FOV } from "../car/camera";
import { raisePose } from "../character/pose";
import type { Moment, PlayerMoment } from "../game/frame";
import { jumpHeld, moveInput } from "../game/input";
import { cameraPosition, type Vec3 } from "../game/orbitCamera";
import type { Seat, Toss } from "../game/play";
import {
  blendWalker,
  RUN_SPEED,
  STEP,
  stepWalker,
  WALK_SPEED,
  type MoveInput,
} from "../game/walker";
import type { House } from "../inside/house";
import type { OpenHouse, Porch } from "../inside/porch";
import { blendPogo } from "../pogo/physics";
import type { RoadSurface } from "../roads/height";
import type { Law, Person } from "./open";
import type { Pastimes } from "./pastimes";

/** The eyes of the figure (m); the view turns around this place. */
export const EYE_HEIGHT = 1.5;
/** What a player wants while the police hold them (REQ-061) or a door opens (REQ-065). */
const NO_MOVE = { forward: 0, strafe: 0, run: false } as const;

export interface FootGame {
  /** The sound of now: after an error there is a new one. */
  readonly audio: Pick<GameAudio, "footstep">;
  readonly world: {
    readonly heightAt: (x: number, z: number) => number;
    readonly roads?: { surfaceAt(x: number, z: number): RoadSurface | undefined } | undefined;
  };
  readonly police: Law<"busy">;
}

export interface FootOptions {
  readonly pastimes: Pick<
    Pastimes,
    "stand" | "glide" | "bounce" | "landing" | "picnicSteps" | "tea"
  >;
  /** The doors of the houses (REQ-065); undefined without them. */
  readonly porch: Pick<Porch<OpenHouse>, "busy" | "look"> | undefined;
  /** What the mode of now allows. */
  readonly rules: () => { readonly seats: ReadonlySet<Seat> };
  /** The view of this player. */
  readonly setFov: (fov: number) => void;
  readonly placeCamera: (view: { readonly eye: Vec3; readonly target: Vec3 }) => void;
  /** One fixed step of the errands (REQ-050). */
  readonly stepErrands: () => void;
}

export function createOnFoot(player: Person, game: FootGame, options: FootOptions) {
  const { play, walkerFrame, walkerWorld, pogoFrame } = player;
  const { world } = game;
  const { pastimes, porch, stepErrands } = options;
  const police = game.police.of(player);
  let wish: MoveInput = NO_MOVE;
  let strolls = false;
  let figureRaise = 0;

  /** REQ-102: the figure flies back from the edge of the map, with the pogo stick if it is on it. */
  function flyBack(thrown: Pick<Toss["figure"] & object, "step">, { steps, rest }: Moment) {
    for (let step = 0; step < steps; step++) {
      thrown.step();
      stepErrands();
    }
    blendWalker(play.previousWalker, play.walker, rest / STEP, walkerFrame);
    if (play.pogo) blendPogo(play.previousPogo ?? play.pogo, play.pogo, rest / STEP, pogoFrame);
  }

  function stepWalk({ steps, rest }: Moment) {
    for (let step = 0; step < steps; step++) {
      stepErrands();
      if (step < pastimes.picnicSteps) continue;
      play.previousWalker = play.walker;
      play.walker = stepWalker(play.walker, wish, play.orbit.yaw, walkerWorld);
      for (const foot of landings(play.previousWalker.stride, play.walker.stride, play.walker)) {
        game.audio.footstep(
          groundSurface(world.roads?.surfaceAt(foot.x, foot.z)),
          stepIntensity(play.walker.speed, WALK_SPEED, RUN_SPEED),
        );
      }
    }
    blendWalker(play.previousWalker, play.walker, rest / STEP, walkerFrame);
  }

  /** The view around the figure; at the picnic it looks at the blanket too. */
  function look() {
    // On the pogo stick the view rises half as high as the jump, so it does not bob hard.
    const jump = play.pogo ? (pogoFrame.y - walkerFrame.y) / 2 : 0;
    const { x, y, z } = walkerFrame;
    const target = { x, y: y + EYE_HEIGHT + jump, z };
    const orbit = { ...play.orbit };
    if (play.picnic.phase !== "idle") {
      const { site } = play.picnic;
      const { posture } = pastimes.tea;
      target.x += (site.x - x) * posture;
      target.z += (site.z - z) * posture;
      target.y -= 1.03 * posture;
      orbit.pitch += (0.18 * posture * (1.35 - play.orbit.pitch)) / 1.35;
      orbit.distance *= 1 - 0.3 * posture;
    }
    const eye = cameraPosition(orbit, target, world.heightAt);
    target.y += eye.raised;
    options.placeCamera({ eye, target });
  }

  return {
    /** Where the player wants to go; nowhere while the police hold them or a door opens. */
    get wish() {
      return wish;
    },
    /** The player walks about freely, so doors and crows take notice of them. */
    get strolls() {
      return strolls;
    },
    /** How far the smoothed ground of the gait lies above the drawn one (m). */
    get figureRaise() {
      return figureRaise;
    },
    /** Reads the keys of the player, before anything else in the step does. */
    read: () => {
      player.actions.step(performance.now());
      wish = police.busy || porch?.busy ? NO_MOVE : moveInput(player);
    },
    nearDoor: ({ view }: Pick<PlayerMoment, "view">) => {
      const free =
        !play.pogo &&
        !play.chute &&
        !play.toss?.figure &&
        !pastimes.landing &&
        !police.busy &&
        play.picnic.phase === "idle";
      strolls = view === "walk" && free;
      const opens = strolls && options.rules().seats.has("inside");
      porch?.look(opens ? play.walker : undefined);
    },
    /** The player walks in a house (REQ-065). */
    room(
      house: Pick<House, "step" | "update"> & { readonly facts: Pick<House["facts"], "heading"> },
      { seconds, steps, rest }: Moment,
    ) {
      const yaw = play.orbit.yaw - house.facts.heading;
      for (let step = 0; step < steps; step++) {
        stepErrands();
        house.step(wish, yaw);
      }
      house.update({ ...play.orbit, yaw }, rest / STEP, seconds);
    },
    /** The player on foot, on the pogo stick or under the parachute, with the camera around them. */
    walk: (now: Moment) => {
      options.setFov(CHASE_BASE_FOV);
      const toss = play.toss?.figure;
      // Of a landing with the parachute only the canopy goes on.
      if (toss) pastimes.stand();
      if (pastimes.glide(now.steps, wish)) {
        // Under the parachute and while it lands, the errands go on with it.
      } else if (toss) {
        flyBack(toss, now);
      } else if (play.pogo) {
        pastimes.bounce(now, { ...wish, jump: jumpHeld(player) });
      } else {
        stepWalk(now);
      }
      // Sample at the drawn position so interpolation does not float across a kerb. Under the
      // parachute the figure hangs at its own height.
      if (!toss) walkerFrame.y = play.chute?.y ?? world.heightAt(walkerFrame.x, walkerFrame.z);
      // The gait stands the figure on its own smoothed ground (REQ-043); the feet keep to it.
      figureRaise = play.pogo || play.chute || toss ? 0 : walkerFrame.figureY - walkerFrame.y;
      raisePose(walkerFrame.pose, figureRaise);
      look();
    },
  };
}
export type OnFoot = ReturnType<typeof createOnFoot>;
