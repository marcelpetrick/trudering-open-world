// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: makes a form of few triangles out of one with many, as the menu's vehicles need it to drive
 * in the traffic. Edges are drawn together, the one first that changes the surface least (the measure
 * of Garland and Heckbert: the squared distance to the planes of the old triangles). A point only
 * moves onto a neighbour, so every point of the result is one of the form before.
 */
import type { Steps } from "../guard/steps";

/** Points with a look each (a number for its colour and its part), and three of them per triangle. */
export interface Form {
  readonly points: readonly number[];
  readonly looks: readonly number[];
  readonly triangles: readonly number[];
}

/** Points closer together than this (m) are one. */
const JOINED = 1e-4;
/** An open edge counts as a wall across the triangle, this much stronger than the triangle. */
const RIM = 10;
/** A triangle may turn at most so far when a point moves (cosine). */
const TURNS = 0.2;
/** Steps of the generator have so many edges each: a millisecond or two. */
const EDGES = 400;
const CORNERS = 3000;
/** Numbers of a quadric: the upper half of a symmetric matrix of 4 by 4. */
const SIZE = 10;

type Point = readonly [number, number, number];

/** Triangles from a list of loose corners: corners at one place with one look are one point. */
export function* joined(points: ArrayLike<number>, looks: ArrayLike<number>): Steps<Form> {
  const known = new Map<string, number>();
  const form = { points: [] as number[], looks: [] as number[], triangles: [] as number[] };
  for (let i = 0; i < looks.length; i++) {
    const at = [0, 1, 2].map((axis) => points[3 * i + axis] as number);
    const look = looks[i] as number;
    const key = `${look},${at.map((value) => Math.round(value / JOINED)).join()}`;
    let point = known.get(key);
    if (point === undefined) {
      point = form.looks.push(look) - 1;
      form.points.push(...at);
      known.set(key, point);
    }
    form.triangles.push(point);
    if (i % CORNERS === 0) yield;
  }
  return { ...form, triangles: withoutLines(form.triangles) };
}

/** Leaves out the triangles that are only a line. */
function withoutLines(triangles: readonly number[]): number[] {
  const left: number[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3) as unknown as Point;
    if (a !== b && b !== c && c !== a) left.push(a, b, c);
  }
  return left;
}

/** The normal of a triangle, as long as twice its area. */
function crossOf([ax, ay, az]: Point, [bx, by, bz]: Point, [cx, cy, cz]: Point): Point {
  const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

interface Edge {
  readonly cost: number;
  /** `from` moves onto `to`. */
  readonly from: number;
  readonly to: number;
  /** How often both had changed when this was worked out. */
  readonly stamp: number;
}

/** The cheapest edge first. */
function createHeap() {
  const items: Edge[] = [];
  const cost = (i: number) => (items[i] as Edge).cost;
  function swap(i: number, j: number) {
    const item = items[i] as Edge;
    items[i] = items[j] as Edge;
    items[j] = item;
  }
  return {
    push(edge: Edge) {
      let at = items.push(edge) - 1;
      while (at > 0) {
        const up = (at - 1) >> 1;
        if (cost(up) <= cost(at)) break;
        swap(up, at);
        at = up;
      }
    },
    pop(): Edge | undefined {
      const first = items[0];
      const last = items.pop();
      if (!last || items.length === 0) return first;
      items[0] = last;
      for (let at = 0; ;) {
        let low = at;
        for (const child of [2 * at + 1, 2 * at + 2])
          if (child < items.length && cost(child) < cost(low)) low = child;
        if (low === at) return first;
        swap(low, at);
        at = low;
      }
    },
  };
}

/** `weightOf` makes the points of a look dearer, so that small things such as lamps stay. */
export function* reduce(
  form: Form,
  target: number,
  weightOf: (look: number) => number = () => 1,
): Steps<Form> {
  const { points, looks } = form;
  const triangles = [...form.triangles];
  const count = looks.length;
  const quadrics = new Float64Array(SIZE * count);
  const stamps = new Float64Array(count);
  /** The triangles at each point; those that are gone stay in the lists. */
  const around: number[][] = looks.map(() => []);
  const gone = new Uint8Array(triangles.length / 3);
  let left = gone.length;
  const heap = createHeap();
  const pointAt = (i: number) => points.slice(3 * i, 3 * i + 3) as unknown as Point;
  const cornersOf = (triangle: number) =>
    triangles.slice(3 * triangle, 3 * triangle + 3) as unknown as Point;
  const places = new Float64Array(points);
  const hasCorner = (triangle: number, point: number) =>
    triangles[3 * triangle] === point ||
    triangles[3 * triangle + 1] === point ||
    triangles[3 * triangle + 2] === point;
  const living = (i: number) => (around[i] as number[]).filter((triangle) => !gone[triangle]);

  /** Adds the plane through a point with this unit normal to a point of the form. */
  function addPlane(to: number, [a, b, c]: Point, [x, y, z]: Point, weight: number) {
    const d = -(a * x + b * y + c * z);
    const plane = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
    for (let i = 0; i < SIZE; i++)
      quadrics[SIZE * to + i] = (quadrics[SIZE * to + i] as number) + weight * (plane[i] as number);
  }
  // These run some 100,000 times, so they make no lists.
  /** The squared distances of a place (three numbers from `at` on) to the planes of two points. */
  function costAt(at: number, one: number, two: number) {
    const [x, y, z] = [places[at] as number, places[at + 1] as number, places[at + 2] as number];
    const sum = (i: number) => (quadrics[one + i] as number) + (quadrics[two + i] as number);
    const first = x * (sum(0) * x + 2 * (sum(1) * y + sum(2) * z + sum(3)));
    const second = y * (sum(4) * y + 2 * (sum(5) * z + sum(6)));
    return first + second + z * (sum(7) * z + 2 * sum(8)) + sum(9);
  }
  function offer(a: number, b: number) {
    const [one, two] = [SIZE * a, SIZE * b];
    const [toA, toB] = [costAt(3 * a, one, two), costAt(3 * b, one, two)];
    let length = 0;
    for (let axis = 0; axis < 3; axis++)
      length += Math.abs((places[3 * a + axis] as number) - (places[3 * b + axis] as number));
    const stamp = (stamps[a] as number) + (stamps[b] as number);
    // The length decides between those that change nothing: short ones first, for good triangles.
    const cost = Math.min(toA, toB) + 1e-7 * length;
    heap.push(toA < toB ? { cost, from: b, to: a, stamp } : { cost, from: a, to: b, stamp });
  }
  /** Writes the normal of a triangle with the corner `from` at `to` to `into`. */
  function crossInto(into: Float64Array, triangle: number, from: number, to: number) {
    const place = (corner: number) => {
      const point = triangles[3 * triangle + corner] as number;
      return 3 * (point === from ? to : point);
    };
    const [a, b, c] = [place(0), place(1), place(2)];
    const side = (end: number, axis: number) =>
      (places[end + axis] as number) - (places[a + axis] as number);
    into[0] = side(b, 1) * side(c, 2) - side(b, 2) * side(c, 1);
    into[1] = side(b, 2) * side(c, 0) - side(b, 0) * side(c, 2);
    into[2] = side(b, 0) * side(c, 1) - side(b, 1) * side(c, 0);
  }
  const [was, will] = [new Float64Array(3), new Float64Array(3)];
  const dot = (one: Float64Array, two: Float64Array) =>
    (one[0] as number) * (two[0] as number) +
    (one[1] as number) * (two[1] as number) +
    (one[2] as number) * (two[2] as number);
  /** True when a triangle would turn over, or nearly so, if `from` were at `to`. */
  function turnsOver(from: number, to: number) {
    return (around[from] as number[]).some((triangle) => {
      if (gone[triangle] || hasCorner(triangle, to)) return false;
      crossInto(was, triangle, from, from);
      crossInto(will, triangle, from, to);
      const same = dot(was, will);
      return same <= 0 || same * same <= TURNS * TURNS * dot(was, was) * dot(will, will);
    });
  }

  /** The third corner and the triangle of each edge. */
  const edges = new Map<string, { a: number; b: number; triangle: number; uses: number }>();
  for (let triangle = 0; triangle < gone.length; triangle++) {
    const corners = cornersOf(triangle);
    const cross = crossOf(...(corners.map(pointAt) as [Point, Point, Point]));
    const size = Math.hypot(...cross);
    const normal = cross.map((value) => value / (size || 1)) as unknown as Point;
    corners.forEach((corner, i) => {
      (around[corner] as number[]).push(triangle);
      addPlane(corner, normal, pointAt(corner), size * weightOf(looks[corner] as number));
      const next = corners[(i + 1) % 3] as number;
      const key = `${Math.min(corner, next)},${Math.max(corner, next)}`;
      const edge = edges.get(key) ?? { a: corner, b: next, triangle, uses: 0 };
      edge.uses += 1;
      edges.set(key, edge);
    });
    if (triangle % EDGES === 0) yield;
  }
  for (const { a, b, triangle, uses } of edges.values()) {
    if (uses > 1) continue;
    // A wall along the open edge, across its triangle, keeps the outline.
    const [one, two] = [pointAt(a), pointAt(b)];
    const normal = crossOf(...(cornersOf(triangle).map(pointAt) as [Point, Point, Point]));
    const along: Point = [two[0] - one[0], two[1] - one[1], two[2] - one[2]];
    const wall = crossOf([0, 0, 0], along, normal);
    const size = Math.hypot(...wall) || 1;
    const across = wall.map((value) => value / size) as unknown as Point;
    const weight = RIM * Math.hypot(...along) ** 2 * weightOf(looks[a] as number);
    for (const point of [a, b]) addPlane(point, across, one, weight);
  }
  yield;
  let done = 0;
  for (const { a, b } of edges.values()) {
    offer(a, b);
    if ((done += 1) % (4 * EDGES) === 0) yield;
  }
  for (done = 0; left > target;) {
    const edge = heap.pop();
    if (!edge) break;
    const { from, to, stamp } = edge;
    if (stamp !== (stamps[from] as number) + (stamps[to] as number) || turnsOver(from, to))
      continue;
    const moved = living(from);
    for (const triangle of moved) {
      const corners = cornersOf(triangle);
      if (corners.includes(to)) {
        gone[triangle] = 1;
        left -= 1;
      } else triangles[3 * triangle + corners.indexOf(from)] = to;
    }
    const here = [...living(to), ...moved.filter((triangle) => !gone[triangle])];
    around[to] = here;
    around[from] = [];
    // No edge of a point that is gone has this stamp again.
    stamps[from] = Infinity;
    for (let i = 0; i < SIZE; i++)
      quadrics[SIZE * to + i] =
        (quadrics[SIZE * to + i] as number) + (quadrics[SIZE * from + i] as number);
    stamps[to] = (stamps[to] as number) + 1;
    for (const next of new Set(here.flatMap((triangle) => cornersOf(triangle))))
      if (next !== to) offer(to, next);
    if ((done += 1) % EDGES === 0) yield;
  }
  return { points, looks, triangles: triangles.filter((_, i) => !gone[Math.floor(i / 3)]) };
}

/** Faces that meet flatter than this (rad) are one round surface. */
const CREASE = 0.6;

/** What a mesh needs: corners with a normal each, and the look of each. */
export interface Shaded {
  readonly positions: number[];
  readonly normals: number[];
  readonly looks: number[];
  readonly index: number[];
}

/** Gives a form its normals: round where its faces meet flat, and sharp at its creases. */
export function* shaded({ points, looks, triangles }: Form): Steps<Shaded> {
  const result: Shaded = { positions: [], normals: [], looks: [], index: [] };
  const pointAt = (i: number) => points.slice(3 * i, 3 * i + 3) as unknown as Point;
  const crosses: Point[] = [];
  const around: number[][] = looks.map(() => []);
  for (let i = 0; i < triangles.length; i += 3) {
    const corners = triangles.slice(i, i + 3);
    for (const corner of corners) (around[corner] as number[]).push(i / 3);
    crosses.push(crossOf(...(corners.map(pointAt) as [Point, Point, Point])));
    if (i % CORNERS === 0) yield;
  }
  const known = new Map<string, number>();
  const flat = Math.cos(CREASE);
  for (const [i, point] of triangles.entries()) {
    if (i % CORNERS === 0) yield;
    const own = crosses[Math.floor(i / 3)] as Point;
    const sum: [number, number, number] = [0, 0, 0];
    for (const triangle of around[point] as number[]) {
      const other = crosses[triangle] as Point;
      const same = own[0] * other[0] + own[1] * other[1] + own[2] * other[2];
      if (same < flat * Math.hypot(...own) * Math.hypot(...other)) continue;
      other.forEach((value, axis) => (sum[axis] = (sum[axis] as number) + value));
    }
    const size = Math.hypot(...sum) || 1;
    const normal = sum.map((value) => value / size);
    const key = `${point},${normal.map((value) => Math.round(value * 100)).join()}`;
    let at = known.get(key);
    if (at === undefined) {
      at = result.looks.push(looks[point] as number) - 1;
      result.positions.push(...pointAt(point));
      result.normals.push(...normal);
      known.set(key, at);
    }
    result.index.push(at);
  }
  return result;
}
