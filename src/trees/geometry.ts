// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Seeded tree geometry: a bark skeleton (trunk, limbs, twigs) and alpha-tested leaf or
 * needle cards from the leaf atlas. Each variant has three levels of detail (LOD 0 near,
 * LOD 1 middle, LOD 2 far). All levels of a variant share the crown layout, so the switch
 * between them keeps the silhouette. The result is one unit tall with its foot at the origin.
 *
 * Attributes: position, normal, uv (atlas), color (bark tone or leaf tone times shade) and
 * treeLeaf (0 bark, 0.5 the base of a card, 1 its tip; weights wind flutter and translucency).
 * Leaf normals point away from the crown centre ("spherical normals"), so a crown is lit
 * as one soft volume instead of many flat cards.
 */
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { createRandom, fraction } from "./random";
import { treeVariants } from "./variants";
import type { ConeVariant, CrownVariant, PineVariant } from "./variants";

export type TreeLod = 0 | 1 | 2;
type Colour = readonly [number, number, number];
type Shade = (point: Vector3) => Colour;
type Facing = (point: Vector3) => Vector3;

/** Atlas cell of the bark streaks (bottom-right quarter of each atlas). */
export const BARK_CELL = 3;
/** Atlas cell of the dense far-card clump. */
const CLUMP_CELL = 2;
const INSET = 2 / 1024;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const UP = new Vector3(0, 1, 0);

/** UV rectangle [u0, v0, u1, v1] of an atlas cell. Cell 0 is the top-left image quarter. */
export function cellRect(cell: number): [number, number, number, number] {
  const u0 = (cell % 2) * 0.5;
  const v0 = cell < 2 ? 0.5 : 0;
  return [u0 + INSET, v0 + INSET, u0 + 0.5 - INSET, v0 + 0.5 - INSET];
}

/** A unit vector at right angles to a unit direction. */
function across(direction: Vector3): Vector3 {
  const helper = Math.abs(direction.y) < 0.9 ? UP : new Vector3(1, 0, 0);
  return new Vector3().crossVectors(direction, helper).normalize();
}

function scaled([r, g, b]: Colour, factor: number): Colour {
  return [r * factor, g * factor, b * factor];
}

/** REQ-079: some cards are lighter and some darker, so a crown has parts and is not one surface. */
const toned = (shade: Shade, card: number): Shade => {
  const tone = 0.84 + 0.32 * fraction(card, 9);
  return (point) => scaled(shade(point), tone);
};

class Builder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colours: number[] = [];
  private readonly leaf: number[] = [];
  private readonly indices: number[] = [];
  /** The rings of the trunk, the first tube: sides and number. */
  private trunk = { sides: 0, rings: 0 };

  private vertex(
    point: Vector3,
    normal: Vector3,
    u: number,
    v: number,
    colour: Colour,
    leaf: number,
  ) {
    this.positions.push(point.x, point.y, point.z);
    this.normals.push(normal.x, normal.y, normal.z);
    this.uvs.push(u, v);
    this.colours.push(...colour);
    this.leaf.push(leaf);
    return this.leaf.length - 1;
  }

  /**
   * An open, tapered tube from start to end: sides x segments quads. A trunk (upright) keeps
   * its rings level, so its foot ring lies on the ground.
   */
  tube(
    start: Vector3,
    end: Vector3,
    radii: [number, number],
    sides: number,
    segments: number,
    shade: Shade,
    upright = false,
  ) {
    const axis = new Vector3().subVectors(end, start);
    const direction = upright ? UP : axis.clone().normalize();
    const a = across(direction);
    const b = new Vector3().crossVectors(direction, a);
    const [u0, v0, u1, v1] = cellRect(BARK_CELL);
    const first = this.leaf.length;
    if (upright) this.trunk = { sides, rings: segments + 1 };
    for (let ring = 0; ring <= segments; ring++) {
      const t = ring / segments;
      const centre = start.clone().addScaledVector(axis, t);
      const radius = radii[0] + (radii[1] - radii[0]) * t;
      for (let side = 0; side <= sides; side++) {
        const angle = (side / sides) * Math.PI * 2;
        const normal = a
          .clone()
          .multiplyScalar(Math.cos(angle))
          .addScaledVector(b, Math.sin(angle));
        const point = centre.clone().addScaledVector(normal, radius);
        this.vertex(
          point,
          normal,
          u0 + ((u1 - u0) * side) / sides,
          v0 + (v1 - v0) * t,
          shade(point),
          0,
        );
      }
    }
    for (let ring = 0; ring < segments; ring++) {
      for (let side = 0; side < sides; side++) {
        const i = first + ring * (sides + 1) + side;
        const j = i + sides + 1;
        this.indices.push(i, i + 1, j + 1, i, j + 1, j);
      }
    }
  }

  /**
   * A leaf card: its base edge centre at base, its length along axis, its half width along
   * side. Broadleaf cells have the twig at the bottom ("up" along v), conifer sprays at the
   * left ("along" u).
   */
  card(
    base: Vector3,
    axis: Vector3,
    side: Vector3,
    cell: number,
    along: boolean,
    shade: Shade,
    facing: Facing,
  ) {
    const [u0, v0, u1, v1] = cellRect(cell);
    const corners = [
      [base.clone().sub(side), 0.5],
      [base.clone().add(side), 0.5],
      [base.clone().add(side).add(axis), 1],
      [base.clone().sub(side).add(axis), 1],
    ] as const;
    const uv = along
      ? [
          [u0, v1],
          [u0, v0],
          [u1, v0],
          [u1, v1],
        ]
      : [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ];
    const face = new Vector3().crossVectors(side, axis).normalize();
    const first = this.leaf.length;
    corners.forEach(([point, weight], index) => {
      // Low branches rest on the ground instead of dipping into it.
      point.y = Math.max(point.y, 0);
      const outward = facing(point);
      const flat = face.dot(outward) < 0 ? face.clone().negate() : face;
      const normal = outward.multiplyScalar(0.8).addScaledVector(flat, 0.2).normalize();
      const [u, v] = uv[index] as [number, number];
      this.vertex(point, normal, u, v, shade(point), weight);
    });
    this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  /** The geometry, scaled to one unit tall (the foot stays at the origin). */
  build(): BufferGeometry {
    let top = 0;
    for (let i = 1; i < this.positions.length; i += 3)
      top = Math.max(top, this.positions[i] as number);
    const positions = this.positions.map((value) => value / top);
    const geometry = new BufferGeometry();
    geometry.userData = { trunk: this.trunk };
    return geometry
      .setIndex(this.indices)
      .setAttribute("position", new Float32BufferAttribute(positions, 3))
      .setAttribute("normal", new Float32BufferAttribute(this.normals, 3))
      .setAttribute("uv", new Float32BufferAttribute(this.uvs, 2))
      .setAttribute("color", new Float32BufferAttribute(this.colours, 3))
      .setAttribute("treeLeaf", new Float32BufferAttribute(this.leaf, 1));
  }
}

/** A random unit vector (uniform on the sphere). */
function randomDirection(random: () => number): Vector3 {
  const y = random() * 2 - 1;
  const angle = random() * Math.PI * 2;
  const ring = Math.sqrt(1 - y * y);
  return new Vector3(ring * Math.cos(angle), y, ring * Math.sin(angle));
}

const crownDetail = [
  { trunk: [8, 3], limb: [5, 2], twigs: 3, cards: 700, size: 0.38 },
  { trunk: [6, 2], limb: [4, 1], twigs: 0, cards: 170, size: 0.64 },
  { trunk: [4, 1], limb: [0, 0], twigs: 0, cards: 44, size: 1 },
] as const;

const bushDetail = [
  { trunk: [6, 2], limb: [5, 1], twigs: 0, cards: 130, size: 0.5 },
  { trunk: [4, 1], limb: [4, 1], twigs: 0, cards: 48, size: 0.67 },
  { trunk: [4, 1], limb: [0, 0], twigs: 0, cards: 24, size: 0.92 },
] as const;

function crownTree(variant: CrownVariant, lod: TreeLod): BufferGeometry {
  const bush = variant.name === "bush";
  const detail = bush ? bushDetail[lod] : crownDetail[lod];
  const { centre, radius, half } = variant.crown;
  const middle = new Vector3(0, centre, 0);
  const shape = new Vector3(radius, half, radius);
  // The crown layout comes from the variant seed alone, so all levels share it.
  const layout = createRandom(variant.seed);
  const top = new Vector3(0.02 * (layout() - 0.5), variant.trunkTop, 0.02 * (layout() - 0.5));
  const clumps = Array.from({ length: variant.limbs }, (_, index) => {
    const angle = index * GOLDEN_ANGLE + layout() * 0.6;
    const lift = index === 0 ? 0.55 : 0.05 + 0.45 * layout();
    const reach = index === 0 ? 0.05 : 0.5 + 0.15 * layout();
    return new Vector3(
      Math.cos(angle) * reach * radius,
      centre + lift * half,
      Math.sin(angle) * reach * radius,
    );
  });

  const builder = new Builder();
  const random = createRandom(variant.seed * 31 + lod);
  const barkShade: Shade = (point) => scaled(variant.bark, 0.8 + 0.2 * Math.min(point.y * 3, 1));
  const r = variant.trunkRadius;
  builder.tube(
    new Vector3(),
    top,
    [r, 0.72 * r],
    detail.trunk[0],
    detail.trunk[1],
    barkShade,
    true,
  );
  if (detail.limb[0] > 0) {
    for (const clump of clumps) {
      const base = bush ? new Vector3(clump.x * 0.3, r, clump.z * 0.3) : top;
      builder.tube(base, clump, [0.6 * r, 0.22 * r], detail.limb[0], detail.limb[1], barkShade);
      for (let twig = 0; twig < detail.twigs; twig++) {
        const start = top.clone().lerp(clump, 0.45 + 0.4 * random());
        const end = middle
          .clone()
          .add(randomDirection(random).multiply(shape).multiplyScalar(0.85));
        builder.tube(start, end, [0.24 * r, 0.06 * r], 4, 1, barkShade);
      }
    }
  }

  // Normalised position in the crown ellipsoid: length 1 on its surface.
  const local = (point: Vector3) => point.clone().sub(middle).divide(shape);
  const facing: Facing = (point) => local(point).divide(shape).normalize();
  const shade: Shade = (point) => {
    const inner = local(point);
    const depth = Math.min(Math.max((inner.length() - 0.45) / 0.6, 0), 1);
    const sky = 0.82 + 0.18 * Math.min(Math.max(inner.y * 0.5 + 0.5, 0), 1);
    return scaled(variant.leaf, (0.4 + 0.62 * depth) * sky);
  };
  const cell = lod === 2 ? CLUMP_CELL : variant.leafCell;
  const size = detail.size * radius;
  for (let index = 0; index < detail.cards; index++) {
    const clump = clumps[index % clumps.length] as Vector3;
    const spread = randomDirection(random)
      .multiply(shape)
      .multiplyScalar(0.62 * (0.45 + 0.55 * Math.sqrt(random())));
    const point = clump.clone().add(spread);
    const outward = local(point).normalize();
    const axis = outward
      .add(new Vector3(0, 0.45, 0))
      .add(randomDirection(random).multiplyScalar(0.35))
      .normalize();
    const side = across(axis)
      .applyAxisAngle(axis, random() * Math.PI * 2)
      .multiplyScalar(size * 0.5);
    const base = point.clone().addScaledVector(axis, -size * 0.4);
    builder.card(base, axis.multiplyScalar(size), side, cell, false, toned(shade, index), facing);
  }
  return builder.build();
}

const coneDetail = [
  { trunk: [6, 3], whorls: 22, branches: 6, layers: 2, tuft: 3 },
  { trunk: [5, 2], whorls: 14, branches: 5, layers: 2, tuft: 2 },
  { trunk: [4, 1], whorls: 9, branches: 5, layers: 1, tuft: 1 },
] as const;

/** Needle cards face outwards and upwards, like the surface of the cone. */
const coneFacing: Facing = (point) =>
  new Vector3(point.x, 0.45 * Math.hypot(point.x, point.z) + 0.02, point.z).normalize();

function coneTree(variant: ConeVariant, lod: TreeLod): BufferGeometry {
  const detail = coneDetail[lod];
  const whorls = lod === 2 ? detail.whorls : Math.round(detail.whorls * variant.density);
  const builder = new Builder();
  const random = createRandom(variant.seed * 31 + lod);
  const r = variant.trunkRadius;
  const barkShade: Shade = (point) => scaled(variant.bark, 0.75 + 0.25 * Math.min(point.y * 3, 1));
  builder.tube(
    new Vector3(),
    new Vector3(0, 0.98, 0),
    [r, 0.12 * r],
    detail.trunk[0],
    detail.trunk[1],
    barkShade,
    true,
  );
  const reach = (y: number) =>
    variant.radius * Math.pow(Math.max((1 - y) / (1 - variant.crownBase), 0), variant.taper);
  const shade: Shade = (point) => {
    const open = Math.min(Math.hypot(point.x, point.z) / Math.max(reach(point.y), 0.04), 1);
    return scaled(variant.leaf, 0.36 + 0.66 * open);
  };
  for (let whorl = 0; whorl < whorls; whorl++) {
    const y = variant.crownBase + ((0.95 - variant.crownBase) * (whorl + 0.6 * random())) / whorls;
    const length = reach(y) * (0.9 + 0.2 * random()) + 0.03;
    for (let branch = 0; branch < detail.branches; branch++) {
      const angle = (branch / detail.branches) * Math.PI * 2 + whorl * 2.4 + random() * 0.5;
      const droop = variant.rise - 0.22 * random() + (y > 0.82 ? 0.35 : 0);
      const direction = new Vector3(Math.cos(angle), droop, Math.sin(angle)).normalize();
      const flat = new Vector3().crossVectors(direction, UP).normalize();
      for (let layer = 0; layer < detail.layers; layer++) {
        const tilt = layer === 0 ? (random() - 0.5) * 0.5 : 0.6 + random() * 0.3;
        const side = flat
          .clone()
          .applyAxisAngle(direction, tilt)
          .multiplyScalar(length * (lod === 2 ? 0.62 : 0.42));
        const cell = lod === 2 ? CLUMP_CELL : (whorl + layer) % 2;
        const base = new Vector3(0, y, 0).addScaledVector(direction, r * 0.5);
        builder.card(
          base,
          direction.clone().multiplyScalar(length),
          side,
          cell,
          true,
          toned(shade, whorl * detail.branches + branch),
          coneFacing,
        );
      }
    }
  }
  for (let tuft = 0; tuft < detail.tuft; tuft++) {
    const angle = (tuft / detail.tuft) * Math.PI;
    const side = new Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(0.035);
    const cell = lod === 2 ? CLUMP_CELL : tuft % 2;
    builder.card(
      new Vector3(0, 0.9, 0),
      new Vector3(0, 0.1, 0),
      side,
      cell,
      true,
      shade,
      coneFacing,
    );
  }
  return builder.build();
}

const pineDetail = [
  { trunk: [7, 3], limb: [5, 2], limbs: 3, clumps: 11, cards: 18 },
  { trunk: [5, 2], limb: [4, 1], limbs: 3, clumps: 9, cards: 9 },
  { trunk: [4, 1], limb: [0, 0], limbs: 0, clumps: 7, cards: 6 },
] as const;

function pineTree(variant: PineVariant, lod: TreeLod): BufferGeometry {
  const detail = pineDetail[lod];
  const { centre, radius, half } = variant.crown;
  const middle = new Vector3(0, centre, 0);
  const layout = createRandom(variant.seed);
  const clumps = Array.from({ length: pineDetail[0].clumps }, (_, index) => {
    const angle = index * GOLDEN_ANGLE + layout() * 0.5;
    const reach = (0.35 + 0.65 * layout()) * radius;
    return new Vector3(
      Math.cos(angle) * reach,
      centre + (layout() * 2 - 1) * half,
      Math.sin(angle) * reach,
    );
  });
  const builder = new Builder();
  const random = createRandom(variant.seed * 31 + lod);
  const barkShade: Shade = (point) => {
    const upper = Math.min(Math.max((point.y - 0.35) / 0.35, 0), 1);
    return variant.bark.map(
      (value, index) => value + ((variant.upperBark[index] as number) - value) * upper,
    ) as unknown as Colour;
  };
  const r = variant.trunkRadius;
  const top = new Vector3(0.01, centre + 0.6 * half, -0.01);
  builder.tube(
    new Vector3(),
    top,
    [r, 0.45 * r],
    detail.trunk[0],
    detail.trunk[1],
    barkShade,
    true,
  );
  const fork = new Vector3(0, variant.crownBase, 0);
  for (let limb = 0; limb < detail.limbs; limb++) {
    const end = clumps[limb] as Vector3;
    builder.tube(fork, end, [0.5 * r, 0.2 * r], detail.limb[0], detail.limb[1], barkShade);
  }
  const shape = new Vector3(radius, half, radius);
  const facing: Facing = (point) =>
    point
      .clone()
      .sub(middle)
      .divide(shape)
      .divide(shape)
      .add(new Vector3(0, 0.6 / half, 0))
      .normalize();
  const shade: Shade = (point) => {
    const depth = Math.min(point.clone().sub(middle).divide(shape).length(), 1);
    return scaled(variant.leaf, 0.42 + 0.6 * depth);
  };
  // Needle sprays grow with distance, so a far pine keeps a full crown with few cards.
  const size = [0.15, 0.2, 0.28][lod] as number;
  for (let index = 0; index < detail.clumps; index++) {
    const clump = clumps[index] as Vector3;
    for (let card = 0; card < detail.cards; card++) {
      const direction = randomDirection(random);
      direction.y = Math.abs(direction.y) * 0.6 - 0.1;
      direction.normalize();
      const side = across(direction)
        .applyAxisAngle(direction, random() * Math.PI)
        .multiplyScalar(size * 0.5);
      const cell = lod === 2 ? CLUMP_CELL : card % 2;
      const tone = toned(shade, index * detail.cards + card);
      builder.card(clump, direction.multiplyScalar(size), side, cell, true, tone, facing);
    }
  }
  return builder.build();
}

/** The geometry of a variant (index into treeVariants) at a level of detail. */
export function createTreeGeometry(variantIndex: number, lod: TreeLod): BufferGeometry {
  const variant = treeVariants[variantIndex];
  if (!variant) throw new Error(`Unknown tree variant ${variantIndex}.`);
  if (variant.form === "crown") return crownTree(variant, lod);
  if (variant.form === "cone") return coneTree(variant, lod);
  return pineTree(variant, lod);
}

/** The drawn trunk: rings of corners from the foot to the top, in units of the tree. */
export type TrunkRings = readonly (readonly Vector3[])[];

/** The trunk of a geometry of createTreeGeometry, for what lies on its bark (REQ-076). */
export function trunkRings(geometry: BufferGeometry): TrunkRings {
  const { sides, rings } = (geometry.userData as { trunk: { sides: number; rings: number } }).trunk;
  const positions = geometry.getAttribute("position");
  // The trunk is the first tube; each ring repeats its first corner at the end.
  return Array.from({ length: rings }, (_, ring) =>
    Array.from({ length: sides }, (_, side) =>
      new Vector3().fromBufferAttribute(positions, ring * (sides + 1) + side),
    ),
  );
}
