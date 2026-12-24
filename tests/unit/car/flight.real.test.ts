// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-067: on the streets of the shipped map no car takes off by itself. The ground is a 2 m grid with
// kerbs of 12 and 15 cm on it.
import { expect, test } from "vitest";
import { leaveGround } from "../../../src/car/flight";
import { VEHICLES, type VehicleSpec } from "../../../src/car/spec";
import { lanePose } from "../../../src/npc/graph";
import type { RoadSurface } from "../../../src/roads/height";
import { loadRealWorld } from "../realWorld";

const { manifest, graph, groundAt, surfaceAt } = loadRealWorld();
/** The first two circles, around the Turnerschule and the Markgrafenschule. */
const HOME = (manifest.area?.circles ?? []).slice(0, 2);

interface TakeOff {
  readonly lane: number;
  /** Metres to the right of the lane; 0 is on the lane itself. */
  readonly side: number;
  readonly surface: RoadSurface;
  /** In one of the first two circles. */
  readonly home: boolean;
}

/** Every take-off along the lanes at a speed above their limit (km/h), so many metres beside them. */
function takeOffs(spec: VehicleSpec, extra: number, sides: readonly number[]): TakeOff[] {
  const found: TakeOff[] = [];
  graph.lanes.forEach((lane, index) => {
    const speed = lane.speed + extra / 3.6;
    const step = speed / 60;
    for (const side of sides) {
      for (let along = 0; along + step < lane.length; along += 1.7) {
        const { x, z, heading } = lanePose(lane, along);
        const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
        const from = { x: x - side * cos, z: z + side * sin };
        const to = { x: from.x + sin * step, z: from.z + cos * step };
        if (!leaveGround(from, to, spec, groundAt)) continue;
        found.push({
          lane: index,
          side,
          surface: surfaceAt(from.x, from.z),
          home: HOME.some(([cx, cz, radius]) => Math.hypot(from.x - cx, from.z - cz) <= radius),
        });
      }
    }
  });
  return found;
}

/** Beside a lane and off the drawn street: gardens, banks and the walls of ramps and cellars. */
const isFreeGround = ({ side, surface }: TakeOff) => side !== 0 && surface === "other";
const lanes = (found: readonly TakeOff[]) => new Set(found.map(({ lane }) => lane));

test.each(VEHICLES)(
  "the wheels of vehicle %# stay on every street at the limit, and faster on nearly all",
  (spec) => {
    expect(graph.lanes.length).toBeGreaterThan(3900);
    const slow = takeOffs(spec, 0, [0, 3]);
    // The ground beside the street counts too, over the kerb, in the first two circles.
    expect(lanes(slow.filter(({ home }) => home))).toEqual(new Set());
    // In the third circle some pits lie close to a lane. A car gets there only off the street.
    expect(lanes(slow.filter((jump) => !isFreeGround(jump)))).toEqual(new Set());
    for (const lane of lanes(slow)) expect(PITS_BESIDE_LANES).toContain(lane);
    // 20 km/h too fast, a car lifts off where a street runs over a real crest.
    const fast = takeOffs(spec, 20, [0, 3]);
    expect(lanes(fast.filter(({ home }) => home)).size).toBeLessThanOrEqual(10);
    expect(
      lanes(fast.filter((jump) => !jump.home && !isFreeGround(jump))).size,
    ).toBeLessThanOrEqual(10);
  },
  60_000,
);

/**
 * Lanes of the third circle with a pit 3 m beside them, all off the street: a garden bank at
 * Matterhornstraße (87), cellar steps at Bognerhofweg (1031), a light shaft at the wall of a hall
 * (1607) and the ramp of an underground garage between hedges at Mönchbergstraße (1765).
 */
const PITS_BESIDE_LANES = [87, 1031, 1607, 1765];

/** Beside this lane at Feldbergstraße the drawn street begins on the ramp of a garage, 3 m deep. */
const GARAGE_RAMP = { lane: 2009, side: -2 };

test.each(VEHICLES)(
  "no part of a carriageway within 3 m of a lane throws vehicle %# up at the limit",
  (spec) => {
    const found = takeOffs(spec, 0, [-3, -2, -1, 0, 1, 2, 3]);
    const street = found.filter(
      ({ lane, side, surface }) =>
        surface === "carriageway" && !(lane === GARAGE_RAMP.lane && side === GARAGE_RAMP.side),
    );
    expect(lanes(street)).toEqual(new Set());
  },
  120_000,
);
