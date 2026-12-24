// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-067: on the streets of the shipped map no car takes off by itself. The ground is a 2 m grid with
// kerbs of 12 and 15 cm on it.
import { expect, test } from "vitest";
import { leaveGround } from "../../../src/car/flight";
import { VEHICLES, type VehicleSpec } from "../../../src/car/spec";
import { lanePose } from "../../../src/npc/graph";
import { loadRealWorld } from "../realWorld";

const { graph, groundAt } = loadRealWorld();

/** The numbers of the lanes with a jump at a speed above their limit (km/h), driven also beside the lane, over the kerb. */
function jumps(spec: VehicleSpec, extra: number): Set<number> {
  const found = new Set<number>();
  graph.lanes.forEach((lane, index) => {
    const speed = lane.speed + extra / 3.6;
    const step = speed / 60;
    for (const side of [0, 3]) {
      for (let along = 0; along + step < lane.length; along += 1.7) {
        const { x, z, heading } = lanePose(lane, along);
        const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
        const from = { x: x - side * cos, z: z + side * sin };
        const to = { x: from.x + sin * step, z: from.z + cos * step };
        const flight = leaveGround(from, to, spec, groundAt);
        if (flight) found.add(index);
      }
    }
  });
  return found;
}

test.each(VEHICLES)(
  "the wheels of vehicle %# stay on every street at the limit, and faster on nearly all",
  (spec) => {
    expect(graph.lanes.length).toBeGreaterThan(3900);
    expect(jumps(spec, 0)).toEqual(new Set());
    // 20 km/h too fast, a car lifts off where a street runs over a real crest.
    expect(jumps(spec, 20).size).toBeLessThanOrEqual(10);
  },
  60_000,
);
