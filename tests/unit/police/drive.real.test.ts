// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051 on the shipped map: the police car reaches the player from places all over all
// circles, and it is never in a house, a wall, a fence, a tree or a post on the way. A-53: queues
// and yards do not stop it, it touches no person on foot, and a fast player still gets away.
import { describe, expect, it } from "vitest";
import { collideCar } from "../../../src/car/collision";
import { lanePose, type Lane } from "../../../src/npc/graph";
import { boxGap } from "../../../src/cars/collision";
import { createRng } from "../../../src/rng";
import { laneSlots } from "../../../src/npc/spawn";
import { carPose, createCar, extendRoute } from "../../../src/npc/traffic";
import {
  NO_CHASE,
  recordHit,
  stepChase,
  type ChasePhase,
  type ChaseState,
} from "../../../src/police/chase";
import {
  createPoliceDriver,
  HALF_LENGTH,
  HALF_WIDTH,
  type PolicePose,
} from "../../../src/police/drive";
import { POLICE } from "../../../src/police/rules";
import { clearOfWalls, gapToBody, peopleBoxes } from "../../../src/police/space";
import type { Motion } from "../../../src/police/steer";
import { loadRealWorld } from "./realWorld";
import { car as carBox, type Box } from "./street";

const world = loadRealWorld();
const places = laneSlots(world.graph).filter(({ x, z }) => world.contains(x, z));
const settings = { enabled: () => true, driving: true };

function startChase(): ChaseState {
  return ["a", "b", "c", "d"].reduce((state, key) => recordHit(state, key, settings), NO_CHASE);
}

/** What else is in the streets, and where the player stands once they have got out. */
interface Others {
  readonly cars?: readonly Box[];
  readonly out?: { readonly x: number; readonly z: number };
}

/** One chase of a player whose car is at `playerAt(step)`; stops when it leaves `until`. */
function chase(
  seed: number,
  playerAt: (step: number) => Motion,
  until: readonly ChasePhase[],
  { cars = [], out }: Others = {},
) {
  const random = createRng(seed);
  const police = createPoliceDriver({
    graph: world.graph,
    grid: () => world.grid,
    heightAt: () => 0,
    contains: world.contains,
    pick: (count) => random.int(count),
  });
  let state = startChase();
  let before: PolicePose | undefined;
  const first = undefined as PolicePose | undefined;
  const seen = { state, seconds: 0, leaving: 0, bad: 0, jumps: 0, moved: 0, gap: Infinity, first };
  for (let step = 0; step < 60 * 200 && until.includes(state.phase); step++) {
    const player = playerAt(step);
    // The camera looks along the heading of the player, 90 degrees wide.
    const canSee = (x: number, z: number) =>
      Math.cos(Math.atan2(x - player.x, z - player.z) - player.heading) > Math.SQRT1_2;
    const boxes = [{ ...player, halfLength: 2.05, halfWidth: 0.9 }, ...cars];
    const people = out && state.phase === "leaving" ? peopleBoxes([out]) : [];
    const pose = police.step(state.phase, { player, boxes, people, canSee });
    if (pose) {
      seen.first ??= pose;
      const at = { ...pose, steerAngle: 0 };
      const inside = world.collider.insideFootprint(pose.x, pose.z);
      if (inside || collideCar(world.grid, at, at).contact) seen.bad += 1;
      const moved = before ? Math.hypot(pose.x - before.x, pose.z - before.z) : 0;
      if (moved > 0.6) seen.jumps += canSee(pose.x, pose.z) ? 1 : 0;
      if (moved > 0.6) seen.moved += 1;
      const body = { ...pose, halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH };
      for (const box of cars) seen.gap = Math.min(seen.gap, boxGap(body, box));
      for (const person of people) seen.gap = Math.min(seen.gap, gapToBody(person, pose));
    }
    before = pose;
    state = stepChase(state, { ...settings, player, police: pose });
    seen.seconds = step / 60;
    if (state.phase === "leaving") seen.leaving += 1 / 60;
  }
  return { ...seen, state };
}

/** A player who drives along the lanes from a random place, at `speedAt(step)`. */
function driveAt(random: ReturnType<typeof createRng>, speedAt: (step: number) => number) {
  const { graph } = world;
  const pick = (count: number) => random.int(count);
  const slot = places[pick(places.length)] as (typeof places)[number];
  const start = { id: 1, lane: slot.ref, s: slot.at, speed: 0, variant: 0, paint: 0 };
  const car = createCar(graph, start, pick);
  return (step: number): Motion => {
    const speed = speedAt(step);
    car.s += speed / 60;
    let { length } = graph.lanes[car.lane] as Lane;
    while (car.s > length && car.route.length > 0) {
      car.s -= length;
      car.lane = car.route.shift() as number;
      ({ length } = graph.lanes[car.lane] as Lane);
    }
    extendRoute(graph, car, pick);
    return { ...carPose(graph, car), speed };
  };
}

describe("the police car in Trudering (REQ-051)", () => {
  it("catches a player who stands on the street, at 12 places", () => {
    const random = createRng(5);
    for (let i = 0; i < 12; i++) {
      const slot = places[random.int(places.length)] as (typeof places)[number];
      const player = { ...lanePose(world.graph.lanes[slot.ref] as Lane, slot.at), speed: 0 };
      const { state, bad, jumps, first, seconds } = chase(i, () => player, ["chasing"]);
      const away = Math.hypot((first?.x ?? 0) - player.x, (first?.z ?? 0) - player.z);
      expect({ i, phase: state.phase, bad, jumps }).toEqual({
        i,
        phase: "caught",
        bad: 0,
        jumps: 0,
      });
      expect(away).toBeGreaterThan(79);
      expect(away).toBeLessThan(151);
      expect(seconds).toBeLessThan(60);
    }
  }, 60_000);

  it("catches a player around the Feldbergschule and its sports ground (REQ-069)", () => {
    const near = places.filter(({ x, z }) => Math.hypot(x + 2100, z + 420) < 350);
    const random = createRng(69);
    for (let i = 0; i < 6; i++) {
      const slot = near[random.int(near.length)] as (typeof places)[number];
      const player = { ...lanePose(world.graph.lanes[slot.ref] as Lane, slot.at), speed: 0 };
      const { state, bad, jumps } = chase(i, () => player, ["chasing"]);
      expect({ i, phase: state.phase, bad, jumps }).toEqual({
        i,
        phase: "caught",
        bad: 0,
        jumps: 0,
      });
    }
  }, 60_000);

  it("catches a player who drives at 50 km/h for 40 s and then stops, on 4 routes", () => {
    const random = createRng(50);
    for (let i = 0; i < 4; i++) {
      const playerAt = driveAt(random, (step) => (step < 60 * 40 ? 50 / 3.6 : 0));
      const { state, bad, jumps } = chase(i, playerAt, ["chasing"]);
      expect({ i, phase: state.phase, bad, jumps }).toEqual({
        i,
        phase: "caught",
        bad: 0,
        jumps: 0,
      });
    }
  }, 60_000);

  it("catches a player behind a queue that stands on both lanes, at 8 places", () => {
    const random = createRng(53);
    // Where it is held up for long, it comes from elsewhere, out of view: at 6 of 60 such places (4 of 60
    // while each street had one width on all of its length), so at one of these 8 at most.
    let elsewhere = 0;
    for (let i = 0; i < 8;) {
      const slot = places[random.int(places.length)] as (typeof places)[number];
      const lane = world.graph.lanes[slot.ref] as Lane;
      if (slot.at < 45) continue;
      const player = { ...lanePose(lane, slot.at), speed: 0 };
      // Six cars behind the player, and six that come the other way beside them.
      const cars = [8, 14, 20, 26, 32, 38].flatMap((back) => {
        const { x, z, heading } = lanePose(lane, slot.at - back);
        const side = [x + 2.9 * Math.cos(heading), z - 2.9 * Math.sin(heading)] as const;
        return [carBox(x, z, { heading }), carBox(...side, { heading: heading + Math.PI })];
      });
      const { state, bad, jumps, moved, gap, seconds } = chase(i, () => player, ["chasing"], {
        cars,
      });
      expect({ i, phase: state.phase, bad, jumps }).toEqual({
        i,
        phase: "caught",
        bad: 0,
        jumps: 0,
      });
      elsewhere += moved;
      expect(gap).toBeGreaterThan(-1e-6);
      expect(seconds).toBeLessThan(60);
      i += 1;
    }
    expect(elsewhere).toBeLessThanOrEqual(1);
  }, 120_000);

  it("catches a player who stands off the street, at nine of ten places", () => {
    // Free places 11 to 37 m from the lanes, found with random numbers: yards, paths, meadows. The
    // police car does not get to a few of them, for example (-1404, 1272).
    const random = createRng(1);
    const PLACES = 24;
    let caught = 0;
    for (let i = 0; i < PLACES;) {
      const slot = places[random.int(places.length)] as (typeof places)[number];
      const [angle, away] = [random.next() * 2 * Math.PI, 12 + random.next() * 25];
      const [x, z] = [slot.x + Math.sin(angle) * away, slot.z + Math.cos(angle) * away];
      const player = { x, z, heading: random.next() * 2 * Math.PI, speed: 0 };
      const nearest = Math.min(...places.map((place) => Math.hypot(place.x - x, place.z - z)));
      if (nearest < 11 || !world.contains(x, z) || world.collider.insideFootprint(x, z)) continue;
      if (!clearOfWalls(world.grid, player, 0)) continue;
      const { state, bad, jumps } = chase(i, () => player, ["chasing"]);
      expect({ i, bad, jumps }).toEqual({ i, bad: 0, jumps: 0 });
      if (state.phase === "caught") caught += 1;
      i += 1;
    }
    expect(caught / PLACES).toBeGreaterThanOrEqual(0.9);
  }, 240_000);

  it("lets a player go who drives away at 140 km/h, on 4 routes", () => {
    const random = createRng(500);
    for (let i = 0; i < 4; i++) {
      const { state, seconds } = chase(
        i,
        driveAt(random, () => 140 / 3.6),
        ["chasing"],
      );
      expect({ i, phase: state.phase }).toEqual({ i, phase: "leaving" });
      expect(seconds).toBeLessThan(POLICE.chaseTime + 1);
    }
  }, 120_000);

  it("drives off after the catch and touches no house, no tree and no player on foot, at 8 places", () => {
    const random = createRng(9);
    for (let i = 0; i < 8; i++) {
      const slot = places[random.int(places.length)] as (typeof places)[number];
      const player = { ...lanePose(world.graph.lanes[slot.ref] as Lane, slot.at), speed: 0 };
      const all = ["chasing", "caught", "leaving"] as const;
      // They have got out on the left and stand beside the door.
      const { x, z, heading } = player;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const out = { x: x + 1.4 * cos + 0.4 * sin, z: z - 1.4 * sin + 0.4 * cos };
      const { state, bad, leaving, gap } = chase(i, () => player, all, { out });
      expect({ i, phase: state.phase, bad }).toEqual({ i, phase: "idle", bad: 0 });
      expect(gap).toBeGreaterThan(0);
      // It went out of view, not by the time limit.
      expect(leaving).toBeGreaterThan(1);
      expect(leaving).toBeLessThan(POLICE.leaveTime - 1);
    }
  }, 60_000);
});
