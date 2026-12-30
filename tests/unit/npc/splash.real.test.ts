// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096 on the shipped map: hundreds of balloons around the start. Nobody steps nearer to a lane
// because of one, and everybody walks on.
import { expect, it } from "vitest";
import { pedestrianPose, type Pedestrian } from "../../../src/npc/pedestrians";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { ASIDE_SECONDS, createLaneRoom, isReacting } from "../../../src/npc/splash";
import { loadRealWorld } from "../police/realWorld";
import { alone } from "./alone";

const { graph, carSpawn, collider } = loadRealWorld();
const [x = 0, , z = 0] = carSpawn;
const DT = 1 / 30;
const ring = { min: 60, max: 180, despawn: 2000, target: 200 };
const { insideFootprint } = collider;

it("nobody steps nearer to a lane, from whatever side the balloon comes (REQ-096)", () => {
  const room = createLaneRoom(graph.lanes);
  const npc = createNpcSimulation(graph, { seed: 7, pedestrianRing: ring, insideFootprint });
  npc.step(DT, alone({ x, z }));
  expect(npc.pedestrians.length).toBeGreaterThan(90);
  const placeOf = (one: Pedestrian) => pedestrianPose(graph.walk, one);
  let [hits, asides, nearRoad] = [0, 0, 0];
  let [worstStep, worst] = [0, 0];
  for (let round = 0; round < 8; round++) {
    const angle = (round * Math.PI) / 4;
    /** How much room each of them had when they stopped. */
    const rooms = new Map<Pedestrian, number>();
    for (const one of npc.pedestrians) {
      const at = placeOf(one);
      expect(
        npc.splash(at.x + Math.sin(angle), at.z + Math.cos(angle), 1.001, "water", 0),
      ).toBeGreaterThan(0);
    }
    for (let i = 0; i < 90; i++) {
      const before = npc.pedestrians.map((one) => ({ one, at: placeOf(one) }));
      npc.step(DT, alone({ x, z }));
      for (const { one, at } of before) {
        if (!isReacting(one.splash)) continue;
        const had = rooms.get(one);
        const { x: nowX, z: nowZ } = placeOf(one);
        if (had !== undefined) {
          worst = Math.max(worst, had - room(nowX, nowZ));
          continue;
        }
        // Now they stop, and have chosen where they step.
        const start = room(at.x, at.z);
        rooms.set(one, start);
        hits += 1;
        if (start < 1.8) nearRoad += 1;
        const [dx, dz] = [one.jumpX * ASIDE_SECONDS, one.jumpZ * ASIDE_SECONDS];
        if (dx !== 0 || dz !== 0) asides += 1;
        worstStep = Math.max(worstStep, start - room(at.x + dx, at.z + dz));
      }
    }
  }
  expect(hits).toBeGreaterThan(700);
  expect(asides).toBeGreaterThan(500);
  expect(nearRoad).toBeGreaterThan(50);
  expect(worstStep).toBeLessThan(1e-5);
  // People who stand close together make room for each other, with or without a balloon.
  expect(worst).toBeLessThan(0.3);
  for (let i = 0; i < 300; i++) npc.step(DT, alone({ x, z }));
  expect(npc.pedestrians.filter(({ splash }) => isReacting(splash))).toEqual([]);
}, 60_000);
