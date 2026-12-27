// SPDX-License-Identifier: GPL-3.0-or-later
/** A bus stop on a straight test street, and the bus that stands at it (REQ-090). */
import { bus } from "../../../src/car/busSpec";
import type { Pose, RoadGraph } from "../../../src/npc/graph";
import { createRoads } from "../../../src/police/route";
import { createStops, type StopSite } from "../../../src/riders/stops";
import { graphOf, lane } from "../npc/fixtures";

/** One lane from z = 0 to 200 at x = 0. It looks to +z, so its right side is -x. */
export const street = (walk?: { xz: number[]; e: number[] }): RoadGraph =>
  graphOf(
    [
      lane(
        [
          [0, 0],
          [0, 200],
        ],
        50,
        [],
        { to: 0 },
      ),
    ],
    walk,
  );

/** A stop on the right of the lane, 4 m from its middle; its heading points away from the road. */
export const site = (z: number, x = -4, heading = Math.PI): StopSite => ({ x, z, heading });

export const stopsOf = (sites: readonly StopSite[], graph = street()) =>
  createStops(sites, createRoads(graph), graph.lanes);

/** The bus on the lane with its front door at this z. */
export const busAt = (z: number, changes: Partial<Pose> = {}): Pose => ({
  x: 0,
  z: z - bus.exit.along,
  heading: 0,
  ...changes,
});
