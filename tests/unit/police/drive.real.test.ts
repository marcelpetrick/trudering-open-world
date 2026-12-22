// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051 on the shipped map: the police car reaches the player from places all over both
// circles, and it is never in a house, a wall, a fence, a tree or a post on the way.
import { describe, expect, it } from "vitest";
import { collideCar } from "../../../src/car/collision";
import { lanePose, type Lane } from "../../../src/npc/graph";
import { createRng } from "../../../src/npc/rng";
import { laneSlots } from "../../../src/npc/spawn";
import { carPose, createCar, extendRoute } from "../../../src/npc/traffic";
import {
  NO_CHASE,
  recordHit,
  stepChase,
  type ChasePhase,
  type ChaseState,
} from "../../../src/police/chase";
import { createPoliceDriver, type PolicePose } from "../../../src/police/drive";
import { POLICE } from "../../../src/police/rules";
import type { Motion } from "../../../src/police/steer";
import { loadRealWorld } from "./realWorld";

const world = loadRealWorld();
const places = laneSlots(world.graph).filter(({ x, z }) => world.contains(x, z));
const settings = { enabled: () => true, driving: true };

function startChase(): ChaseState {
  return ["a", "b", "c", "d"].reduce((state, key) => recordHit(state, key, settings), NO_CHASE);
}

/** One chase of a player whose car is at `playerAt(step)`; stops when it leaves `until`. */
function chase(seed: number, playerAt: (step: number) => Motion, until: readonly ChasePhase[]) {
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
  const seen = { state, seconds: 0, leaving: 0, bad: 0, jumps: 0, first };
  for (let step = 0; step < 60 * 200 && until.includes(state.phase); step++) {
    const player = playerAt(step);
    // The camera looks along the heading of the player, 90 degrees wide.
    const canSee = (x: number, z: number) =>
      Math.cos(Math.atan2(x - player.x, z - player.z) - player.heading) > Math.SQRT1_2;
    const boxes = [{ ...player, halfLength: 2.05, halfWidth: 0.9 }];
    const pose = police.step(state.phase, { player, boxes, canSee });
    if (pose) {
      seen.first ??= pose;
      const at = { ...pose, steerAngle: 0 };
      const inside = world.collider.insideFootprint(pose.x, pose.z);
      if (inside || collideCar(world.grid, at, at).contact) seen.bad += 1;
      const moved = before ? Math.hypot(pose.x - before.x, pose.z - before.z) : 0;
      if (moved > 0.6) seen.jumps += canSee(pose.x, pose.z) ? 1 : 0;
    }
    before = pose;
    state = stepChase(state, { ...settings, player, police: pose });
    seen.seconds = step / 60;
    if (state.phase === "leaving") seen.leaving += 1 / 60;
  }
  return { ...seen, state };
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

  it("catches a player who drives at 50 km/h for 40 s and then stops, on 4 routes", () => {
    const random = createRng(50);
    const { graph } = world;
    const pick = (count: number) => random.int(count);
    for (let i = 0; i < 4; i++) {
      const slot = places[random.int(places.length)] as (typeof places)[number];
      const start = { id: 1, lane: slot.ref, s: slot.at, speed: 0, variant: 0, paint: 0 };
      const car = createCar(graph, start, pick);
      const playerAt = (step: number): Motion => {
        const speed = step < 60 * 40 ? 50 / 3.6 : 0;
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
      const { state, bad, jumps } = chase(i, playerAt, ["chasing"]);
      expect({ i, phase: state.phase, bad, jumps }).toEqual({
        i,
        phase: "caught",
        bad: 0,
        jumps: 0,
      });
    }
  }, 60_000);

  it("drives off after the catch without touching a house or a tree, at 4 places", () => {
    const random = createRng(9);
    for (let i = 0; i < 4; i++) {
      const slot = places[random.int(places.length)] as (typeof places)[number];
      const player = { ...lanePose(world.graph.lanes[slot.ref] as Lane, slot.at), speed: 0 };
      const all = ["chasing", "caught", "leaving"] as const;
      const { state, bad, leaving } = chase(i, () => player, all);
      expect({ i, phase: state.phase, bad }).toEqual({ i, phase: "idle", bad: 0 });
      // It went out of view, not by the time limit.
      expect(leaving).toBeGreaterThan(1);
      expect(leaving).toBeLessThan(POLICE.leaveTime - 1);
    }
  }, 60_000);
});
