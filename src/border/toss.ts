// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: who crosses the red line is thrown back into the map: the vehicle of the player, with or
 * without them, and the figure on foot or on the pogo stick. It asks for places only, so a new kind
 * of vehicle needs nothing here. In the air the vehicle and the walker take their steps from here
 * (`play.toss`), so nothing stops them and nothing hurts them. Each player has a throw of their own
 * (REQ-104).
 */
import { newCarSession } from "../car/session";
import type { FigurePose } from "../character/pose";
import { vehicleBox } from "../game/bodies";
import type { Game } from "../game/features";
import { currentMode } from "../game/mode";
import { othersOf } from "../game/others";
import type { Toss } from "../game/play";
import { RADIUS, STEP } from "../game/walker";
import type { Part } from "../guard/parts";
import type { Player } from "../players/player";
import {
  FLIGHT_STEPS,
  isOver,
  placeOf,
  startThrow,
  stepThrow,
  type Aloft,
  type Start,
  type Throw,
} from "./arc";
import { flapPose } from "./flap";
import { clearIn, landingPlaces, type LandingWorld, type Pose, type Size } from "./landing";
import { LINE } from "./shape";

/** The place of the landing is looked at so often (steps), and the last time so long before it. */
const LOOKS_EVERY = 6;
const LAST_LOOK = 45;
/** Without a free place nobody flies, and the search waits so many steps. */
const WAITS = 60;
/** The vehicle comes down on its springs with this speed (m/s). */
const SINKS = 5;
const FIGURE: Size = { long: RADIUS, wide: RADIUS };

export type TossGame = Pick<Game, "groundAt" | "bodiesNow" | "players" | "police">;
export interface TossOptions {
  readonly world: LandingWorld;
  /** The called car drives by itself (REQ-071), and its way may lead over the line. */
  readonly called: () => boolean;
  /** An error in a step puts everybody down (REQ-080) and does not end the game. */
  readonly guard: Pick<Part, "run">;
  /** `mine`: it is the player who flies, and not their empty vehicle. */
  readonly thrown: (at: Start, size: Size, mine: boolean) => void;
  readonly landed: (at: Start, size: Size, mine: boolean) => void;
  /** Where the throws of the other players come down now. */
  readonly landings: () => readonly Landing[];
}

type Kind = "vehicle" | "figure";
/** A place that somebody in the air comes down on, as a thing that stands there. */
type Landing = Parameters<typeof clearIn>[2][number];
interface Flying {
  readonly size: Size;
  readonly places: readonly Pose[];
  /** The way over the ground at the start (radians), which tells ahead from backwards. */
  readonly way: number;
  now: Throw;
}

/** The throw of one player and of their vehicle. */
export function createToss(
  game: TossGame,
  player: Pick<Player, "play" | "place" | "held" | "placeWalker">,
  { world, called, guard, thrown, landed, landings }: TossOptions,
) {
  const { groundAt } = game;
  const { play } = player;
  const onGround = (pose: Pose): Start => ({ ...pose, y: groundAt(pose.x, pose.z) });
  let vehicle: (Flying & { car: typeof play.car; top: number }) | undefined;
  let figure: (Flying & { walker: typeof play.walker }) | undefined;
  let waits = 0;
  let count = 0;

  const isMine = (kind: Kind) => kind === "figure" || player.place().state === "car";

  const landingOf = (flying: Flying | undefined): Landing[] => {
    if (!flying) return [];
    const { now, size } = flying;
    const { x, z, heading } = now.to;
    return [{ x, z, heading, halfLength: size.long, halfWidth: size.wide, speed: 0 }];
  };

  /**
   * Everything that stands or drives, without the player and what they fly in, and the places where
   * others come down: nobody lands in somebody else.
   */
  const others = (kind: Kind) => [
    ...landings(),
    ...landingOf(kind === "figure" ? vehicle : figure),
    // The list of the game has the players as the first one meets them.
    ...game.bodiesNow({ without: ["vehicle", "walker", "others"] }),
    ...othersOf(game.players, player),
    ...(kind === "figure" ? [vehicleBox({ car: play.car, spec: play.vehicle.spec })] : []),
  ];

  function begin(kind: Kind, from: Start, size: Size): Flying | undefined {
    const places = landingPlaces(world, from, size);
    const bodies = others(kind);
    const free = places.find((pose) => clearIn(pose, size, bodies, FLIGHT_STEPS * STEP));
    const to = free ?? places[0];
    if (!to) {
      waits = WAITS;
      return undefined;
    }
    count += 1;
    thrown(from, size, isMine(kind));
    const way = Math.atan2(to.x - from.x, to.z - from.z);
    return { size, places, way, now: startThrow(from, onGround(to)) };
  }

  /** One step on; when somebody comes to its place, it takes the nearest free one. */
  function next(kind: Kind, { now, places, size }: Flying): Throw {
    const moved = stepThrow(now);
    const left = FLIGHT_STEPS - moved.steps;
    if (moved.steps % LOOKS_EVERY !== 0 || left < LAST_LOOK) return moved;
    const bodies = others(kind);
    if (clearIn(moved.to, size, bodies, left * STEP)) return moved;
    const { x, z } = moved.to;
    const [free] = places
      .filter((pose) => clearIn(pose, size, bodies, left * STEP))
      .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return free ? { ...moved, to: onGround(free) } : moved;
  }

  function moveVehicle(flying: NonNullable<typeof vehicle>, at: Aloft | Start) {
    const { damage } = play.session;
    const fresh = newCarSession(at);
    const above = at.y - groundAt(at.x, at.z);
    flying.top = Math.max(flying.top, above);
    const { from, steps } = flying.now;
    const inAir = "pace" in at && {
      // Along the nose, below 0 backwards: the wheels and the wind follow it.
      speed: Math.cos(at.heading - flying.way) < 0 ? -at.pace : at.pace,
      // The wheels and springs of the model stay as on the ground, or they would hang behind; the
      // view (view.ts) lifts all of it. Only the last step pushes the springs together.
      flight: {
        ...{
          y: at.base,
          climb: steps === FLIGHT_STEPS - 1 ? -SINKS : 0,
          above,
          top: flying.top,
          seconds: steps * STEP,
        },
        length: Math.hypot(at.x - from.x, at.z - from.z),
      },
    };
    play.session = { ...fresh, car: { ...fresh.car, ...inAir }, damage };
    flying.car = play.car;
    play.vehicle.ride?.(play.car, groundAt);
  }

  function moveFigure(flying: NonNullable<typeof figure>, at: Start, air: boolean) {
    const before = play.walker;
    player.placeWalker(at, at.heading, at.y);
    // The picture shows the figure between two steps.
    if (air) play.previousWalker = before;
    flying.walker = play.walker;
    if (!play.pogo) return;
    const { x, y, z, heading } = at;
    const still = { vx: 0, vy: 0, vz: 0, airborne: true, contact: 0, charge: 0 };
    const stick = { ...play.pogo, x, y, z, heading, ...still };
    play.previousPogo = air ? play.pogo : stick;
    play.pogo = stick;
  }

  function stepVehicle() {
    // Somebody has put it to another place, so that place counts.
    if (play.car !== vehicle?.car) vehicle = undefined;
    if (!vehicle) return;
    const { size } = vehicle;
    const now = (vehicle.now = next("vehicle", vehicle));
    const over = isOver(now);
    moveVehicle(vehicle, over ? now.aim : placeOf(now));
    if (!over) return;
    vehicle = undefined;
    landed(now.aim, size, isMine("vehicle"));
  }

  function stepFigure() {
    if (play.walker !== figure?.walker) figure = undefined;
    if (!figure) return;
    const now = (figure.now = next("figure", figure));
    const over = isOver(now);
    moveFigure(figure, over ? now.aim : placeOf(now), !over);
    if (!over) return;
    figure = undefined;
    landed(now.aim, FIGURE, true);
  }

  const highAt = ({ x, y, z }: Start) => y - groundAt(x, z);
  const flights: Toss = {
    get vehicle() {
      if (!vehicle) return undefined;
      const flying = vehicle;
      return {
        height: highAt(placeOf(flying.now)),
        step: () => {
          guard.run(stepVehicle, undefined);
        },
      };
    },
    get figure() {
      if (!figure) return undefined;
      const flying = figure;
      const { x, y, z, heading } = placeOf(flying.now);
      return {
        ...{ x, y, z, heading },
        step: () => {
          guard.run(stepFigure, undefined);
        },
        pose(base: FigurePose) {
          const { steps } = flying.now;
          return flapPose(base, steps * STEP, steps / FLIGHT_STEPS, play.pogo !== undefined);
        },
      };
    },
  };
  play.toss = flights;

  const beyond = ({ x, z }: { readonly x: number; readonly z: number }) =>
    world.border.depth(x, z) < LINE;
  /** The pound (REQ-100) lies beyond the line. A borrowed bicycle is never in it. */
  const inPound = () => !play.parked && game.police.of(player).tookVehicle;

  return {
    /** The vehicle in the air, for the view. */
    get vehicle() {
      return vehicle?.now;
    },
    get flying() {
      return vehicle !== undefined || figure !== undefined;
    },
    /** Where the vehicle and the figure in the air come down. */
    get landings() {
      return [...landingOf(vehicle), ...landingOf(figure)];
    },
    /** All throws so far. */
    get count() {
      return count;
    },
    /** After the steps of a picture: whoever is beyond the line now flies. */
    watch(steps: number) {
      // Only who walks takes the steps of the figure: for anybody else the flight would never end.
      if (currentMode(play.mode) !== "walk") figure = undefined;
      waits = Math.max(0, waits - steps);
      if (waits > 0 || player.held()) return;
      const { car, session, walker, pogo } = play;
      if (!vehicle && session.wreck === undefined && beyond(car) && !called() && !inPound()) {
        const { length, width } = play.vehicle.spec;
        const { x, z, heading, flight } = car;
        const from = { x, z, heading, y: flight?.y ?? groundAt(x, z) };
        const flying = begin("vehicle", from, { long: length / 2, wide: width / 2 });
        vehicle = flying && { ...flying, car, top: 0 };
      }
      const { state } = player.place();
      if (figure || (state !== "foot" && state !== "pogo") || !beyond(walker)) return;
      const { x, z, heading } = walker;
      const flying = begin("figure", { x, z, heading, y: pogo?.y ?? groundAt(x, z) }, FIGURE);
      figure = flying && { ...flying, walker };
    },
    /** Puts everybody down at once and throws nobody any more. */
    end() {
      if (vehicle) moveVehicle(vehicle, vehicle.now.to);
      if (figure) moveFigure(figure, figure.now.to, false);
      vehicle = figure = undefined;
      play.toss = undefined;
    },
  };
}
