// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-041: a bent or broken traffic light goes dark, and traffic treats its junction as one
 * without lights (the give-way rules of REQ-026 then apply). A junction is a group of nodes
 * with lights whose centres lie within JUNCTION_REACH of each other (docs/tech.md, B9). On the shipped
 * slice this gives 12 junctions, the same from 28 m to 31 m, and every signal is nearer to a
 * node of its own junction than to any other junction by more than 10 m.
 */
import type { RoadGraph } from "./graph";
import type { TrafficLightState } from "./traffic";

export const JUNCTION_REACH = 30;

interface Point {
  x: number;
  z: number;
}

/** The centre of each node (by OSM node ID): the mean end point of the lanes that reach it. */
export function nodeCentres(graph: RoadGraph): Map<number, Point> {
  const sums = new Map<number, { x: number; z: number; count: number }>();
  for (const lane of graph.lanes) {
    if (lane.junction) continue;
    const id = graph.nodeIds[lane.node] as number;
    const sum = sums.get(id) ?? { x: 0, z: 0, count: 0 };
    sum.x += lane.xs[lane.xs.length - 1] as number;
    sum.z += lane.zs[lane.zs.length - 1] as number;
    sum.count += 1;
    sums.set(id, sum);
  }
  return new Map([...sums].map(([id, { x, z, count }]) => [id, { x: x / count, z: z / count }]));
}

/** Junction index per node with lights; nodes within reach of each other share one. */
function groupNodes(centres: Map<number, Point>, controlled: readonly number[]) {
  const nodes = [...new Set(controlled)].filter((id) => centres.has(id));
  const parent = nodes.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : root(parent[i] as number));
  nodes.forEach((a, i) => {
    const pa = centres.get(a) as Point;
    nodes.forEach((b, j) => {
      const pb = centres.get(b) as Point;
      if (j > i && Math.hypot(pa.x - pb.x, pa.z - pb.z) < JUNCTION_REACH) {
        parent[root(j)] = root(i);
      }
    });
  });
  const numbers = new Map<number, number>();
  const junctionOf = new Map<number, number>();
  nodes.forEach((id, i) => {
    const top = root(i);
    if (!numbers.has(top)) numbers.set(top, numbers.size);
    junctionOf.set(id, numbers.get(top) as number);
  });
  return junctionOf;
}

/**
 * Wraps the light lookup of the street life. `controlled` lists the nodes with lights and
 * `signals` the signal posts; darken(i) switches off the junction of signal i for traffic.
 */
export function createJunctionLights(
  graph: RoadGraph,
  controlled: readonly number[],
  signals: readonly Point[],
  base: TrafficLightState,
) {
  const centres = nodeCentres(graph);
  const junctionOf = groupNodes(centres, controlled);
  const junctionOfSignal = signals.map(({ x, z }) => {
    let best = -1;
    let distance = Infinity;
    for (const [id, junction] of junctionOf) {
      const centre = centres.get(id) as Point;
      const gap = Math.hypot(x - centre.x, z - centre.z);
      if (gap < distance) {
        distance = gap;
        best = junction;
      }
    }
    return best;
  });
  const dark = new Set<number>();
  return {
    junctionOfSignal,
    lights: ((node, heading) =>
      dark.has(junctionOf.get(node) ?? -1) ? "off" : base(node, heading)) as TrafficLightState,
    darken(signal: number) {
      const junction = junctionOfSignal[signal] ?? -1;
      if (junction >= 0) dark.add(junction);
    },
  };
}
