// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-026: the ends of the streets for the traffic. The edge of the map cuts streets whose two directions
 * are two roads. One of them ends there and the other one begins, and no lane of roadgraph.json
 * joins them, so cars vanished in front of the player. Here each such end gets a turn to the other side.
 * Only the traffic drives on this graph. The others keep that of the file: most of these turns lie behind
 * the red line, and no route may lead the player there.
 */
import { lanePose, lineOf, type Lane, type Pose, type RoadGraph } from "./graph";

/** The other side starts at most this far (m) from the end. */
const GAP = 20;
/** The turn reaches out by this share of the gap ... */
const DEPTH = 0.375;
/** ... and has so many straight pieces. */
const STEPS = 12;
/** The most acceleration (m/s²) sideways in a turn, as in pipeline/roadgraph.py. */
const LATERAL = 2;
/** The direction of a street is that of its last or first metres, so many. */
const VIEW = 10;
/** The cosine of the angle between two streets from which on one leads back: 155 degrees. */
const LEADS_BACK = Math.cos((155 * Math.PI) / 180);
/** At least so much (m) is left of a lane. */
const LEAST_LANE = 1;
/** Where the cars turn right before a stop line, it lies so much (m) farther back: the length of a car. */
const HOLD_BACK = 5;
/**
 * A lane behind a turn gets metres of the turn up to this length (m): room for two of the longest cars with 2 m behind
 * each. With room for one the queue before the turn grows. With none a car ignores the light at the end,
 * as it would still stand in the junction before it (standLength in traffic.ts). From 15 m on, new cars
 * would appear on the turn.
 */
const WAIT_ROOM = 14;

/** So much (m) of a piece can a lane give up. */
const spare = ({ length }: Lane, piece: number) =>
  Math.max(0, Math.min(piece, length - LEAST_LANE));

/** The stretch of a lane from `from` to `to` m. */
function stretchOf(lane: Lane, from: number, to: number): Lane {
  const [a, b] = [lanePose(lane, from), lanePose(lane, to)];
  const inside = (_: number, k: number) => {
    const at = lane.along[k] as number;
    return at > from && at < to;
  };
  const [xs, zs] = [lane.xs.filter(inside), lane.zs.filter(inside)];
  return { ...lane, ...lineOf([a.x, ...xs, b.x], [a.z, ...zs, b.z]) };
}

/** The nearest lane that starts beside the end of this one and leads back. */
function wayBack(lanes: readonly Lane[], lane: Lane) {
  const end = lanePose(lane, lane.length);
  // The last metres can bend towards the edge, so the direction is that of a longer piece.
  const before = lanePose(lane, lane.length - VIEW);
  const [ax, az] = [end.x - before.x, end.z - before.z];
  let best: { readonly index: number; readonly gap: number } | undefined;
  for (const [index, other] of lanes.entries()) {
    if (other.junction) continue;
    const start = lanePose(other, 0);
    const gap = Math.hypot(start.x - end.x, start.z - end.z);
    if (gap > (best?.gap ?? GAP)) continue;
    const after = lanePose(other, VIEW);
    const [bx, bz] = [after.x - start.x, after.z - start.z];
    const cosine = (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz));
    if (cosine < LEADS_BACK) best = { index, gap };
  }
  return best;
}

/** A curve from the end of a lane to the start of another one `gap` m beside it. */
function curve(from: Pose, to: Pose, gap: number) {
  // The middle of the curve is 3/4 of this far out.
  const pull = (DEPTH * gap) / 0.75;
  const [ax, az] = [from.x + Math.sin(from.heading) * pull, from.z + Math.cos(from.heading) * pull];
  const [bx, bz] = [to.x - Math.sin(to.heading) * pull, to.z - Math.cos(to.heading) * pull];
  const bend = (p: number, q: number, r: number, s: number) =>
    Array.from({ length: STEPS + 1 }, (_, k) => {
      const [t, u] = [k / STEPS, 1 - k / STEPS];
      return u ** 3 * p + 3 * u * u * t * q + 3 * u * t * t * r + t ** 3 * s;
    });
  return lineOf(bend(from.x, ax, bx, to.x), bend(from.z, az, bz, to.z));
}

/** The lane with this piece before its start, where the piece ends. */
const startWith = (piece: Pick<Lane, "xs" | "zs">, lane: Lane): Lane => ({
  ...lane,
  ...lineOf([...piece.xs.slice(0, -1), ...lane.xs], [...piece.zs.slice(0, -1), ...lane.zs]),
});

/**
 * Moves the end of a lane back: the last piece goes to its links. Else a car that waits there stands in
 * the way of those who turn.
 */
function holdBack(lanes: Lane[], index: number) {
  const lane = lanes[index] as Lane;
  const end = lane.length - spare(lane, HOLD_BACK);
  const piece = stretchOf(lane, end, lane.length);
  lanes[index] = stretchOf(lane, 0, end);
  for (const turn of lane.next) lanes[turn] = startWith(piece, lanes[turn] as Lane);
}

/**
 * The graph for the traffic. The lanes keep their numbers, and the turns come after them. Both sides
 * of a street give up a piece for the turn, as the edge of the map is right behind them. A start to which
 * other lanes lead stays where it is, and those lanes end a little earlier. Any other lane that is too
 * short to wait on starts on the turn. No way leads into a street that ends for good, unless there is no
 * other one.
 */
export function joinCutEnds(graph: RoadGraph): RoadGraph {
  const lanes = [...graph.lanes];
  const fed = new Set(lanes.flatMap(({ next }) => next));
  const blind = new Set<number>();
  graph.lanes.forEach(({ junction, next: ways, node, speed }, index) => {
    if (junction || ways.length > 0) return;
    const lane = lanes[index] as Lane;
    const back = wayBack(lanes, lane);
    if (!back) {
      blind.add(index);
      return;
    }
    const leadsThere = ({ junction, next }: Lane) =>
      !junction && next.some((turn) => (lanes[turn] as Lane).next.includes(back.index));
    for (const [at, other] of [...lanes.entries()]) if (leadsThere(other)) holdBack(lanes, at);
    const piece = DEPTH * back.gap;
    const out = stretchOf(lane, 0, lane.length - spare(lane, piece));
    lanes[index] = { ...out, next: [lanes.length] };
    // A loop leads back to its own start, so this is the lane without its last piece.
    const start = lanes[back.index] as Lane;
    const isFed = fed.has(back.index);
    fed.add(back.index);
    const on = isFed ? start : stretchOf(start, spare(start, piece), start.length);
    const turn: Lane = {
      ...curve(lanePose(out, out.length), lanePose(on, 0), back.gap),
      speed: Math.min(speed, Math.sqrt((LATERAL * back.gap) / 2)),
      ...{ next: [back.index], node, junction: true, yieldTo: [], from: index },
    };
    if (isFed || on.length >= WAIT_ROOM) {
      lanes[back.index] = on;
      lanes.push(turn);
      return;
    }
    const joint = turn.length - spare(turn, WAIT_ROOM - on.length);
    const longer = startWith(stretchOf(turn, joint, turn.length), on);
    lanes[back.index] = { ...longer, speed: Math.min(on.speed, turn.speed) };
    lanes.push(stretchOf(turn, 0, joint));
  });
  const isOpen = (turn: number) => !(lanes[turn] as Lane).next.every((on) => blind.has(on));
  return {
    ...graph,
    lanes: lanes.map((lane) => {
      const open = lane.junction ? [] : lane.next.filter(isOpen);
      return open.length > 0 ? { ...lane, next: open } : lane;
    }),
  };
}
