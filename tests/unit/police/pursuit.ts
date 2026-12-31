// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A chase on the shipped map with a player who drives (REQ-061), to see how often one to four police
 * cars catch them. The player follows the lanes, slows down in bends and speeds up again. A police
 * car in front stops them; then they steer round it at walking pace, but not round two at once.
 */
import { boxContact } from "../../../src/cars/collision";
import type { Lane } from "../../../src/npc/graph";
import { createRng } from "../../../src/rng";
import { laneSlots } from "../../../src/npc/spawn";
import { carPose, createCar, extendRoute } from "../../../src/npc/traffic";
import { NO_CHASE, recordHit, stepChase, type ChaseState } from "../../../src/police/chase";
import type { PolicePose } from "../../../src/police/drive";
import { bodyOf } from "../../../src/police/slots";
import { createSquad, type SquadCar } from "../../../src/police/squad";
import { bendSpeed, type Motion } from "../../../src/police/steer";
import type { loadRealWorld } from "./realWorld";

type World = ReturnType<typeof loadRealWorld>;

/** The player's engine and brakes in m/s², and the speed at which they steer round a car. */
const ENGINE = 4;
const BRAKES = 8;
const SQUEEZE = 15 / 3.6;
/** The stop after a crash into a police car, in steps. */
const CRASH = 30;
const SIZE = { halfLength: 2.05, halfWidth: 0.9 };

/** A player on the lanes from a random place who wants to drive at `top` m/s. */
export function drivingPlayer(world: World, seed: number, top: number) {
  const random = createRng(seed);
  const pick = (count: number) => random.int(count);
  const { graph } = world;
  const places = laneSlots(graph).filter(({ x, z }) => world.contains(x, z));
  const slot = places[pick(places.length)] as (typeof places)[number];
  const start = { id: 1, lane: slot.ref, s: slot.at, speed: 0, variant: 0, paint: 0 };
  const car = createCar(graph, start, pick);
  let speed = Math.min(top, 50 / 3.6);
  let stopped = 0;
  const advance = (way: number) => {
    car.s += way;
    let { length } = graph.lanes[car.lane] as Lane;
    while (car.s > length && car.route.length > 0) {
      car.s -= length;
      car.lane = car.route.shift() as number;
      ({ length } = graph.lanes[car.lane] as Lane);
    }
    extendRoute(graph, car, pick);
  };
  const headingAhead = (distance: number) => {
    const probe = { ...car, s: car.s + distance, route: [...car.route] };
    let { length } = graph.lanes[probe.lane] as Lane;
    while (probe.s > length && probe.route.length > 0) {
      probe.s -= length;
      probe.lane = probe.route.shift() as number;
      ({ length } = graph.lanes[probe.lane] as Lane);
    }
    return carPose(graph, probe).heading;
  };
  return (police: readonly PolicePose[]): Motion => {
    const pose = carPose(graph, car);
    const [sin, cos] = [Math.sin(pose.heading), Math.cos(pose.heading)];
    const ahead = { ...pose, x: pose.x + sin, z: pose.z + cos, ...SIZE };
    const inFront = police.filter(
      (other) =>
        (other.x - pose.x) * sin + (other.z - pose.z) * cos > 0 && boxContact(ahead, bodyOf(other)),
    ).length;
    if (inFront > 0 && speed > SQUEEZE) {
      speed = 0;
      stopped = CRASH;
    }
    stopped = Math.max(0, stopped - 1);
    const wanted = inFront > 1 ? 0 : inFront === 1 ? SQUEEZE : top;
    const limit =
      stopped > 0 ? 0 : Math.min(wanted, top > 25 ? fast(speed) : bendSpeed(headingAhead, speed));
    speed =
      limit > speed ? Math.min(limit, speed + ENGINE / 60) : Math.max(limit, speed - BRAKES / 60);
    advance(speed / 60);
    return { ...carPose(graph, car), speed };
  };
  /** bendSpeed ends at the top speed of the police; a fast player only heeds the bends themselves. */
  function fast(now: number): number {
    const allowed = bendSpeed(headingAhead, now);
    return allowed >= 25 - 1e-9 ? top : allowed;
  }
}

export interface Outcome {
  readonly caught: boolean;
  readonly seconds: number;
  /** Most steps in a row in which two police cars overlapped, and steps in all. */
  readonly touched: number;
  /** Police cars that came. */
  readonly came: number;
}

/** One chase to its end. `incidents`: how often the player has rammed a police car. */
export function pursuit(
  world: World,
  seed: number,
  top: number,
  cars: readonly SquadCar[],
  incidents = 0,
): Outcome {
  const random = createRng(1000 + seed);
  const squad = createSquad(
    {
      graph: world.graph,
      grid: () => world.grid,
      heightAt: () => 0,
      contains: world.contains,
      pick: (count) => random.int(count),
    },
    cars,
  );
  const settings = { enabled: () => true, driving: true };
  let state = ["a", "b", "c", "d"].reduce<ChaseState>(
    (now, key) => recordHit(now, key, settings),
    NO_CHASE,
  );
  const drive = drivingPlayer(world, seed, top);
  let poses: PolicePose[] = [];
  let touched = 0;
  const came = new Set<number>();
  for (;;) {
    const player = drive(poses);
    const canSee = (x: number, z: number) =>
      Math.cos(Math.atan2(x - player.x, z - player.z) - player.heading) > Math.SQRT1_2;
    const all = squad.step(
      state.phase,
      { player, boxes: [{ ...player, ...SIZE }], people: [], canSee },
      incidents,
    );
    all.forEach((pose, index) => pose && came.add(index));
    poses = all.filter((pose) => pose !== undefined);
    const bodies = poses.map(bodyOf);
    if (
      bodies.some((one, i) =>
        bodies.some((two, k) => k > i && (boxContact(one, two)?.depth ?? 0) > 0.01),
      )
    )
      touched += 1;
    const away = (pose: PolicePose) => Math.hypot(pose.x - player.x, pose.z - player.z);
    const police = poses.reduce<PolicePose | undefined>(
      (best, pose) => (best && away(best) <= away(pose) ? best : pose),
      undefined,
    );
    state = stepChase(state, { ...settings, player, police });
    if (state.phase === "chasing") continue;
    const seconds = state.step / 60;
    return {
      caught: state.phase === "caught",
      seconds,
      touched,
      came: came.size,
    };
  }
}
