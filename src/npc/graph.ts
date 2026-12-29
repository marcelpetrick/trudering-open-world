// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The lane graph and walking paths of roadgraph.json (pipeline/roadgraph.py), in the local
 * frame: x east, z south, metres.
 */
export interface LaneRecord {
  /** Points as x, z pairs in units of `unit` metres. */
  p: number[];
  /** Speed limit in km/h. */
  v: number;
  /** Lanes that can follow this one. */
  next: number[];
  /** Node at the end of an approach lane. */
  to?: number;
  /** Junction node of a turn link. */
  j?: number;
  /** Approach lanes this one gives way to at its end. */
  y?: number[];
}

export interface RoadGraphData {
  format: number;
  unit: number;
  nodes: { id: number[]; xz: number[] };
  lanes: LaneRecord[];
  walk: { xz: number[]; e: number[] };
}

export interface Lane {
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  /** Distance along the lane at each point. */
  readonly along: Float64Array;
  readonly length: number;
  /** Speed limit in m/s. */
  readonly speed: number;
  readonly next: readonly number[];
  /** The node at the end of an approach lane, or the junction node of a turn link. */
  readonly node: number;
  /** True for a turn link inside a junction. */
  readonly junction: boolean;
  readonly yieldTo: readonly number[];
  /** For a turn link: the approach lane before it; otherwise -1. */
  readonly from: number;
}

export interface WalkEdge {
  readonly a: number;
  readonly b: number;
  readonly crossing: boolean;
  readonly length: number;
}

export interface WalkGraph {
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  readonly edges: readonly WalkEdge[];
  /** The edges at each vertex. */
  readonly links: readonly (readonly number[])[];
}

export interface RoadGraph {
  readonly lanes: readonly Lane[];
  /** OSM node ID of each node, for the traffic light lookup. */
  readonly nodeIds: readonly number[];
  readonly walk: WalkGraph;
}

/** A position with a heading: 0 faces +z, positive angles turn towards +x (as the car). */
export interface Pose {
  x: number;
  z: number;
  heading: number;
}

const KMH = 1 / 3.6;

/** Streets with this limit (m/s) or more are main streets: 50 km/h, less rounding. */
export const MAIN_SPEED = 50 * KMH - 1e-9;
/** A slower street than this (m/s), 30 km/h, is a yard or a play street. */
const STREET_SPEED = 30 * KMH - 1e-9;
/** REQ-026, A-340: how much traffic each kind of street draws, in whole numbers. */
export const TRAFFIC_SHARE = { main: 24, street: 2, yard: 1 } as const;

const laneShares = new WeakMap<RoadGraph, Uint8Array>();

/** A link that turns more than 45 degrees leaves the street. */
const TURNS_OFF = Math.cos(Math.PI / 4);

/** The cosine of the turn from the start of a lane to its end; NaN, so no turn, without a length. */
function straightness({ xs, zs }: Lane): number {
  const way = (from: number, to: number) =>
    [
      (xs.at(to) as number) - (xs.at(from) as number),
      (zs.at(to) as number) - (zs.at(from) as number),
    ] as const;
  const [[ax, az], [bx, bz]] = [way(0, 1), way(-2, -1)];
  return (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz));
}

/**
 * REQ-026: how much traffic each lane draws, by the class of its street. The map has no class, so the
 * speed limit stands for it. A turn link draws as much as the lane that it leads to: its own limit is
 * the speed of the turn. But whoever turns off a main street is one of a few, also where the way leads
 * to its other side: else half of the cars would turn round at each gap between the two sides.
 */
export function trafficShares(graph: RoadGraph): Uint8Array {
  let shares = laneShares.get(graph);
  if (!shares) {
    const { main, street, yard } = TRAFFIC_SHARE;
    shares = Uint8Array.from(graph.lanes, (lane) => {
      const { speed } = (lane.junction ? graph.lanes[lane.next[0] ?? -1] : undefined) ?? lane;
      const leaves =
        (graph.lanes[lane.from]?.speed ?? 0) >= MAIN_SPEED && straightness(lane) < TURNS_OFF;
      if (speed >= MAIN_SPEED && !leaves) return main;
      return speed >= STREET_SPEED ? street : yard;
    });
    laneShares.set(graph, shares);
  }
  return shares;
}

function fail(part: string): never {
  throw new Error(`Road graph: bad ${part}`);
}

function integers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => Number.isInteger(item));
}

function indices(value: unknown, count: number): value is number[] {
  return integers(value) && value.every((item) => item >= 0 && item < count);
}

/** A line through these points, with the distance along it at each of them. */
export function lineOf(xs: readonly number[], zs: readonly number[]) {
  const along = new Float64Array(xs.length);
  let length = 0;
  for (let k = 1; k < xs.length; k++) {
    length += Math.hypot(
      (xs[k] as number) - (xs[k - 1] as number),
      (zs[k] as number) - (zs[k - 1] as number),
    );
    along[k] = length;
  }
  return { xs: Float64Array.from(xs), zs: Float64Array.from(zs), along, length };
}

function parseLane(
  record: unknown,
  index: number,
  laneCount: number,
  nodeCount: number,
  unit: number,
) {
  const lane = record as Partial<LaneRecord> | null;
  const part = `lane ${index}`;
  if (typeof lane !== "object" || lane === null) fail(part);
  const { p, v, next, to, j, y } = lane;
  if (!integers(p) || p.length < 4 || p.length % 2 !== 0) fail(part);
  if (typeof v !== "number" || !(v > 0)) fail(part);
  if (!indices(next, laneCount) || !indices(y ?? [], laneCount)) fail(part);
  const ends = [to, j].filter((value) => value !== undefined);
  if (ends.length !== 1 || !indices(ends, nodeCount)) fail(part);
  const xs: number[] = [];
  const zs: number[] = [];
  for (let k = 0; k < p.length; k += 2) {
    const x = (p[k] ?? 0) * unit;
    const z = (p[k + 1] ?? 0) * unit;
    if (xs.length > 0 && xs.at(-1) === x && zs.at(-1) === z) continue;
    xs.push(x);
    zs.push(z);
  }
  if (xs.length === 1) {
    xs.push(...xs);
    zs.push(...zs);
  }
  return {
    ...lineOf(xs, zs),
    speed: v * KMH,
    next,
    node: ends[0] as number,
    junction: j !== undefined,
    yieldTo: y ?? [],
    from: -1,
  };
}

/**
 * REQ-080: nothing gets ahead on a circle of lanes without length, so a car would look for its next
 * lane for ever.
 */
function checkCircles(lanes: readonly Pick<Lane, "length" | "next">[]) {
  const dots = new Set(lanes.flatMap(({ length }, index) => (length === 0 ? [index] : [])));
  let left: number;
  do {
    left = dots.size;
    // Whoever leads to no other lane without length is in no such circle.
    for (const dot of dots)
      if (!(lanes[dot] as Lane).next.some((on) => dots.has(on))) dots.delete(dot);
  } while (dots.size < left);
  for (const dot of dots) fail(`lane ${dot}`);
}

function parseWalk(walk: unknown, unit: number): WalkGraph {
  const data = walk as Partial<RoadGraphData["walk"]> | null;
  if (typeof data !== "object" || data === null) fail("walk");
  const { xz, e } = data;
  if (!integers(xz) || xz.length % 2 !== 0 || !integers(e) || e.length % 3 !== 0) fail("walk");
  const count = xz.length / 2;
  const xs = Float64Array.from({ length: count }, (_, i) => (xz[2 * i] ?? 0) * unit);
  const zs = Float64Array.from({ length: count }, (_, i) => (xz[2 * i + 1] ?? 0) * unit);
  const edges: WalkEdge[] = [];
  const links: number[][] = Array.from({ length: count }, () => []);
  for (let k = 0; k < e.length; k += 3) {
    const a = e[k] ?? -1;
    const b = e[k + 1] ?? -1;
    const kind = e[k + 2];
    if (!indices([a, b], count) || (kind !== 0 && kind !== 1)) fail("walk");
    const [ax, az, bx, bz] = [xs[a], zs[a], xs[b], zs[b]] as [number, number, number, number];
    const length = Math.hypot(bx - ax, bz - az);
    links[a]?.push(edges.length);
    links[b]?.push(edges.length);
    edges.push({ a, b, crossing: kind === 1, length });
  }
  return { xs, zs, edges, links };
}

/** Checks and converts roadgraph.json. Throws "Road graph: bad <part>" on bad data. */
export function parseRoadGraph(data: unknown): RoadGraph {
  const document = (
    typeof data === "object" && data !== null ? data : {}
  ) as Partial<RoadGraphData>;
  if (document.format !== 1) fail("format");
  const { unit, nodes, lanes: records } = document;
  if (typeof unit !== "number" || !(unit > 0)) fail("unit");
  if (
    !nodes ||
    !integers(nodes.id) ||
    !integers(nodes.xz) ||
    nodes.xz.length !== 2 * nodes.id.length
  ) {
    fail("nodes");
  }
  if (!Array.isArray(records)) fail("lanes");
  const lanes = records.map((record, index) =>
    parseLane(record, index, records.length, nodes.id.length, unit),
  );
  checkCircles(lanes);
  lanes.forEach((lane, index) => {
    for (const next of lane.next) {
      const target = lanes[next];
      if (target?.junction) target.from = index;
    }
  });
  return { lanes, nodeIds: nodes.id, walk: parseWalk(document.walk, unit) };
}

/** The point at distance s along a lane (clamped to its ends) with the lane's heading there. */
export function lanePose(lane: Lane, s: number): Pose {
  const { xs, zs, along } = lane;
  let k = 0;
  while (k < xs.length - 2 && (along[k + 1] ?? 0) < s) k++;
  const ax = xs[k] ?? 0;
  const az = zs[k] ?? 0;
  const dx = (xs[k + 1] ?? 0) - ax;
  const dz = (zs[k + 1] ?? 0) - az;
  const span = (along[k + 1] ?? 0) - (along[k] ?? 0);
  const t = span > 0 ? Math.min(Math.max((s - (along[k] as number)) / span, 0), 1) : 0;
  return { x: ax + dx * t, z: az + dz * t, heading: Math.atan2(dx, dz) };
}

/** Room for rounding: a share of the squared distance, and square metres. */
const ROUNDING = 1 + 1e-9;
const ROUNDING_AREA = 1e-6;

/** The distance along a lane of the nearest lane point, and the side offset (+ is right). */
export function nearestOnLane(lane: Lane, x: number, z: number): { s: number; offset: number } {
  const { xs, zs, along } = lane;
  let s = 0;
  let offset = 0;
  let nearest = Infinity;
  /** A part whose squared distance is above this is not the nearest one. */
  let most = Infinity;
  for (let k = 0; k < xs.length - 1; k++) {
    const ax = xs[k] as number;
    const az = zs[k] ?? 0;
    const dx = (xs[k + 1] as number) - ax;
    const dz = (zs[k + 1] ?? 0) - az;
    if (dx === 0 && dz === 0) continue;
    const reach = (x - ax) * dx + (z - az) * dz;
    // A quick measure first: only a part that can be the nearest one needs the exact measure.
    const about = Math.min(Math.max(reach / (dx * dx + dz * dz), 0), 1);
    if ((x - ax - dx * about) ** 2 + (z - az - dz * about) ** 2 > most) continue;
    const span = Math.hypot(dx, dz);
    const t = Math.min(Math.max(reach / (span * span), 0), 1);
    const px = ax + dx * t;
    const pz = az + dz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance >= nearest) continue;
    nearest = distance;
    most = distance * distance * ROUNDING + ROUNDING_AREA;
    s = (along[k] ?? 0) + t * span;
    // The right-hand normal of (dx, dz) is (-dz, dx).
    offset = ((x - px) * -dz + (z - pz) * dx) / span;
  }
  return { s, offset };
}
