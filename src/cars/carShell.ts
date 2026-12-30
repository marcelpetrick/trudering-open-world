// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The body of a car as a mesh (REQ-077): flanks with wheel arches, nose, tail, bonnet and floor as one
 * closed shell, and the cabin with its windows on it. Left half only (x >= 0).
 */
import type { CarDesign } from "./carDesigns";
import { FINISH, PANE, PIECE, SMOOTH, type Finish, type Mold } from "./carMold";
import type { Skin, Vec3 } from "./carSkin";

/** How finely the shell is cut at one level of detail. */
export interface ShellDetail {
  /** Points of a corner of the car, of a wheel arch, and of the side between the corners in all. */
  readonly corner: number;
  readonly arch: number;
  readonly side: number;
  /** Heights of the rows of the flank (0 to 1); BUMPER_ROW is the upper edge of the bumpers. */
  readonly rows: readonly number[];
  /** Points across the car, from the middle (0) to the shoulder (1). */
  readonly across: readonly number[];
  /** Heights of the rows of the windows, across a windscreen, and one more line in each window. */
  readonly glass: readonly number[];
  readonly screen: readonly number[];
  readonly split: boolean;
  /** The housings of the wheels have a depth; else the dark floor rises to the arches. */
  readonly housings: boolean;
  /** The cabin is open to look into; else the bonnet goes on under the windows. */
  readonly open: boolean;
}

const { body: BODY, cabin: CABIN, housing: HOUSING } = SMOOTH;
/** The upper edge of the bumpers, as a row of the flank. */
export const BUMPER_ROW = 0.45;
/** Rows from this height on do not bend over the wheels. */
const ARCHED = 0.8;
/** How deep (m) the wheel housings reach into the car. */
const HOUSING_DEPTH = 0.25;
/** Height (m) of the cabin floor. */
const FLOOR = 0.4;
/** From here on across the car the shoulder is outside the windows. */
const LEDGE = 0.952;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The lower edge of the flank: the sill, or the arch over a wheel. */
export function lowerEdge(design: CarDesign, z: number): number {
  const { wheel, arch, sill, front, rear } = design;
  const over = Math.min(Math.abs(z - front), Math.abs(z - rear));
  return over >= arch ? sill : Math.max(sill, wheel + Math.sqrt(arch * arch - over * over));
}

/** The places of the columns along the straight side, from the front corner to the rear corner. */
function sideColumns(design: CarDesign, skin: Skin, detail: ShellDetail): number[] {
  const { front, rear, arch, wheel, sill, cowl, base } = design;
  const places = [skin.sideFrom, skin.sideTo];
  const reach = Math.sqrt(arch * arch - (wheel - sill) ** 2);
  const turn = Math.acos(reach / arch);
  for (const axle of [front, rear])
    for (let i = 0; i < detail.arch; i++) {
      const angle = mix(-turn, Math.PI + turn, i / (detail.arch - 1));
      const along = i === 0 ? reach : i === detail.arch - 1 ? -reach : arch * Math.cos(angle);
      places.push(axle + along);
    }
  if (detail.open) places.push(cowl, cowl - 0.02, cowl - 0.1, base, base + 0.02, base + 0.1);
  places.sort((a, b) => b - a);
  // Then always cut the longest piece, up to the number that every type has.
  while (places.length < detail.side) {
    const gap = (i: number) => (places[i] as number) - (places[i + 1] as number);
    let widest = 0;
    for (let i = 1; i + 1 < places.length; i++) if (gap(i) > gap(widest)) widest = i;
    places.splice(widest + 1, 0, (places[widest] as number) - gap(widest) / 2);
  }
  return places;
}

/** Dark near the road and in the housings, where little light comes. */
const daylight = ([, y]: Vec3) => 0.55 + 0.45 * clamp((y - 0.18) / 0.35);

export function addShell(mold: Mold, design: CarDesign, skin: Skin, detail: ShellDetail): void {
  const { sill, cowl, cowlBow, base, baseBow, crown } = design;
  const { across, rows } = detail;
  const corner = Array.from({ length: detail.corner - 1 }, (_, i) => (i + 1) / detail.corner);
  const sides = sideColumns(design, skin, detail);
  const columns = [
    ...across,
    ...corner.map((t) => 1 + t),
    ...sides.map((z) => skin.alongside(z)),
    ...corner.map((t) => 3 + t),
    ...[...across].reverse().map((s) => 5 - s),
  ];
  const [firstSide, lastSide] = [across.length + corner.length, columns.length - across.length];
  const bottom = columns.map((u) => lowerEdge(design, skin.outline(u)[1]));
  // The upper rows run straight along the car; only the lower ones make room for the arches.
  const straight = rows.find((t) => t >= ARCHED) as number;
  const ring = (t: number) =>
    columns.map((u, c) => {
      const top = skin.top(u);
      if (t >= straight) return skin.at(u, mix(sill, top, t));
      return skin.at(u, mix(bottom[c] as number, mix(sill, top, straight), t / straight));
    });

  // The bumpers are pieces of their own: they come off (REQ-068).
  const split = rows.indexOf(BUMPER_ROW);
  const flank = rows.map(ring);
  const part = (from: number, to: number, first: number, last: number, piece: number) => {
    const cut = flank.slice(from, to + 1).map((row) => row.slice(first, last + 1));
    // Only the upper edge bends into the bonnet; everywhere else the curve gives the normal.
    const normalAt = ([, y]: Vec3, r: number, c: number) =>
      from + r < rows.length - 1 ? skin.normal(columns[first + c] as number, y) : undefined;
    mold.grid(cut, { finish: FINISH.paint, piece, smooth: BODY, light: daylight, normalAt });
  };
  const end = columns.length - 1;
  part(0, split, 0, firstSide, PIECE.bumper);
  part(0, split, firstSide, lastSide - corner.length, PIECE.body);
  part(0, split, lastSide - corner.length, end, PIECE.bumper + 1);
  part(split, rows.length - 1, 0, end, PIECE.body);

  // The housings of the wheels, and the floor.
  const edge = flank[0] as Vec3[];
  const inner = edge.map(([x, y, z], c): Vec3 => {
    const [nx, nz] = skin.outward(columns[c] as number);
    return [Math.max(0, x - nx * HOUSING_DEPTH), y, z - nz * 0.08];
  });
  const under = (rows: readonly (readonly Vec3[])[], level: number) => {
    mold.grid(rows, { finish: FINISH.under, smooth: HOUSING, light: () => level });
  };
  const floor = (detail.housings ? inner : edge).map(([x, , z]): Vec3 => [x, sill, z]);
  const middle = floor.map(([, y, z]): Vec3 => [0, y, z]);
  if (detail.housings) {
    under([floor, inner, edge], 0.35);
    under([middle, floor], 0.3);
  } else under([middle, edge], 0.3);

  // Bonnet, shoulders and boot. Inside the windows it goes down to the floor of the cabin.
  const crest = flank.at(-1) as Vec3[];
  const lines = columns.slice(across.length - 1, lastSide + 1);
  const deck = lines.map((_, j) => crest[across.length - 1 + j] as Vec3);
  const [first, last] = [deck[0] as Vec3, deck.at(-1) as Vec3];
  const [noseBow, tailBow] = [(crest[0] as Vec3)[2] - first[2], (crest[end] as Vec3)[2] - last[2]];
  const bowAt = (z: number) => {
    if (z >= cowl) return mix(cowlBow, noseBow, clamp((z - cowl) / (first[2] - cowl)));
    if (z <= base) return mix(baseBow, tailBow, clamp((z - base) / (last[2] - base)));
    return mix(baseBow, cowlBow, (z - base) / (cowl - base));
  };
  const outer = [...across].reverse();
  const surface = outer.map((s) =>
    deck.map(([x, y, z], j): Vec3 => {
      if (j === 0) return crest[across.indexOf(s)] as Vec3;
      if (j === deck.length - 1) return crest[end - across.indexOf(s)] as Vec3;
      const bend = 1 - s ** 2.2;
      const inside = detail.open && s < LEDGE - 0.001 && z < cowl - 0.05 && z > base + 0.05;
      const height = y + crown * bend * (z > cowl ? 1 : 0.4);
      return [s * x, inside ? FLOOR : height, z + bowAt(z) * bend];
    }),
  );
  const cabin = (r: number, c: number): Finish => {
    const z = (deck[c] as Vec3)[2];
    const inside = (outer[r] as number) < LEDGE && z < cowl - 0.01 && z > base + 0.01;
    return detail.open && inside ? FINISH.cabin : FINISH.paint;
  };
  mold.grid(surface, { finish: FINISH.paint, smooth: BODY, finishAt: cabin });
}

/** A place on the top of the body under the edge of the cabin, s across the car. */
function footing(design: CarDesign, skin: Skin) {
  const { cowl, base, cowlBow, baseBow, crown } = design;
  return (z: number, s: number): Vec3 => {
    const u = skin.alongside(z);
    const [x, y] = skin.at(u, skin.top(u));
    const [bend, bow] = [1 - s ** 2.2, z > (cowl + base) / 2 ? cowlBow : baseBow];
    const over = Math.max(0, 1 - Math.min(cowl - z, z - base) / 0.05);
    return [s * x * 0.978, y - 0.012 + crown * 0.4 * bend, z + bow * bend * over];
  };
}

/** What the cabin and the parts on it need to know about its windows. */
export interface Glasshouse {
  /** A place on a window: line along the side (0 to 9) or across the screen, height 0 to 1. */
  readonly screen: (end: 0 | 1, s: number, v: number) => Vec3;
  readonly side: (foot: number, roof: number, v: number) => Vec3;
  /** The height of the edge of the roof at a z. */
  readonly roof: (z: number) => number;
}

/** So long (m) is the front wall of the box of a box van from its foot to its edge (REQ-103). */
const BOX_WALL = 0.03;
/** Up to this share of its height the box gets as wide as it is: it stands out over the body. */
const BOX_LEDGE = 0.055;

export function createGlasshouse(design: CarDesign, skin: Skin, height: number): Glasshouse {
  const { cowl, base, roofFront, roofRear, roofWidth, crown, box } = design;
  const foot = footing(design, skin);
  const middle = foot((cowl + base) / 2, 1)[0] * roofWidth;
  const edge = height - 0.028 - crown * 0.75;
  /** 0 in a cab, and 1 where the box behind it is (REQ-103). */
  const boxed = (z: number) => (box ? clamp((box.front - z) / BOX_WALL) : 0);
  const roof = (z: number) => (box ? mix(edge - height + box.cab, edge, boxed(z)) : edge);
  /** The edge of the roof gets narrower to the rear and is bent to the front. */
  const head = (z: number, s: number): Vec3 => {
    const t = (roofFront - z) / (roofFront - roofRear);
    const over = Math.max(0, 1 - Math.min(roofFront - z, z - roofRear) / 0.05);
    const flat = 1 - boxed(z);
    const bow = (t < 0.5 ? 0.09 : -0.045) * (1 - s * s) * over * flat;
    const drop = 0.02 * (2 * t - 0.9) ** 2 * flat;
    const half = box ? mix(middle, box.half, 1 - flat) : middle * (1 - 0.05 * t);
    return [s * half, roof(z) - drop + crown * 0.55 * (1 - s * s) * over, z + bow];
  };
  /** Straight from foot to head, bent out a little: glass is never flat, but the box is. */
  const pane = (low: Vec3, high: Vec3, v: number, out: Vec3, upright: number): Vec3 => {
    const bend = 4 * v * (1 - v) * (1 - upright);
    const stand = upright * Math.min(1, v / BOX_LEDGE);
    const [x, h, z] = lerp(low, high, v);
    return [
      mix(x, high[0], stand) + out[0] * bend,
      h + out[1] * bend,
      mix(z, high[2], stand) + out[2] * bend,
    ];
  };
  return {
    roof,
    screen: (end, s, v) => {
      const [z, top] = end === 0 ? [cowl, roofFront] : [base, roofRear];
      // At the edge as the side window, so that no gap opens beside the pillar.
      const inner = 1 - s * s;
      const [up, ahead] = end === 0 ? [0.018, 0.012] : [0.01, -0.016];
      const out: Vec3 = [0.022 * s, up * inner, ahead * inner];
      return pane(foot(z, s), head(top, s), v, out, boxed(top));
    },
    side: (low, high, v) => pane(foot(low, 1), head(high, 1), v, [0.022, 0, 0], boxed(high)),
  };
}

/** The windows with their pillars, and the roof. */
export function addCabin(
  mold: Mold,
  design: CarDesign,
  house: Glasshouse,
  detail: ShellDetail,
): void {
  const { cowl, base, roofFront, roofRear, closed, crown, brow = 1 } = design;
  const lines = [[cowl, roofFront] as const, ...design.posts, [base, roofRear] as const];
  // Between two lines: pillar, front window, pillar, rear window, pillar, quarter window, pillar.
  const windows = [
    { from: 0, finish: FINISH.paint },
    { from: 1, finish: FINISH.glass, wide: true },
    { from: 2, finish: closed.side ? FINISH.paint : FINISH.trim },
    { from: 3, finish: closed.side ? FINISH.paint : FINISH.glass, wide: true },
    { from: 4, finish: closed.quarter ? FINISH.paint : FINISH.trim },
    { from: 5, finish: closed.quarter ? FINISH.paint : FINISH.glass, wide: true },
    { from: 6, finish: FINISH.paint },
  ];
  const line = (i: number) => lines[i] as readonly [number, number];
  const glass = detail.glass.map((v) => (v === 1 ? 1 : v * brow));
  /** One strip from low to high over the points, as window (with a number) or as frame. */
  const strips = (
    points: readonly ((v: number) => Vec3)[],
    finish: Finish,
    pane: number,
    frame: Finish,
  ) => {
    const top = glass.length - 1;
    const rows = (from: number, to: number) =>
      glass.slice(from, to + 1).map((v) => points.map((at) => at(v)));
    mold.grid(rows(0, 1), { finish: frame, smooth: CABIN });
    mold.grid(rows(top - 1, top), { finish: brow < 1 ? FINISH.paint : frame, smooth: CABIN });
    mold.grid(rows(1, top - 1), { finish, smooth: CABIN, ...(pane > 0 && { pane }) });
  };

  for (const [end, pane] of [
    [0, PANE.front],
    [1, PANE.rear],
  ] as const) {
    const points = detail.screen.map((s) => (v: number) => house.screen(end, s, v));
    const turn = end === 0 ? points : points.reverse();
    const finish = end === 1 && closed.back ? FINISH.paint : FINISH.glass;
    const frame = end === 1 && closed.back ? FINISH.paint : FINISH.trim;
    // The last strip beside the glass is the pillar.
    const [glass, pillar] =
      end === 0 ? [turn.slice(0, -1), turn.slice(-2)] : [turn.slice(1), turn.slice(0, 2)];
    strips(glass, finish, pane, frame);
    strips(pillar, FINISH.paint, 0, FINISH.paint);
  }
  for (const { from, finish, wide } of windows) {
    const [a, b] = [line(from), line(from + 1)];
    const at = (t: number) => (v: number) => house.side(mix(a[0], b[0], t), mix(a[1], b[1], t), v);
    const points = wide && detail.split ? [at(0), at(0.5), at(1)] : [at(0), at(1)];
    const frame = finish === FINISH.paint ? FINISH.paint : FINISH.trim;
    strips(points, finish, wide ? PANE.highX : 0, frame);
  }

  // The roof: a rounded edge, then a surface that is higher in the middle.
  const along = windows.flatMap(({ from, wide }) => {
    const [a, b] = [line(from)[1], line(from + 1)[1]];
    return wide && detail.split ? [a, (a + b) / 2] : [a];
  });
  along.push(roofRear);
  const middle = (roofFront + roofRear) / 2;
  const inset = (z: number) =>
    z +
    (z > middle ? -0.05 : 0.05) *
      clamp((Math.abs(z - middle) * 2) / (roofFront - roofRear) - 0.9) *
      10;
  const rim = (s: number, z: number, i: number): Vec3 =>
    i === 0
      ? house.screen(0, s, 1)
      : i === along.length - 1
        ? house.screen(1, s, 1)
        : [...house.side(z, z, 1)];
  const cap = (s: number, z: number, i: number): Vec3 => {
    const [x, , at] = rim(1, z, i);
    const ends = i === 0 || i === along.length - 1;
    const bow = ends ? rim(s, z, i)[2] - at : 0;
    const bend = 1 - s * s;
    const fall = 0.018 * ((2 * (z - middle)) / (roofFront - roofRear)) ** 2;
    const y = house.roof(z) + 0.028 - fall + crown * 0.75 * bend;
    return [s * (x - 0.045), y, inset(z) + bow];
  };
  const { screen } = detail;
  const roof = [...screen].reverse().map((s) => along.map((z, i) => cap(s, z, i)));
  mold.grid(roof, { finish: FINISH.paint, smooth: CABIN });
  const last = along.length - 1;
  const border = [
    ...screen.map((s) => [rim(s, roofFront, 0), cap(s, roofFront, 0)] as const),
    ...along.slice(1, -1).map((z, i) => [rim(1, z, i + 1), cap(1, z, i + 1)] as const),
    ...[...screen].reverse().map((s) => [rim(s, roofRear, last), cap(s, roofRear, last)] as const),
  ];
  mold.grid([border.map(([low]) => low), border.map(([, high]) => high)], {
    finish: FINISH.paint,
    smooth: CABIN,
  });
}
