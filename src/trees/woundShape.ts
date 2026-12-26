// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-076: the shape of torn bark on a trunk. Bright wood in a hollow, a lip of bark that has come
 * off around it, and strips that hang from the lip. A tree with 60 % damage or more also has
 * splinters and cracks. Everything lies on the trunk that is drawn at that level of detail, so
 * nothing floats and nothing is hidden inside. Pure numbers in the frame of the tree, in metres.
 */
import { Color, Vector3 } from "three";
import type { TrunkRings } from "./geometry";
import { createRandom } from "./random";
import type { TreeWound } from "./woundMesh";

/** Triangles with their corners: 3 numbers for each place, normal and colour, 2 for the texture. */
export interface WoundShape {
  readonly positions: readonly number[];
  readonly normals: readonly number[];
  readonly colours: readonly number[];
  readonly uvs: readonly number[];
  readonly indices: readonly number[];
}

export interface WoundOptions {
  readonly rings: TrunkRings;
  /** Metres for each unit of the tree, across and along the trunk. */
  readonly width: number;
  readonly height: number;
  /** The wound with its side in the frame of the tree. */
  readonly wound: TreeWound;
  /** True from 60 % damage of the whole tree on. */
  readonly splintered: boolean;
  /** The colour of the bark. */
  readonly bark: Color;
  /** The same seed gives the same wound, also when it grows. */
  readonly seed: number;
}

const SECTORS = 30;
/** The rings of the wood, as shares of the way from the middle to the edge. */
const WOOD_RINGS = [0.3, 0.55, 0.8, 1] as const;
const WOOD = new Color(0xe6bd80);
const WOOD_EDGE = new Color(0xa0662f);
const SPLINTER = new Color(0xf6d9a2);
const DEPTH = new Color(0x4b2f1c);
const CRACK = new Color(0x21150d);
/** Size of the texture on the wood (m): the fibres run along the trunk. */
const FIBRE = [0.3, 0.9] as const;
/** Lowest edge of a wound above the ground, and highest one as a share of the trunk. */
const LOWEST = 0.04;
const HIGHEST = 0.96;

/** The surface of a trunk: the place in the direction `angle` (from +x to +z) at the height y (m). */
export function trunkSurface(rings: TrunkRings, width: number, height: number) {
  const level = (ring: number) => (rings[ring]?.[0] as Vector3).y * height;
  const top = level(rings.length - 1);
  return {
    /** The height of the trunk (m). */
    top,
    at(angle: number, y: number, target = new Vector3()): Vector3 {
      let upper = 1;
      while (upper < rings.length - 1 && level(upper) < y) upper += 1;
      const [low, high] = [level(upper - 1), level(upper)];
      const share = Math.min(1, Math.max(0, (y - low) / (high - low)));
      const [below, above] = [rings[upper - 1], rings[upper]] as [Vector3[], Vector3[]];
      const corners = below.map((corner, i) => corner.clone().lerp(above[i] as Vector3, share));
      const centre = new Vector3();
      for (const corner of corners) centre.addScaledVector(corner, 1 / corners.length);
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      // The trunk is convex: of all edges ahead, the nearest one is the surface.
      let reach = Infinity;
      corners.forEach((a, i) => {
        const b = corners[(i + 1) % corners.length] as Vector3;
        const [ex, ez] = [b.x - a.x, b.z - a.z];
        const way = ((a.x - centre.x) * ez - (a.z - centre.z) * ex) / (dx * ez - dz * ex);
        if (way > 0) reach = Math.min(reach, way);
      });
      return target.set((centre.x + dx * reach) * width, y, (centre.z + dz * reach) * width);
    },
    /** The middle of the trunk at the height y (m) of its foot. */
    radius(angle: number, y: number): number {
      const [a, b] = [this.at(angle, y), this.at(angle + Math.PI, y)];
      return Math.hypot(a.x - b.x, a.z - b.z) / 2;
    },
  };
}

/** Half the width along the bark and half the height of a wound (m) on a trunk of this radius. */
export function woundSize(damage: number, radius: number): readonly [across: number, up: number] {
  const grown = Math.sqrt(Math.min(1, damage));
  return [Math.min(0.09 + 0.24 * grown, 1.15 * radius), 0.1 + 0.42 * grown];
}

export function woundShape(options: WoundOptions): WoundShape {
  const { rings, width, height, wound, splintered, bark, seed } = options;
  const surface = trunkSurface(rings, width, height);
  const random = createRandom(seed);
  const between = (least: number, most: number) => least + (most - least) * random();
  const middle = Math.atan2(wound.side[1], wound.side[0]);
  const highest = surface.top * HIGHEST;
  const radius = surface.radius(middle, Math.min(wound.height, highest));
  const [across, up] = woundSize(wound.damage, radius);
  // On a short trunk the wound sits lower, and what is left over is cut off.
  const centre = Math.max(LOWEST, Math.min(wound.height, highest - up));
  /** The thickness of the bark that came off, and a little room over the drawn trunk (m). */
  const thick = (0.012 + 0.03 * Math.min(1, wound.damage)) * Math.min(1, radius / 0.25);
  const room = 0.006 + 0.02 * radius;

  const shape = {
    positions: [] as number[],
    normals: [] as number[],
    colours: [] as number[],
    uvs: [] as number[],
    indices: [] as number[],
  };
  const outward = (a: number) => {
    const angle = middle + a / radius;
    return new Vector3(Math.cos(angle), 0, Math.sin(angle));
  };
  /** The way along the bark, to growing angles. */
  const sideways = (a: number) => {
    const out = outward(a);
    return new Vector3(-out.z, 0, out.x);
  };
  /** The place `a` metres along the bark and `b` metres up from the middle, `lift` over the trunk. */
  function on(a: number, b: number, lift: number): Vector3 {
    const y = Math.min(highest, Math.max(LOWEST, centre + b));
    return surface.at(middle + a / radius, y).addScaledVector(outward(a), lift);
  }
  function corner(place: Vector3, normal: Vector3, colour: Color, a: number, b: number): number {
    const { x, y, z } = normal.normalize();
    shape.positions.push(place.x, place.y, place.z);
    shape.normals.push(x, y, z);
    shape.colours.push(colour.r, colour.g, colour.b);
    shape.uvs.push(a / FIBRE[0], b / FIBRE[1]);
    return shape.positions.length / 3 - 1;
  }

  // The edge: the bark tears along its fibres, so it is ragged at the top and at the bottom.
  const edge = Array.from({ length: SECTORS }, (_, i) => {
    const turn = (i / SECTORS) * 2 * Math.PI;
    const ragged = 0.08 + 0.42 * Math.sin(turn) ** 2;
    const share = 1 - ragged * random();
    return { a: Math.cos(turn) * across * share, b: Math.sin(turn) * up * share, turn };
  });
  /** One ring of corners; `make` gives the corner of a sector. */
  const ring = (make: (sector: (typeof edge)[number], i: number) => number) => edge.map(make);
  /** Two triangles for each sector between two rings, seen from outside. */
  function join(inner: readonly number[], outer: readonly number[]) {
    inner.forEach((a, i) => {
      const next = (i + 1) % SECTORS;
      const [b, c, d] = [inner[next], outer[i], outer[next]] as [number, number, number];
      shape.indices.push(a, b, c, b, d, c);
    });
  }
  /** Tilts the outward direction towards the middle of the wound (`tilt` > 0) or away from it. */
  const tilted = ({ a, b, turn }: (typeof edge)[number], tilt: number) =>
    outward(a)
      .addScaledVector(sideways(a), -Math.cos(turn) * tilt)
      .add(new Vector3(0, b === 0 ? 0 : -Math.sin(turn) * tilt, 0));

  // The wood: a hollow that gets darker towards its edge.
  const hollow = 0.35 + 0.55 * Math.min(1, wound.damage);
  const wood = WOOD.clone();
  const heart = corner(on(0, 0, room), outward(0), wood, 0, 0);
  let before: number[] | undefined;
  for (const share of WOOD_RINGS) {
    const now = ring((sector) => {
      const [a, b] = [sector.a * share, sector.b * share];
      const colour = WOOD.clone()
        .lerp(WOOD_EDGE, share ** 2)
        .multiplyScalar(between(0.8, 1.1));
      return corner(on(a, b, room), tilted({ ...sector, a, b }, hollow * share), colour, a, b);
    });
    if (before) join(before, now);
    else now.forEach((a, i) => shape.indices.push(heart, now[(i + 1) % SECTORS] as number, a));
    before = now;
  }
  // The torn bark: its dark inner side, and the lip that goes back to the trunk.
  const foot = ring((sector) =>
    corner(on(sector.a, sector.b, room), tilted(sector, 1.2), DEPTH, sector.a, sector.b),
  );
  const lip = ring((sector) =>
    corner(on(sector.a, sector.b, room + thick), tilted(sector, 0.8), DEPTH, sector.a, sector.b),
  );
  join(foot, lip);
  const back = ring((sector) =>
    corner(on(sector.a, sector.b, room + thick), tilted(sector, -0.4), bark, sector.a, sector.b),
  );
  const rest = ring((sector) => {
    const wider = 1.12 + 0.14 * random();
    const [a, b] = [sector.a * wider, sector.b * wider];
    return corner(on(a, b, 0.002), tilted(sector, -0.6), bark, a, b);
  });
  join(back, rest);

  /** A pointed piece from a base of this width to its tip, in two blades across each other. */
  function spike(base: Vector3, wide: Vector3, tip: Vector3, tone: Color, end: Color) {
    const along = tip.clone().sub(base);
    const other = new Vector3().crossVectors(along, wide).setLength(wide.length());
    for (const [half, facing] of [
      [wide, other],
      [other, wide],
    ] as const) {
      const corners = [
        corner(base.clone().sub(half), facing.clone(), tone, 0, 0),
        corner(base.clone().add(half), facing.clone(), tone, 0.05, 0),
        corner(tip, facing.clone(), end, 0.02, along.length()),
      ];
      shape.indices.push(...corners);
    }
  }

  // Strips of bark that hang off the upper and the lower edge.
  const strips = 4 + Math.round(5 * Math.min(1, wound.damage));
  for (let i = 0; i < strips; i++) {
    const { a, b, turn } = edge[Math.floor(random() * SECTORS)] as (typeof edge)[number];
    const long = between(0.05, 0.09 + 0.12 * wound.damage);
    const base = on(a, b, room + thick * 0.8);
    const tip = base
      .clone()
      .addScaledVector(outward(a), long * between(0.35, 0.8))
      .add(new Vector3(0, Math.sign(Math.sin(turn)) * -long * between(0.4, 1), 0));
    const wide = sideways(a).multiplyScalar(between(0.012, 0.03));
    spike(base, wide, tip, bark.clone().multiplyScalar(0.8), bark);
  }
  if (!splintered) return shape;

  // Splinters of bright wood stand out of the hollow, and cracks run through it and on along the trunk.
  const splinters = 7 + Math.round(5 * Math.min(1, wound.damage));
  for (let i = 0; i < splinters; i++) {
    const [a, b] = [between(-0.75, 0.75) * across, between(-0.6, 0.6) * up];
    const long = between(0.16, 0.42) * Math.min(1, 0.5 + radius);
    const base = on(a, b, 0);
    const tip = base
      .clone()
      .addScaledVector(outward(a), long * between(0.3, 0.7))
      .addScaledVector(sideways(a), long * between(-0.45, 0.45))
      .add(new Vector3(0, (b < 0 ? -1 : 1) * long * between(0.5, 1), 0));
    spike(base, sideways(a).multiplyScalar(between(0.012, 0.028)), tip, WOOD_EDGE, SPLINTER);
  }
  /** A dark line along the trunk that gets narrower to its end. */
  function crack(from: number, long: number, lift: number) {
    const a = between(-0.55, 0.55) * across;
    const drift = between(-0.2, 0.2) * across;
    const half = between(0.007, 0.014);
    const row = [0, 0.35, 0.7, 1].map((share) => {
      const b = from + long * share;
      const place = a + drift * share + (share === 0.35 ? half : 0);
      const open = half * (1 - share);
      return [-open, open].map((off) =>
        corner(on(place + off, b, lift), outward(place), CRACK, place + off, b),
      ) as [number, number];
    });
    row.slice(1).forEach(([c, d], i) => {
      const [p, q] = row[i] as [number, number];
      shape.indices.push(p, q, d, p, d, c);
    });
  }
  for (const way of [1, -1, 1]) crack(way * up * 0.7, way * between(0.6, 1.3) * up, room);
  for (const way of [1, -1]) crack(-way * up * 0.4, way * between(0.6, 0.9) * up, room + 0.004);
  return shape;
}
