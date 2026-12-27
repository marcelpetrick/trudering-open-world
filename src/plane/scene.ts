// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The toy airplane in the game (REQ-057, REQ-071): the take-off, the flight, the way out of it and the
 * parachute. The rules are in flight.ts and chute.ts. The keys stay outside: `fly` and `glide` get
 * what the player wants.
 */
import type { CarEffects } from "../fx";
import { figureFits, type BodiesNow } from "../game/bodies";
import type { Moment } from "../game/frame";
import { planeStart, pressFly, type Mode, type ModeState } from "../game/mode";
import type { Flight, Play } from "../game/play";
import { desiredVelocity, STEP, WALK_SPEED, type MoveInput } from "../game/walker";
import type { readWorldArea } from "../game/worldArea";
import { newPlaneCamera, showsPlane, updatePlaneCamera } from "./camera";
import { exitPlane, stepChute, type Chute, type ChuteWorld } from "./chute";
import type { createChuteModel } from "./chuteModel";
import { blendPlane, bumpStrength, launchPlane, stepPlane, type PlaneWorld } from "./flight";
import type { createPlaneModel } from "./model";
import type { Solids } from "./solids";

/**
 * The airplane stays within 150 m of the playable circles. The terrain corners beyond were
 * filled with a flat base height and drop by up to 20.6 m at least 211 m from the edge (REQ-049).
 */
export const FLY_MARGIN = 150;

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** What the airplane needs of the game. */
export interface PlaneGame {
  readonly play: Play;
  readonly world: {
    readonly heightAt: (x: number, z: number) => number;
    readonly area: Pick<ReturnType<typeof readWorldArea>, "contains" | "clampFlyTarget">;
  };
  readonly solids: Solids;
  readonly bodiesNow: BodiesNow;
  readonly effects: Pick<CarEffects, "bump">;
  /** On their feet at a place, or at the height `y` in the air. */
  readonly placeWalker: (spot: Spot, heading: number, y?: number) => void;
  readonly setMode: (mode: ModeState) => void;
  /** Puts the camera at a view. */
  readonly watch: (view: Flight["view"]) => void;
}

export interface PlaneOptions {
  /** Both are in the scene, hidden, from the start. */
  readonly model: Pick<ReturnType<typeof createPlaneModel>, "group" | "update">;
  readonly chute: Pick<ReturnType<typeof createChuteModel>, "group">;
  readonly canStand: (x: number, z: number) => boolean;
  /** Where the player goes when no place beside the airplane is free. */
  readonly home: Spot;
  /** True while the police or a door hold the player. */
  readonly refuses: () => boolean | undefined;
  readonly leavePogo: () => void;
  readonly mountPogo: () => void;
  /** One step of the errands, which go on under the parachute. */
  readonly stepErrands: () => void;
}

export function createPlaneScene(game: PlaneGame, options: PlaneOptions) {
  const { play, world, solids } = game;
  const { model, chute: canopy, canStand } = options;
  /** The pogo stick went up in the airplane and comes back on the ground (REQ-047). */
  let pogoInBag = false;
  const planeWorld: PlaneWorld = {
    solids,
    limit(spot) {
      if (world.area.contains(spot.x, spot.z)) return;
      Object.assign(spot, world.area.clampFlyTarget(spot.x, spot.z, FLY_MARGIN));
    },
  };

  function takeOff(from: Spot, heading: number): Flight {
    const plane = launchPlane(from, heading, planeWorld);
    return { plane, pose: { ...plane.last }, view: newPlaneCamera(heading) };
  }

  /** What a figure in the air must not come down on, and what it must not glide through. */
  function exitWorld(): ChuteWorld {
    const fits = figureFits(game.bodiesNow);
    return {
      groundAt: world.heightAt,
      touches: (x, y, z, radius) => solids.touch(x, y, z, radius) > 0,
      canStand: (x, z) => canStand(x, z) && fits(x, z),
    };
  }

  /** The figure on its own feet at a place, looking ahead. */
  function standAt(spot: Spot, heading: number) {
    game.placeWalker(spot, heading);
    play.orbit = { ...play.orbit, yaw: heading };
    if (!pogoInBag) return;
    pogoInBag = false;
    options.mountPogo();
  }

  /** The walker keeps its place under the parachute, so that everything sees the player there. */
  function hang({ x, y, z, heading }: Chute) {
    game.placeWalker({ x, z }, heading, y);
    canopy.group.position.set(x, y, z);
    canopy.group.rotation.y = heading;
    canopy.group.visible = true;
  }

  /** REQ-071: out of the airplane, on foot; the vehicle stays where it was left. */
  function leave({ plane }: Flight) {
    pogoInBag = play.pogo !== undefined;
    options.leavePogo();
    solids.prepare(plane.x, plane.z);
    const { x, z } = world.area.clampFlyTarget(plane.x, plane.z, 0);
    const exit = exitPlane({ x, y: plane.y, z, heading: plane.heading }, exitWorld());
    if (!exit.chute) {
      standAt(exit.spot ?? options.home, plane.heading);
      return;
    }
    play.chute = exit.chute;
    hang(play.chute);
    play.orbit = { ...play.orbit, yaw: plane.heading };
  }

  return {
    /** V or the touch Fly button (REQ-057): the airplane takes off here, or the player leaves it. */
    toggle() {
      if (play.chute || options.refuses()) return;
      const next = pressFly(play.mode);
      if (next.flying) {
        const driving = play.mode.ground === "car";
        const from = driving ? planeStart(play.car, play.vehicle.spec) : (play.pogo ?? play.walker);
        play.flight = takeOff(from, driving ? play.car.heading : play.orbit.yaw);
      } else if (play.flight) {
        leave(play.flight);
      }
      game.setMode(next);
    },
    /** Another view: the airplane is there only in its own. */
    show(view: Mode) {
      if (view !== "fly") play.flight = undefined;
      model.group.visible = play.flight !== undefined;
    },
    /** The houses and trees around are ready when V starts the airplane (REQ-057). */
    warmUp: ({ view }: Pick<Moment, "view">) => {
      if (view === "fly") return;
      const { x, z } = view === "car" ? play.car : play.walker;
      solids.warmUp(x, z);
    },
    /** Fixed steps of the airplane, its model and its camera (REQ-057). */
    fly({ seconds, steps, rest }: Moment, { forward, strafe, run }: MoveInput, rise: number) {
      if (!play.flight) return;
      const { plane, pose, view } = play.flight;
      for (let step = 0; step < steps; step++) {
        stepPlane(plane, { forward, turn: strafe, rise, fast: run }, planeWorld);
        game.effects.bump(bumpStrength(plane.bump));
      }
      blendPlane(plane, rest / STEP, pose);
      model.update(pose, plane.power, seconds);
      const steering = forward !== 0 || strafe !== 0 || rise !== 0;
      updatePlaneCamera(view, pose, seconds, steering, solids);
      model.group.visible = showsPlane(view);
      game.watch(view);
    },
    /**
     * Fixed steps under the parachute: it sinks and drifts, steered a little (REQ-071). False when
     * the player is not in the air.
     */
    glide(steps: number, input: MoveInput): boolean {
      if (!play.chute) return false;
      const bodies = exitWorld();
      for (let step = 0; step < steps && play.chute; step++) {
        solids.prepare(play.chute.x, play.chute.z);
        const { yaw } = play.orbit;
        const wish = desiredVelocity({ ...input, run: false }, yaw);
        const next = stepChute(
          play.chute,
          { x: wish.x / WALK_SPEED, z: wish.z / WALK_SPEED },
          bodies,
        );
        play.chute = next.chute;
        hang(play.chute);
        options.stepErrands();
        if (!next.landed) continue;
        play.chute = undefined;
        canopy.group.visible = false;
        standAt(next.chute, next.chute.heading);
        // The view stays where the player turned it.
        play.orbit = { ...play.orbit, yaw };
      }
      return true;
    },
  };
}
export type PlaneScene = ReturnType<typeof createPlaneScene>;
