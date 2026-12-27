// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: what stops a balloon. The ground, the houses and the plants come from the solids of
 * the airplane (src/plane/solids.ts). Fences, hedges, garden walls and street furniture come from the
 * grid of the cars, so what a car has broken stops no balloon either. Posts lean and break by their
 * own state. The cars and the people are no part of it (flight.ts).
 * It loads with the balloons (open.ts).
 */
import type { CarCollisionGrid, PointXZ } from "../car/collision";
import { TRUNK_RADIUS } from "../game/collision";
import { createSolids, type Solids, type SolidSource } from "../plane/solids";
import type { StreetLifeData } from "../street/furniture";
import type { Post, PostField } from "../street/posts";
import { collectThings } from "../street/things";
import type { PlantRecord } from "../trees/instances";
import { cellKey } from "../worldPositions";
import { besideBox, besidePole, fromUpright, type Away, type Upright } from "./shapes";

/**
 * A "barrier" is a fence, a hedge, a garden wall or a railing: long and flat. A "thing" is a post, a
 * sign or street furniture: too thin or too open for a mark of its full size (marks.ts).
 */
export type Surface = "ground" | "house" | "plant" | "barrier" | "thing";

export interface Contact {
  /** How deep the ball sits in the surface (m). */
  depth: number;
  /** The unit vector out of the surface. */
  nx: number;
  ny: number;
  nz: number;
  on: Surface;
}

export interface ThrowSolids {
  readonly groundAt: (x: number, z: number) => number;
  /** Call it before `touch` whenever the ball has moved. */
  prepare(x: number, z: number): void;
  /**
   * How deep a ball sits in the surface that it is deepest in, 0 when it is free; `contact` tells more.
   * Move it by less than its radius, or it can pass through a wall.
   */
  touch(x: number, y: number, z: number, radius: number): number;
  readonly contact: Readonly<Contact>;
}

export interface ThrowSolidsOptions {
  /** Those of the airplane; both share the houses that are sorted already. */
  readonly solids: Solids;
  /** What these were made of. */
  readonly source: SolidSource;
  /** The grid of the breakables now (src/street/breakables.ts). */
  readonly grid: () => CarCollisionGrid;
  readonly street: StreetLifeData;
  readonly posts: Pick<PostField, "posts" | "state">;
}

/** The cells of the plants and the posts (m). No plant reaches farther to the side than one of them. */
const PLANT_CELL = 40;
const POST_CELL = 5;
/** No plant is wider than this share of its height from its foot, as in src/plane/solids.ts. */
const CROWN = 0.8;
/** So many plants keep their solids: more than ever reach one ball, also in a dense wood. */
const MOST_ALONE = 256;

/** The wide part of a post, in m: its way ahead of the pole, its middle above the ground, half sizes. */
interface Head {
  readonly ahead: number;
  readonly middle: number;
  readonly deep: number;
  readonly wide: number;
  readonly tall: number;
  /** Where it faces (radians from +x toward +z). */
  readonly heading: number;
}

/** The sizes are those of the drawn shapes (src/street/furniture.ts). */
function headOf({ kind, height, arm = 0, face = 0 }: Post): Head | undefined {
  if (kind === "lamp")
    return { ahead: 1.35, middle: 6.36, deep: 0.3, wide: 0.16, tall: 0.06, heading: arm };
  if (kind === "sign") {
    // The plate reaches from 2.2 m up to the top of its pole.
    const half = (height - 2.2) / 2;
    return { ahead: 0.04, middle: 2.2 + half, deep: 0.01, wide: half, tall: half, heading: face };
  }
  if (kind !== "signal") return undefined;
  // The high signals are those of the cars, with a contrast board.
  return height > 3
    ? { ahead: 0.19, middle: 3.25, deep: 0.11, wide: 0.35, tall: 0.75, heading: arm }
    : { ahead: 0.16, middle: 2.45, deep: 0.1, wide: 0.16, tall: 0.34, heading: arm };
}

/** The box of an outline with four corners, as those of the fences and of the furniture are. */
function boxOf(ring: readonly PointXZ[]): Upright {
  const [a, b, c] = ring as [PointXZ, PointXZ, PointXZ];
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dz);
  return {
    ...{ x: (a[0] + c[0]) / 2, z: (a[1] + c[1]) / 2, along: [dx / length, dz / length] },
    ...{ halfLength: length / 2, halfWidth: Math.hypot(c[0] - b[0], c[1] - b[1]) / 2 },
  };
}

const cornerKey = ([x, z]: PointXZ) => `${x},${z}`;

/** Sorts what has a place into square cells; `near` gives those of the cell and its neighbours. */
function sorted<T extends { readonly x: number; readonly z: number }>(
  all: readonly T[],
  size: number,
) {
  const cells = new Map<number, T[]>();
  const cell = (metres: number) => Math.floor(metres / size);
  for (const one of all) {
    const key = cellKey(cell(one.x), cell(one.z));
    const known = cells.get(key);
    if (known) known.push(one);
    else cells.set(key, [one]);
  }
  const AROUND = [-1, 0, 1];
  return (x: number, z: number) =>
    AROUND.flatMap((dx) =>
      AROUND.flatMap((dz) => cells.get(cellKey(cell(x) + dx, cell(z) + dz)) ?? []),
    );
}

export function createThrowSolids(options: ThrowSolidsOptions): ThrowSolids {
  const { solids, source, grid, street, posts } = options;
  const { groundAt } = source;
  const contact: Contact = { depth: 0, nx: 0, ny: 0, nz: 0, on: "ground" };

  function take(depth: number, { nx, ny, nz }: Omit<Contact, "depth" | "on">, on: Surface) {
    if (depth > contact.depth) Object.assign(contact, { depth, nx, ny, nz, on });
  }

  const bare = createSolids({ houses: [], plants: [], groundAt });
  const plantsNear = sorted(source.plants, PLANT_CELL);
  /** Each plant alone on the ground, made when its crown can first reach a ball; the oldest go. */
  const alone = new Map<PlantRecord, Solids>();
  /** The houses without the plants, for the places where a felled tree hides a wall. */
  let walls: Solids | undefined;

  function solidOf(plant: PlantRecord): Solids {
    const known = alone.get(plant);
    if (known) return known;
    if (alone.size === MOST_ALONE) alone.delete(alone.keys().next().value as PlantRecord);
    const made = createSolids({ houses: [], plants: [plant], groundAt });
    alone.set(plant, made);
    return made;
  }

  /** The trunk of a felled tree is no longer in the grid; a bush never was. */
  function stands({ kind, x, z }: PlantRecord): boolean {
    if (kind === "bush") return true;
    const { cells, cellSize } = grid();
    const items = cells.get(`${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`) ?? [];
    return items.some(
      (item) => item.kind === undefined && "radius" in item && item.x === x && item.z === z,
    );
  }

  /**
   * Ground, house or plant? The solids of the airplane do not tell. But the same surface alone gives
   * exactly the same depth.
   */
  function touchWorld(x: number, y: number, z: number, radius: number) {
    const depth = solids.touch(x, y, z, radius);
    if (depth === 0) return;
    const ground = bare.touch(x, y, z, radius);
    if (ground > 0) take(ground, bare.contact, "ground");
    if (depth === ground) return;
    let gone = false;
    let green = false;
    for (const plant of plantsNear(x, z)) {
      const reach = TRUNK_RADIUS + CROWN * plant.height + radius;
      if (Math.hypot(plant.x - x, plant.z - z) > reach) continue;
      const one = solidOf(plant);
      const deep = one.touch(x, y, z, radius);
      if (deep <= ground) continue;
      const here = stands(plant);
      if (here) take(deep, one.contact, "plant");
      if (deep !== depth) continue;
      green ||= here;
      gone ||= !here;
    }
    if (green) return;
    if (!gone) {
      take(depth, solids.contact, "house");
      return;
    }
    // The nearest surface belongs to a tree that has fallen. What is there without it?
    walls ??= createSolids({ ...source, plants: [] });
    walls.prepare(x, z);
    const behind = walls.touch(x, y, z, radius);
    if (behind > ground) take(behind, walls.contact, "house");
  }

  /** Furniture and barriers have the same outlines in the grid; furniture never changes its own. */
  const furniture = new Set(
    collectThings(street).flatMap(({ footprint }) =>
      typeof footprint === "number" ? [] : [cornerKey(footprint[0] as PointXZ)],
    ),
  );

  const offer = (shape: Away, radius: number, on: Surface) => take(radius - shape.away, shape, on);

  function touchGrid(x: number, y: number, z: number, radius: number) {
    const { cells, cellSize } = grid();
    const cell = (metres: number) => Math.floor(metres / cellSize);
    for (let cx = cell(x - radius); cx <= cell(x + radius); cx++) {
      for (let cz = cell(z - radius); cz <= cell(z + radius); cz++) {
        for (const item of cells.get(`${cx},${cz}`) ?? []) {
          const { minX, maxX, minZ, maxZ } = item.bounds;
          if (x < minX - radius || x > maxX + radius || z < minZ - radius || z > maxZ + radius)
            continue;
          // Houses, trees and posts have no height here, a ramp is ground, and a parked car a body.
          if (item.top === undefined || item.open || item.kind === "parked") continue;
          if ("radius" in item) {
            const over = y - groundAt(item.x, item.z) - item.top;
            offer(
              fromUpright(besidePole(x - item.x, z - item.z, item.radius), over),
              radius,
              "thing",
            );
            continue;
          }
          const ring = item.rings[0] as readonly PointXZ[];
          const box = boxOf(ring);
          const thing = furniture.has(cornerKey(ring[0] as PointXZ));
          // Furniture stands level; a fence follows the ground.
          const foot = thing ? groundAt(box.x, box.z) : groundAt(x, z);
          const away = fromUpright(besideBox(box, x, z), y - foot - item.top);
          offer(away, radius, thing ? "thing" : "barrier");
        }
      }
    }
  }

  const postsNear = sorted(
    posts.posts.map((post, index) => ({ ...post, index, head: headOf(post) })),
    POST_CELL,
  );

  function touchPosts(x: number, y: number, z: number, radius: number) {
    for (const post of postsNear(x, z)) {
      const { stage, toward, tilt } = posts.state(post.index);
      if (stage === "broken") continue;
      const up = y - groundAt(post.x, post.z);
      // A bent post is cut at the height of the ball, so its middle is there beside its foot.
      const lean = Math.tan(tilt) * Math.max(0, Math.min(up, post.height));
      const [px, pz] = [post.x + toward[0] * lean, post.z + toward[1] * lean];
      const pole = besidePole(x - px, z - pz, post.radius);
      offer(fromUpright(pole, up - post.height * Math.cos(tilt)), radius, "thing");
      const { head } = post;
      if (!head) continue;
      const along = [Math.cos(head.heading), Math.sin(head.heading)] as const;
      const board: Upright = {
        ...{ x: px + along[0] * head.ahead, z: pz + along[1] * head.ahead, along },
        ...{ halfLength: head.deep, halfWidth: head.wide },
      };
      const above = up - head.middle;
      const away = fromUpright(besideBox(board, x, z), Math.abs(above) - head.tall);
      offer(above < 0 ? { ...away, ny: 0 - away.ny } : away, radius, "thing");
    }
  }

  return {
    contact,
    groundAt,
    prepare: (x, z) => solids.prepare(x, z),
    touch(x, y, z, radius) {
      contact.depth = 0;
      touchWorld(x, y, z, radius);
      touchGrid(x, y, z, radius);
      touchPosts(x, y, z, radius);
      return contact.depth;
    },
  };
}
