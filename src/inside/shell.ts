// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: walls, floors, ceilings, windows, doors and stairs. A wall is a face that only its room
 * sees, so a camera behind a wall looks through it. Walls are cut into small faces for the light.
 */
import type { Brush, Light, Stuff, Vec } from "./brush";
import type { Look } from "./catalogue";
import type { Side } from "./facts";
import { leafOf, meets, openingBox, type Placed } from "./furnish";
import { lampsOf } from "./light";
import {
  CEILING,
  DOOR,
  DOOR_HEIGHT,
  type Opening,
  OUTER,
  type Plan,
  type Rect,
  RISERS,
  type Room,
  type Stairs,
  STOREY,
  WALL,
} from "./plan";
import type { Style } from "./style";

const PAINT = 0xf6f4ee;
const STEEL = 0xb9bdc0;
const SIDES: readonly Side[] = ["front", "back", "low", "high"];
/** Walls, floors and ceilings reach this far (m) behind each other, so no light shines through. */
const SEAM = 0.012;
/** The longest edge of a face of a wall (m). */
const FACE = 0.6;

/** A wall seen from its room: u runs to the right of the viewer, n points into the room. */
interface Frame {
  readonly at: (u: number, y: number, deep?: number) => Vec;
  readonly from: number;
  readonly to: number;
  /** 1 when u grows with x or z, else -1. */
  readonly sign: 1 | -1;
}

function frameOf(room: Room, side: Side): Frame {
  const floor = room.level * STOREY;
  switch (side) {
    case "front":
      return {
        from: room.x0,
        to: room.x1,
        sign: 1,
        at: (u, y, deep = 0) => [u, floor + y, room.z0 - deep],
      };
    case "back":
      return {
        from: room.x0,
        to: room.x1,
        sign: -1,
        at: (u, y, deep = 0) => [u, floor + y, room.z1 + deep],
      };
    case "low":
      return {
        from: room.z0,
        to: room.z1,
        sign: -1,
        at: (u, y, deep = 0) => [room.x0 - deep, floor + y, u],
      };
    default:
      return {
        from: room.z0,
        to: room.z1,
        sign: 1,
        at: (u, y, deep = 0) => [room.x1 + deep, floor + y, u],
      };
  }
}

/** Cuts from a to b, at least 1.4 m apart, close together near the ends, where the shade is. */
function cuts(a: number, b: number): number[] {
  const inner = [0.12, 0.35].flatMap((d) => [a + d, b - d]);
  const points = [a, ...inner, b].sort((p, q) => p - q);
  return points.flatMap((point, i) => {
    const next = points[i + 1];
    if (next === undefined) return [point];
    const n = Math.ceil((next - point) / FACE - 1e-6);
    return Array.from({ length: n }, (_, k) => point + ((next - point) * k) / n);
  });
}

/** A face with u and y axes, cut into small ones, without the holes. */
function sheet(
  b: Brush,
  at: (u: number, v: number) => Vec,
  sign: number,
  us: readonly number[],
  vs: readonly number[],
  holes: readonly { u0: number; u1: number; v0: number; v1: number }[],
  colour: number,
  stuff: Stuff,
) {
  const sorted = (values: readonly number[]) => [...new Set(values)].sort((p, q) => p - q);
  const [first, last] = [us[0] as number, us.at(-1) as number];
  const [low, high] = [vs[0] as number, vs.at(-1) as number];
  const u = sorted([...us, ...holes.flatMap(({ u0, u1 }) => [u0, u1])]).filter(
    (x) => x >= first && x <= last,
  );
  const v = sorted([...vs, ...holes.flatMap(({ v0, v1 }) => [v0, v1])]).filter(
    (x) => x >= low && x <= high,
  );
  for (let i = 0; i + 1 < u.length; i++) {
    for (let j = 0; j + 1 < v.length; j++) {
      const [u0, u1, v0, v1] = [u[i], u[i + 1], v[j], v[j + 1]] as [number, number, number, number];
      const [mu, mv] = [(u0 + u1) / 2, (v0 + v1) / 2];
      if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4) continue;
      if (holes.some((hole) => mu > hole.u0 && mu < hole.u1 && mv > hole.v0 && mv < hole.v1))
        continue;
      const [a, c] = sign > 0 ? [u0, u1] : [u1, u0];
      b.face([at(a, v0), at(c, v0), at(c, v1), at(a, v1)], colour, {
        stuff,
        uv: [
          [a, v0],
          [c, v0],
          [c, v1],
          [a, v1],
        ],
      });
    }
  }
}

/** A frame of four bars, or of three without the lower one, around a hole; seen from the room. */
function casing(
  b: Brush,
  { at }: Frame,
  { at: mid, half, low, high }: Opening,
  size: number,
  colour: number,
) {
  const bar = (u0: number, u1: number, y0: number, y1: number) => {
    const [p, q] = [at(u0, y0, -0.018), at(u1, y1, 0)];
    b.box(
      (p[0] + q[0]) / 2,
      p[1],
      Math.min(p[2], q[2]),
      Math.abs(p[0] - q[0]),
      q[1] - p[1],
      Math.abs(p[2] - q[2]),
      colour,
    );
  };
  bar(mid - half - size, mid - half, low, high + size);
  bar(mid + half, mid + half + size, low, high + size);
  bar(mid - half, mid + half, high, high + size);
}

/** The inner faces of a hole in a wall. */
function reveal(
  b: Brush,
  { at, sign }: Frame,
  { at: mid, half, low, high }: Opening,
  deep: number,
  colour: number,
) {
  const [u0, u1] = sign > 0 ? [mid - half, mid + half] : [mid + half, mid - half];
  b.face([at(u0, low, 0), at(u0, low, deep), at(u0, high, deep), at(u0, high, 0)], colour);
  b.face([at(u1, high, 0), at(u1, high, deep), at(u1, low, deep), at(u1, low, 0)], colour);
  b.face(
    [
      at(u0, high, 0),
      at(u1, high, 0),
      at(u1, high, deep),
      at(u0, high, deep),
    ].toReversed() as unknown as [Vec, Vec, Vec, Vec],
    colour,
  );
  b.face([at(u0, low, 0), at(u1, low, 0), at(u1, low, deep), at(u0, low, deep)], colour);
}

/** Puts the brush at a hole: x to the left of a person in the room who looks at it, z into the room. */
function atWall(b: Brush, room: Room, side: Side, u: number, y: number, deep = 0) {
  const [x, py, z] = frameOf(room, side).at(u, y, deep);
  const heading = { front: 0, back: Math.PI, low: Math.PI / 2, high: -Math.PI / 2 }[side];
  return b.at(x, py, z, heading);
}

/** A closed or open leaf with its handle; x from 0 to w, z = 0 is its front. */
function leaf(
  b: Brush,
  w: number,
  h: number,
  colour: number,
  glass: boolean,
  stuff: Stuff = "plain",
) {
  b.box(w / 2, 0.01, -0.04, w, h, 0.04, colour, stuff);
  for (const z of [0, -0.052]) {
    for (const [y, high] of [
      [0.2, 0.62],
      [0.98, 0.9],
    ] as const)
      b.box(
        w / 2,
        y,
        z,
        w - 0.26,
        high,
        0.012,
        glass && y > 0.9 ? 0xd3e2e6 : colour,
        glass && y > 0.9 ? "plain" : stuff,
        0.006,
      );
    b.beam([w - 0.07, 1.02, z], [w - 0.07, 1.02, z + (z < 0 ? -0.04 : 0.06)], 0.012, STEEL);
    b.beam(
      [w - 0.07, 1.02, z + (z < 0 ? -0.04 : 0.06)],
      [w - 0.19, 1.02, z + (z < 0 ? -0.04 : 0.06)],
      0.011,
      STEEL,
    );
  }
}

const CURTAINS: readonly Room["kind"][] = ["living", "bedroom", "child", "study", "studio"];

function windowParts(
  b: Brush,
  room: Room,
  side: Side,
  one: Opening,
  look: Look,
  placed: readonly Placed[],
) {
  const { at, half, low, high } = one;
  const h = high - low;
  atWall(b, room, side, at, low, OUTER * 0.7);
  // Frame, middle bar and a cross bar in a tall window.
  for (const x of [-1, 1]) b.box(x * (half - 0.035), 0, 0, 0.07, h, 0.06, PAINT);
  for (const y of [0, h - 0.07]) b.box(0, y, 0, 2 * half - 0.14, 0.07, 0.06, PAINT);
  if (half > 0.42) b.box(0, 0.07, 0.005, 0.06, h - 0.14, 0.05, PAINT);
  if (h > 1.9) b.box(0, h * 0.62, 0.005, 2 * half - 0.14, 0.05, 0.05, PAINT);
  if (half > 0.42) b.box(0.05, h * 0.45, 0.06, 0.02, 0.12, 0.03, STEEL);
  if (low > 0.3) {
    atWall(b, room, side, at, low);
    b.box(
      0,
      -0.035,
      -OUTER * 0.7,
      2 * half + 0.1,
      0.035,
      OUTER * 0.7 + 0.08,
      PAINT,
      "plain",
      0.006,
    );
  }
  const blocked = (y0: number, y1: number, deep: number) => {
    const box = { ...openingBox(room, side, at, half, deep), y0, y1 };
    return placed.some((other) => other.room === room && meets(other.box, box));
  };
  if (low > 0.7 && low < 1.1 && !blocked(0.1, 0.7, 0.12)) {
    atWall(b, room, side, at, 0);
    const w = Math.min(1.6 * half, 1.4);
    b.box(0, 0.15, 0.03, w, 0.52, 0.06, PAINT, "plain", 0.012);
    for (let x = -w / 2 + 0.05; x < w / 2; x += 0.07)
      b.box(x, 0.18, 0.09, 0.035, 0.46, 0.012, PAINT);
    b.beam([w / 2, 0.62, 0.05], [w / 2 + 0.06, 0.62, 0.05], 0.025, STEEL);
  }
  if (!CURTAINS.includes(room.kind) || high > 2.5) return;
  atWall(b, room, side, at, 0);
  const reach = half + 0.1;
  b.beam(
    [-reach - 0.06, high + 0.09, 0.075],
    [reach + 0.06, high + 0.09, 0.075],
    0.012,
    look.dark,
    { sides: 6 },
  );
  // Long curtains, or short ones above a thing that stands there.
  const bottom = blocked(0.05, low - 0.1, 0.12) || low < 0.3 ? Math.max(low - 0.02, 0.05) : 0.08;
  for (const x of [-1, 1])
    for (let i = 0; i < 4; i++)
      b.box(
        x * (reach - 0.03 - i * 0.062),
        bottom,
        0.05 + 0.018 * (i % 2),
        0.066,
        high + 0.08 - bottom,
        0.035,
        look.accent,
        "cloth",
        0.016,
      );
}

function wall(b: Brush, room: Room, side: Side, style: Style, placed: readonly Placed[]) {
  const frame = frameOf(room, side);
  const { wall: colour, paper, band } = style.of(room);
  const openings = room.openings[side];
  const holes = openings.map(({ at, half, low, high }) => ({
    u0: at - half,
    u1: at + half,
    v0: low,
    v1: high,
  }));
  const us = cuts(frame.from - SEAM, frame.to + SEAM);
  const top = room.ceiling;
  b.at(0, 0, 0);
  const split = band?.high ?? 0;
  if (band) {
    sheet(
      b,
      frame.at,
      frame.sign,
      us,
      [...cuts(0, top).filter((v) => v < split - 0.05), split],
      holes,
      band.colour,
      band.stuff,
    );
  }
  const rest = cuts(0, top).filter((v) => v > split + 0.05);
  sheet(b, frame.at, frame.sign, us, [split, ...rest], holes, colour, paper);
  if (band?.stuff === "plain") {
    // A strip of wood where the two colours meet.
    let from = frame.from;
    const doors = holes
      .filter(({ v0, v1 }) => v0 < split && v1 > split)
      .sort((p, q) => p.u0 - q.u0);
    for (const { u0, u1 } of [...doors, { u0: frame.to, u1: frame.to }]) {
      if (u0 - from > 0.02)
        atWall(b, room, side, (from + u0) / 2, split).box(
          0,
          -0.02,
          0,
          u0 - from,
          0.04,
          0.012,
          style.look.wood,
        );
      from = u1;
    }
  }
  if (band?.stuff !== "tile") {
    let from = frame.from;
    const doors = holes.filter(({ v0 }) => v0 < 0.05).sort((p, q) => p.u0 - q.u0);
    for (const { u0, u1 } of [...doors, { u0: frame.to, u1: frame.to }]) {
      if (u0 - from > 0.02)
        atWall(b, room, side, (from + u0) / 2, 0).box(
          0,
          0,
          0,
          u0 - from,
          0.08,
          0.014,
          room.kind === "shed" ? 0x8f8d86 : PAINT,
        );
      from = u1;
    }
  }
  b.at(0, 0, 0);
  for (const one of openings) {
    b.at(0, 0, 0);
    if (one.kind === "window") {
      reveal(b, frame, one, OUTER, PAINT);
      windowParts(b, room, side, one, style.look, placed);
      continue;
    }
    casing(b, frame, one, 0.07, one.kind === "front" ? style.look.dark : PAINT);
    if (one.kind === "door") {
      reveal(b, frame, one, WALL / 2, PAINT);
      continue;
    }
    reveal(b, frame, one, 0.12, PAINT);
    atWall(b, room, side, one.at, 0, 0.06);
    const w = 2 * one.half;
    if (w > 1.9) {
      // The gate of a garage: broad boards.
      const n = 5;
      b.box(0, 0, -0.03, w, one.high, 0.03, 0x9b9d9a);
      for (let i = 0; i < n; i++)
        b.box(0, (i * one.high) / n, 0, w, one.high / n - 0.012, 0.04, 0xd8d9d6, "plain", 0.008);
      b.box(0, 1.02, 0.04, 0.16, 0.03, 0.03, STEEL);
      continue;
    }
    b.box(0, 0, -0.045, w, one.high, 0.004, 0x3a322b);
    // The leaf begins on the side of its hinges.
    b.shift(-one.half, 0);
    leaf(
      b,
      w,
      one.high - 0.02,
      one.kind === "front" ? style.look.wood : 0xb48a5e,
      one.kind === "front",
      "wood",
    );
    b.shift(0, 0);
  }
}

function floors(b: Brush, room: Room, style: Style, stairs: Stairs | undefined) {
  const { floor, ceiling } = style.of(room);
  const base = room.level * STOREY;
  const hole =
    stairs && meets({ ...room, y0: 0, y1: 1 }, { ...stairs, y0: 0, y1: 1 })
      ? [{ u0: stairs.x0, u1: stairs.x1, v0: stairs.z0, v1: stairs.z1 }]
      : [];
  const [xs, zs] = [cuts(room.x0 - SEAM, room.x1 + SEAM), cuts(room.z0 - SEAM, room.z1 + SEAM)];
  sheet(
    b,
    (u, v) => [u, base, v],
    -1,
    xs,
    zs,
    room.level === 1 ? hole : [],
    floor.colour,
    floor.stuff,
  );
  sheet(
    b,
    (u, v) => [u, base + room.ceiling, v],
    1,
    xs,
    zs,
    room.level === 0 ? hole : [],
    ceiling,
    room.kind === "nave" ? "planks" : "plain",
  );
}

function lamps(b: Brush, room: Room, look: Look) {
  const work = ["classroom", "office", "shop", "corridor", "meeting", "shed"].includes(room.kind);
  for (const [x, y, z] of lampsOf(room)) {
    b.at(x, y, z);
    if (work) {
      b.box(0, -0.09, -0.6, 0.22, 0.09, 1.2, 0xe6e8e8);
      b.box(0, -0.1, -0.57, 0.17, 0.012, 1.14, 0xfffaf0, "glow");
    } else if (
      room.kind === "bath" ||
      room.kind === "hall" ||
      room.kind === "landing" ||
      room.kind === "stairwell"
    ) {
      b.tube(0, -0.1, 0, 0.13, 0.16, 0.1, 0xfff1d8, "glow");
    } else {
      const drop = room.kind === "nave" ? 2.2 : 0.55;
      b.tube(0, -0.03, 0, 0.05, 0.05, 0.03, PAINT);
      b.tube(0, -drop, 0, 0.006, 0.006, drop, 0x3a3a3a, "plain", 5);
      b.tube(
        0,
        -drop - 0.2,
        0,
        0.2,
        0.09,
        0.22,
        room.kind === "nave" ? 0xc9a24a : look.accent,
        "plain",
        18,
      );
      b.tube(0, -drop - 0.21, 0, 0.17, 0.17, 0.03, 0xfff1d8, "glow", 18);
    }
  }
  if (room.kind !== "nave") return;
  b.at(0, 0, 0);
  for (let z = room.z0 + 1.6; z < room.z1; z += 2.4)
    b.box(
      (room.x0 + room.x1) / 2,
      room.ceiling - 0.28,
      z,
      room.x1 - room.x0,
      0.28,
      0.22,
      look.dark,
      "wood",
    );
}

function steps(b: Brush, { x0, x1, z0, z1, open }: Stairs, look: Look) {
  const [rise, tread, w, x] = [STOREY / RISERS, (z1 - z0) / (RISERS - 1), x1 - x0, (x0 + x1) / 2];
  b.at(0, 0, 0);
  for (let i = 0; i < RISERS - 1; i++) {
    const z = z0 + i * tread;
    b.box(x, 0, z, w, (i + 1) * rise - 0.035, tread, PAINT);
    b.box(x, (i + 1) * rise - 0.035, z - 0.025, w, 0.035, tread + 0.025, look.wood, "wood", 0.006);
  }
  // The faces of the hole between the two storeys.
  const [low, high] = [CEILING, STOREY];
  b.face(
    [
      [x0, low, z1],
      [x1, low, z1],
      [x1, high, z1],
      [x0, high, z1],
    ].toReversed() as unknown as [Vec, Vec, Vec, Vec],
    PAINT,
  );
  b.face(
    [
      [x0, low, z0],
      [x1, low, z0],
      [x1, high, z0],
      [x0, high, z0],
    ],
    PAINT,
  );
  b.face(
    [
      [x0, low, z0],
      [x0, high, z0],
      [x0, high, z1],
      [x0, low, z1],
    ],
    PAINT,
  );
  b.face(
    [
      [x1, low, z0],
      [x1, high, z0],
      [x1, high, z1],
      [x1, low, z1],
    ].toReversed() as unknown as [Vec, Vec, Vec, Vec],
    PAINT,
  );
  // Banisters along the open side, and round the hole upstairs.
  const side = open === "high" ? x1 - 0.03 : x0 + 0.03;
  const rail = (a: Vec, c: Vec) => b.beam(a, c, 0.026, look.wood, { stuff: "wood" });
  const post = (px: number, y: number, pz: number, h = 0.9) =>
    b.box(px, y, pz - 0.0125, 0.025, h, 0.025, PAINT);
  for (let i = 0; i < RISERS - 1; i++)
    for (const k of [0.25, 0.75])
      post(side, (i + 1) * rise, z0 + (i + k) * tread, 0.88 + (k - 0.5) * rise);
  rail([side, rise + 0.8, z0], [side, STOREY + 0.8 + rise * 0.6, z1]);
  const outer = open === "high" ? x1 + 0.03 : x0 - 0.03;
  const end = z0 - 0.03;
  for (let z = z0; z <= z1; z += 0.125) post(outer, STOREY, z);
  for (let px = x0; px <= x1; px += 0.119) post(px, STOREY, end);
  rail([outer, STOREY + 0.92, end], [outer, STOREY + 0.92, z1]);
  rail([x0, STOREY + 0.92, end], [x1, STOREY + 0.92, end]);
  for (const [px, pz, y] of [
    [outer, z1, STOREY],
    [outer, end, STOREY],
    [side, z0 - 0.02, 0],
  ] as const)
    b.box(px, y, pz - 0.035, 0.07, 1.04, 0.07, look.wood, "wood", 0.01);
}

/** The open leaves of the doors of a room (furnish.ts says how they hang). */
function leaves(b: Brush, plan: Plan, room: Room, side: Side) {
  for (const one of room.openings[side]) {
    const hangs = leafOf(plan, room, side, one);
    if (!hangs) continue;
    const { end, flat } = hangs;
    const { at } = frameOf(room, side);
    // From the hinges the leaf runs along the wall or into the room.
    const [x, y, z] = at(one.at + end * (one.half + 0.05), 0, flat ? -0.09 : 0);
    const [ex, , ez] = flat
      ? at(one.at + end * (one.half + 1.05), 0, -0.09)
      : at(one.at + end * (one.half + 0.05), 0, -1);
    b.at(x, y, z, Math.atan2(z - ez, ex - x));
    leaf(
      b,
      DOOR - 0.02,
      DOOR_HEIGHT - 0.03,
      0xf0ede4,
      ["living", "kitchen", "classroom", "office"].includes(room.kind),
    );
  }
}

export function drawShell(
  b: Brush,
  plan: Plan,
  style: Style,
  lights: ReadonlyMap<Room, Light>,
  placed: readonly Placed[],
) {
  const { rooms, stairs, passages } = plan;
  for (const room of rooms) {
    b.lit(lights.get(room)).at(0, 0, 0);
    floors(b, room, style, stairs);
    for (const side of SIDES) {
      wall(b, room, side, style, placed);
      leaves(b, plan, room, side);
    }
    b.at(0, 0, 0);
    lamps(b, room, style.look);
  }
  for (const passage of passages) {
    b.lit(
      lights.get(
        // A door way joins two rooms, and only one of them can be the staircase.
        rooms.find((room) => room.level === passage.level && room.kind !== "stairwell") as Room,
      ),
    ).at(0, passage.level * STOREY, 0);
    const { x0, x1, z0, z1 }: Rect = passage;
    b.face(
      [
        [x0, 0.002, z0],
        [x0, 0.002, z1],
        [x1, 0.002, z1],
        [x1, 0.002, z0],
      ],
      style.look.dark,
      { stuff: "wood" },
    );
  }
  if (stairs) {
    b.lit(lights.get(rooms[0] as Room));
    steps(b, stairs, style.look);
  }
}
