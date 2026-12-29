// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-041: a bent or broken traffic light goes dark, and traffic treats its junction as one
 * without lights (the give-way rules of REQ-026 then apply). A junction is a group of nodes
 * with lights whose centres lie within JUNCTION_REACH of each other (docs/tech.md, B9). On the shipped
 * map this gives 29 junctions.
 *
 * REQ-021: planSignals gives each junction one main road and a place of its own in the cycle.
 */
import type { SignalRecord, StreetLifeData } from "../street/furniture";
import { CYCLE_SECONDS, type PedAspect } from "../street/signals";
import type { RoadGraph } from "./graph";
import type { WalkLight } from "./pedestrians";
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

/** Junction index per node with lights; nodes within `reach` of each other share one. */
function groupNodes(
  centres: Map<number, Point>,
  controlled: readonly number[],
  reach = JUNCTION_REACH,
) {
  const nodes = [...new Set(controlled)].filter((id) => centres.has(id));
  const parent = nodes.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : root(parent[i] as number));
  nodes.forEach((a, i) => {
    const pa = centres.get(a) as Point;
    nodes.forEach((b, j) => {
      const pb = centres.get(b) as Point;
      if (j > i && Math.hypot(pa.x - pb.x, pa.z - pb.z) < reach) {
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

/** The junction of the node with lights that is nearest to each signal; -1 without one. */
function nearestJunctions(
  centres: Map<number, Point>,
  junctionOf: ReadonlyMap<number, number>,
  signals: readonly Point[],
) {
  return signals.map(({ x, z }) => {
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
}

/**
 * Junctions with nodes this close (m) change together: the two carriageways of one street. On the
 * shipped map such pairs are 35 m apart or less, and the next ones 60 m.
 */
const TOGETHER = 50;
/** The green wave runs with this speed (m/s), 50 km/h, ... */
const WAVE_SPEED = 50 / 3.6;
/** ... along Wasserburger Landstraße out of the city: the heading from +x toward +z. */
const WAVE_HEADING = Math.PI / 6;
/** A crossing belongs to a light for people this near (m) that looks along it ... */
const CROSSING_REACH = 4;
/** ... within 35 degrees. */
const ALONG_CROSSING = Math.cos((35 * Math.PI) / 180);

/** Which group and which place in the cycle a light has (s behind the clock). */
export interface SignalPhase {
  readonly group: number;
  readonly offset: number;
}

export interface SignalPlan {
  /** The approaches as in streetlife.json, each with its right group. */
  readonly approaches: StreetLifeData["signalApproaches"];
  /** Seconds that the lights at a node (OSM node ID) are behind the clock. */
  readonly offsets: ReadonlyMap<number, number>;
  /** One for each signal of streetlife.json, in the same order. */
  readonly signals: readonly SignalPhase[];
  /** The signal for people at each walking path that is a crossing with lights. */
  readonly crossings: ReadonlyMap<number, number>;
}

/** The direction of the road that the signal belongs to: people look across it. */
const roadOf = ({ kind, heading }: SignalRecord) => heading + (kind === "ped" ? Math.PI / 2 : 0);

/**
 * The group of a road by its direction, for each junction. The main road runs as most lights of
 * group 0 look; every light on it has group 0 and every other one group 1. The world data has three
 * junctions with a part of the crossing road in group 0, so that both sides drove at once there.
 */
function roadGroups(signals: readonly SignalRecord[], junctions: readonly number[]) {
  const sums = new Map<number, { x: number; z: number }>();
  signals.forEach((signal, i) => {
    if (signal.kind !== "car" || signal.group !== 0) return;
    const sum = sums.get(junctions[i] as number) ?? { x: 0, z: 0 };
    // A road has no sense of direction: twice the angle is the same for both ways.
    sum.x += Math.cos(2 * signal.heading);
    sum.z += Math.sin(2 * signal.heading);
    sums.set(junctions[i] as number, sum);
  });
  return (junction: number, heading: number, group: number) => {
    const sum = sums.get(junction);
    if (!sum) return group;
    return sum.x * Math.cos(2 * heading) + sum.z * Math.sin(2 * heading) > 0 ? 0 : 1;
  };
}

/** The place in the cycle of each junction: a green wave, and 0 for the one next to the start. */
function waveOffsets(centres: ReadonlyMap<number, Point>, junctionOf: ReadonlyMap<number, number>) {
  const places = new Map<number, Point[]>();
  for (const [id, junction] of junctionOf)
    places.set(junction, [...(places.get(junction) ?? []), centres.get(id) as Point]);
  const middles = [...places].map(([junction, points]) => ({
    junction,
    x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
    z: points.reduce((sum, { z }) => sum + z, 0) / points.length,
  }));
  const along = ({ x, z }: Point) => x * Math.cos(WAVE_HEADING) + z * Math.sin(WAVE_HEADING);
  const [first] = [...middles].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  return new Map(
    middles.map((middle) => {
      const late = Math.round((along(middle) - along(first as Point)) / WAVE_SPEED);
      return [middle.junction, ((late % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS];
    }),
  );
}

/** The light for people (its place in `signals`) at each crossing that has one. */
function signalCrossings({ walk }: RoadGraph, signals: readonly SignalRecord[]) {
  const crossings = new Map<number, number>();
  const people = signals.flatMap(({ x, z, kind, heading }, i) =>
    kind === "ped" ? [{ x, z, i, cos: Math.cos(heading), sin: Math.sin(heading) }] : [],
  );
  walk.edges.forEach(({ a, b, crossing, length }, edge) => {
    if (!crossing || length === 0) return;
    const [ax, az] = [walk.xs[a] as number, walk.zs[a] as number];
    const ux = ((walk.xs[b] as number) - ax) / length;
    const uz = ((walk.zs[b] as number) - az) / length;
    let nearest = CROSSING_REACH;
    for (const { x, z, i, cos, sin } of people) {
      if (Math.abs(ux * cos + uz * sin) < ALONG_CROSSING) continue;
      const t = Math.min(length, Math.max(0, (x - ax) * ux + (z - az) * uz));
      const gap = Math.hypot(x - ax - ux * t, z - az - uz * t);
      if (gap >= nearest) continue;
      nearest = gap;
      crossings.set(edge, i);
    }
  });
  return crossings;
}

/** REQ-021: what each light of the world shows, and when (A-360, A-361). */
export function planSignals(
  graph: RoadGraph,
  { signals, signalApproaches }: Pick<StreetLifeData, "signals" | "signalApproaches">,
): SignalPlan {
  const centres = nodeCentres(graph);
  const nodes = signalApproaches.map(([node]) => node);
  const junctionOf = groupNodes(centres, nodes);
  const junctions = nearestJunctions(centres, junctionOf, signals);
  const groupOf = roadGroups(signals, junctions);
  const pairOf = groupNodes(centres, nodes, TOGETHER);
  const late = waveOffsets(centres, pairOf);
  const offsets = new Map([...pairOf].map(([node, pair]) => [node, late.get(pair) as number]));
  const pairs = nearestJunctions(centres, pairOf, signals);
  return {
    approaches: signalApproaches.map(([node, heading, group]) => [
      node,
      heading,
      groupOf(junctionOf.get(node) ?? -1, heading, group),
    ]),
    offsets,
    signals: signals.map((signal, i) => ({
      group: groupOf(junctions[i] as number, roadOf(signal), signal.group),
      offset: late.get(pairs[i] as number) ?? 0,
    })),
    crossings: signalCrossings(graph, signals),
  };
}

interface PeopleLights {
  readonly crossings: SignalPlan["crossings"];
  readonly phases: SignalPlan["signals"];
  /** What the signal with this place in the list shows people now. */
  readonly light: (signal: number) => PedAspect;
}

/**
 * Wraps the light lookup of the street life. `controlled` lists the nodes with lights and
 * `signals` the signal posts; darken(i) switches off the junction of signal i for traffic
 * and people.
 */
export function createJunctionLights(
  graph: RoadGraph,
  controlled: readonly number[],
  signals: readonly Point[],
  base: TrafficLightState,
  people?: PeopleLights,
) {
  const centres = nodeCentres(graph);
  const junctionOf = groupNodes(centres, controlled);
  const junctionOfSignal = nearestJunctions(centres, junctionOf, signals);
  const dark = new Set<number>();
  const groupAt = (edge: number) => people?.phases[people.crossings.get(edge) ?? -1]?.group;
  const walkLight: WalkLight = (edge) => {
    const signal = people?.crossings.get(edge);
    if (people === undefined || signal === undefined) return "off";
    return dark.has(junctionOfSignal[signal] as number) ? "off" : people.light(signal);
  };
  return {
    junctionOfSignal,
    lights: ((node, heading) =>
      dark.has(junctionOf.get(node) ?? -1) ? "off" : base(node, heading)) as TrafficLightState,
    /** The light for people on the walking path `edge`; both halves of a crossing are in one group. */
    walkLight: Object.assign(walkLight, {
      goesOn: (from: number, to: number) => groupAt(from) === groupAt(to),
    }) as WalkLight,
    darken(signal: number) {
      const junction = junctionOfSignal[signal] ?? -1;
      if (junction >= 0) dark.add(junction);
    },
  };
}
