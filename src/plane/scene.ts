// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The toy airplane in the game (REQ-057, REQ-071): the take-off, the flight, the way out of it and the
 * parachute. The rules are in flight.ts and chute.ts. The keys stay outside: `fly` and `glide` get
 * what the player wants.
 */
import { createFigurePose, type FigurePose } from "../character/pose";
import type { CarEffects, Shaken } from "../fx";
import { figureFits, type BodiesNow } from "../game/bodies";
import type { PlayerMoment } from "../game/frame";
import { planeStart, pressFly, type Mode, type ModeState } from "../game/mode";
import type { Flight, Play } from "../game/play";
import { RADIUS, STEP, type MoveInput } from "../game/walker";
import type { readWorldArea } from "../game/worldArea";
import { newPlaneCamera, showsPlane, updatePlaneCamera } from "./camera";
import { LANDING, LIES_ASIDE, LIES_RADIUS, OPEN_FALL, SIZES, type Fall } from "./canopy";
import {
  exitPlane,
  SEARCH_MS,
  steerChute,
  type Chute,
  type ChuteSearch,
  type GlideWorld,
} from "./chute";
import type { createChuteModel } from "./chuteModel";
import { blendPlane, bumpStrength, launchPlane, stepPlane, type PlaneWorld } from "./flight";
import type { createPlaneModel } from "./model";
import type { Solids } from "./solids";

/**
 * The airplane stays within 150 m of the playable circles. The terrain corners beyond were
 * filled with a flat base height and drop by up to 20.6 m at least 211 m from the edge (REQ-049).
 */
export const FLY_MARGIN = 150;

/** The directions in which the rim of the fallen canopy is tested. */
const RIM_TURNS = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** What the airplane needs of the game. */
export interface PlaneGame {
  /** REQ-104: whose airplane it is. */
  readonly who: Shaken;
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
  readonly chute: Pick<ReturnType<typeof createChuteModel>, "group" | "hang" | "fall">;
  readonly canStand: (x: number, z: number) => boolean;
  /** The same, with no fence between `from` and there (CR-09). */
  readonly canReach: (from: Spot) => (x: number, z: number) => boolean;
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
  /**
   * After the touch: the steps since then, how the canopy falls, and whether the figure stands on its
   * own feet again.
   */
  let landed: { steps: number; fall: Fall; stands: boolean } | undefined;
  const airPose = createFigurePose();
  /** They load after the first picture. Without them the figure hangs and lands as it stands. */
  let poses: typeof import("./landingPose") | undefined;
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

  /** Where the figure fits beside the vehicles and people of this picture. */
  let fits = figureFits(game.bodiesNow);
  /** What a figure in the air must not come down on, and what it must not glide through. */
  const airWorld: GlideWorld = {
    groundAt: world.heightAt,
    touches: (x, y, z, radius) => solids.touch(x, y, z, radius) > 0,
    canStand: (x, z) => canStand(x, z) && fits(x, z),
    topAt: (x, z) => Math.max(solids.roofTop(x, z, RADIUS), solids.treeTop(x, z)),
    inside: world.area.contains,
  };
  /** The search for a free place goes on over some pictures (REQ-073). */
  let until = 0;
  const search: ChuteSearch = { more: () => performance.now() < until };

  /** The figure on its own feet at a place, looking ahead. */
  function standAt(spot: Spot, heading: number) {
    game.placeWalker(spot, heading);
    play.orbit = { ...play.orbit, yaw: heading };
    unpack();
  }
  function unpack() {
    if (pogoInBag) options.mountPogo();
  }

  /** The walker keeps its place under the parachute, so that everything sees the player there. */
  function hang({ x, y, z, heading, lean }: Chute) {
    game.placeWalker({ x, z }, heading, y);
    canopy.group.position.set(x, y, z);
    canopy.group.rotation.y = heading;
    canopy.hang(lean, y - world.heightAt(x, z));
  }

  /** True where a cloth of this radius lies in no wall and no trunk. */
  function liesFree(x: number, z: number, radius: number) {
    const rim = Math.max(0, radius - RADIUS);
    return (
      canStand(x, z) &&
      RIM_TURNS.every((turn) => canStand(x + rim * Math.cos(turn), z + rim * Math.sin(turn)))
    );
  }

  /** The feet touch the ground: the canopy falls to a free side, smaller where it is narrow. */
  function touchDown({ x, z, heading }: Chute) {
    game.placeWalker({ x, z }, heading);
    const beside = (side: number, size: number) =>
      [
        x + side * size * LIES_ASIDE * Math.cos(heading),
        z - side * size * LIES_ASIDE * Math.sin(heading),
      ] as const;
    const falls = SIZES.flatMap((size) => ([1, -1] as const).map((side) => ({ side, size })));
    const { side, size } = falls.find((one) =>
      liesFree(...beside(one.side, one.size), one.size * LIES_RADIUS),
    ) ??
      // No room on both sides: at least its middle lies in no wall.
      falls.slice(-2).find((one) => canStand(...beside(one.side, one.size))) ?? {
        side: OPEN_FALL.side,
        size: SIZES[2],
      };
    const rise = world.heightAt(...beside(side, size)) - world.heightAt(x, z);
    landed = { steps: 0, fall: { side, size, rise }, stands: false };
  }

  const isLanding = () => landed?.stands === false;

  /** The figure walks again, or is back on its pogo stick. The canopy goes on falling. */
  function stand() {
    if (!landed || landed.stands) return;
    landed.stands = true;
    unpack();
  }

  function stepLanding(steps: number) {
    if (!landed) return;
    landed.steps += steps;
    const at = landed.steps * STEP;
    canopy.fall(at, landed.fall);
    if (at >= LANDING.walks) stand();
    if (at >= LANDING.gone) landed = undefined;
  }

  /** REQ-071: out of the airplane, on foot; the vehicle stays where it was left. */
  function leave({ plane }: Flight) {
    pogoInBag = play.pogo !== undefined;
    options.leavePogo();
    solids.prepare(plane.x, plane.z);
    fits = figureFits(game.bodiesNow);
    const { x, z } = world.area.clampFlyTarget(plane.x, plane.z, 0);
    const reached = options.canReach({ x, z });
    const exit = exitPlane(
      { x, y: plane.y, z, heading: plane.heading },
      { ...airWorld, canStand: (px, pz) => reached(px, pz) && fits(px, pz) },
    );
    if (!exit.chute) {
      standAt(exit.spot ?? options.home, plane.heading);
      return;
    }
    search.ways = undefined;
    play.chute = exit.chute;
    hang(play.chute);
    play.orbit = { ...play.orbit, yaw: plane.heading };
  }

  return {
    /** V or the touch Fly button (REQ-057): the airplane takes off here, or the player leaves it. */
    toggle() {
      if (play.chute || options.refuses()) return;
      stand();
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
    /** Another view: the airplane is there only in its own, and the canopy only on foot. */
    show(view: Mode) {
      if (landed && view !== "walk") {
        landed = undefined;
        canopy.group.visible = false;
      }
      if (view !== "fly") play.flight = undefined;
      model.group.visible = play.flight !== undefined;
    },
    /** The houses and trees around are ready when V starts the airplane (REQ-057). */
    warmUp: ({ view }: Pick<PlayerMoment, "view">) => {
      if (view === "fly") return;
      const { x, z } = view === "car" ? play.car : play.walker;
      solids.warmUp(x, z);
    },
    /** Fixed steps of the airplane, its model and its camera (REQ-057). */
    fly({ seconds, steps, rest }: PlayerMoment, { forward, strafe, run }: MoveInput, rise: number) {
      if (!play.flight) return;
      const { plane, pose, view } = play.flight;
      for (let step = 0; step < steps; step++) {
        stepPlane(plane, { forward, turn: strafe, rise, fast: run }, planeWorld);
        game.effects.bump(bumpStrength(plane.bump), game.who);
      }
      blendPlane(plane, rest / STEP, pose);
      model.update(pose, plane.power, seconds);
      const steering = forward !== 0 || strafe !== 0 || rise !== 0;
      updatePlaneCamera(view, pose, seconds, steering, solids);
      model.group.visible = showsPlane(view);
      game.watch(view);
    },
    /** True from the touch until the figure walks again. */
    get landing() {
      return isLanding();
    },
    /** Something else begins: the landing is over at once. */
    stand,
    /** Loads the poses of the figure under the parachute (REQ-080). */
    async loadPoses() {
      poses = await import("./landingPose");
    },
    /** The figure at the lines or landing; undefined when it is not in the air. */
    pose(base: FigurePose): FigurePose | undefined {
      const { chute } = play;
      if (chute) {
        return poses?.hangingPose(
          base,
          chute.lean,
          chute.y - world.heightAt(chute.x, chute.z),
          airPose,
        );
      }
      if (!landed || landed.stands) return undefined;
      return poses?.landingPose(base, landed.steps * STEP, airPose);
    },
    /**
     * Fixed steps under the parachute and of the landing (REQ-071): it glides ahead, sinks and is
     * steered a little. False when the figure walks.
     */
    glide(steps: number, input: MoveInput): boolean {
      stepLanding(steps);
      if (!play.chute) {
        if (!isLanding()) return false;
        for (let step = 0; step < steps; step++) options.stepErrands();
        return true;
      }
      fits = figureFits(game.bodiesNow);
      until = performance.now() + SEARCH_MS;
      const { strafe, forward } = input;
      for (let step = 0; step < steps && play.chute; step++) {
        solids.prepare(play.chute.x, play.chute.z);
        const { yaw } = play.orbit;
        const next = steerChute(play.chute, { strafe, forward, yaw }, airWorld, search);
        play.chute = next.chute;
        hang(play.chute);
        options.stepErrands();
        if (!next.landed) continue;
        play.chute = undefined;
        touchDown(next.chute);
      }
      return true;
    },
  };
}
export type PlaneScene = ReturnType<typeof createPlaneScene>;
