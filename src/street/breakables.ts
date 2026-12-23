// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: everything but the houses breaks when it is hit hard enough. Pure state: the grid of
 * the car with fences, hedges, street furniture and trees in it, what stands and what fell. A
 * hit takes the obstacle out of the grid, for the car, thrown cars and the police alike. A fence
 * or hedge opens only where it was hit. Nothing stands up again until the world loads again.
 */
import {
  createCarCollisionGrid,
  type CarCollisionGrid,
  type CollisionRing,
  type CrashContact,
} from "../car/collision";
import type { GaveWay } from "../car/breakThrough";
import type { CarState } from "../car/physics";
import {
  barrierPieces,
  cutStretch,
  openingAt,
  pointOn,
  spareBoxes,
  stretchRing,
  type BarrierPiece,
  type Stretch,
} from "./barriers";
import { breaksAt, softened, speedKept, treeKind, type BreakKind } from "./breakRules";
import type { StreetLifeData } from "./furniture";
import type { Standing } from "./postPose";
import { LYING, stepPost, UPRIGHT, type PointXZ, type PostState } from "./posts";
import { collectThings } from "./things";

type GridItem =
  CarCollisionGrid["cells"] extends ReadonlyMap<string, readonly (infer Item)[]> ? Item : never;

export interface TreeSite {
  readonly x: number;
  readonly z: number;
  readonly height: number;
}

/** A vehicle that breaks things: its pose and speed at the hit, its mass (kg) and width (m). */
export type Hitter = Pick<CarState, "x" | "z" | "heading" | "speed"> & {
  readonly mass: number;
  readonly width: number;
};

/** Furniture or a tree that fell; `name` is the one of its instance, `tree` the row of the tree. */
export interface Fallen extends Standing {
  readonly kind: BreakKind;
  readonly name?: string;
  readonly tree?: number;
  readonly height: number;
  state: PostState;
}

/** One break, for the picture and the sound. */
export interface Break extends GaveWay {
  readonly kind: BreakKind;
  /** Where the car touched it, and the speed into it in m/s. */
  readonly point: PointXZ;
  readonly speed: number;
  /** Unit direction the car drives in. */
  readonly travel: PointXZ;
  /** The torn piece of fence or hedge: its ends, its number and what stands of the whole piece. */
  readonly barrier?: {
    readonly ref: number;
    readonly from: PointXZ;
    readonly to: PointXZ;
    readonly standing: readonly Stretch[];
  };
  readonly fallen?: Fallen;
}

/** A thing falls at most this far (rad) beside the way of the car, on the side it stands on. */
const ASIDE = (25 * Math.PI) / 180;
/** A tree starts to turn with this share of the speed over its height (rad/s), at most so fast. */
const TREE_KICK = 1.5;
const TREE_RATE = 1.2;
const THING_KICK = 0.6;
const THING_RATE = 8;
/** Furniture slides on with this share of the hit speed; a tree stays at its stump. */
const SLIDE_SHARE = 0.3;
/** The branches hold the trunk of a lying tree this far off the ground (rad), and its foot (m). */
const PROPPED = (5 * Math.PI) / 180;
const TRUNK_SHARE = 0.025;
/** Along one hedge only the first stretch costs health, until the car was clear of it so long (s). */
const CLEAR_SECONDS = 1;

const placeKey = (x: number, z: number) => `${x},${z}`;

/** The grid with its own cells, so that one obstacle can come and go without a copy of them all. */
function editable({ cellSize, cells: source }: CarCollisionGrid) {
  const cells = new Map<string, readonly GridItem[]>(source);
  let grid: CarCollisionGrid = { cellSize, cells };
  /** A new object after every change: the police keep what they looked up per grid (space.ts). */
  const changed = () => {
    grid = { cellSize, cells };
  };
  const cell = (value: number) => Math.floor(value / cellSize);
  return {
    get grid() {
      return grid;
    },
    /** The circles of this kind that are centred on x, z. */
    circlesAt: (kind: GridItem["kind"], x: number, z: number) =>
      (cells.get(`${cell(x)},${cell(z)}`) ?? []).filter(
        (item) => item.kind === kind && "radius" in item && item.x === x && item.z === z,
      ),
    /** Adds one outline or circle and returns its obstacle; none for an outline without an area. */
    add(footprint: number | CollisionRing, x: number, z: number, kind?: "fence") {
      const round = typeof footprint === "number";
      const alone = createCarCollisionGrid(
        round ? [] : [footprint],
        round ? [{ x, z, radius: footprint }] : [],
        cellSize,
        kind,
      );
      let added: GridItem | undefined;
      for (const [key, items] of alone.cells) {
        cells.set(key, [...(cells.get(key) ?? []), ...items]);
        [added] = items;
      }
      changed();
      return added;
    },
    remove(item: GridItem) {
      const { bounds } = item;
      for (let x = cell(bounds.minX); x <= cell(bounds.maxX); x++) {
        for (let z = cell(bounds.minZ); z <= cell(bounds.maxZ); z++) {
          const key = `${x},${z}`;
          const items = cells.get(key) ?? [];
          cells.set(
            key,
            items.filter((other) => other !== item),
          );
        }
      }
      changed();
    },
  };
}

/** The angle at which a tree lies: along the ground between its foot and its top. */
function lyingAngle(tree: TreeSite, toward: PointXZ, groundAt: (x: number, z: number) => number) {
  const top = groundAt(tree.x + toward[0] * tree.height, tree.z + toward[1] * tree.height);
  return LYING - PROPPED + Math.atan2(groundAt(tree.x, tree.z) - top, tree.height);
}

/** The way it falls: along the travel, turned to the side of the car on which it stands. */
function fallDirection(car: Hitter, travel: PointXZ, x: number, z: number, width: number): PointXZ {
  const aside = (x - car.x) * travel[1] - (z - car.z) * travel[0];
  const angle = ASIDE * Math.max(-1, Math.min(1, aside / (width / 2)));
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  return [travel[0] * cos + travel[1] * sin, travel[1] * cos - travel[0] * sin];
}

export function createBreakables(options: {
  /** The grid of the car with its houses, trees, parked cars and posts. */
  readonly grid: CarCollisionGrid;
  readonly street: StreetLifeData;
  /** The trees whose trunks are in the grid, in the order they are drawn. */
  readonly trees: readonly TreeSite[];
  readonly groundAt: (x: number, z: number) => number;
}) {
  const { street, trees, groundAt } = options;
  const solids = editable(options.grid);
  const pieces = barrierPieces(street);
  /** What stands of each piece that was hit. */
  const standing = new Map<number, readonly Stretch[]>();
  let spare = spareBoxes(pieces);
  const stretches = new Map<object, { readonly ref: number; readonly stretch: Stretch }>();
  function stand(ref: number, piece: BarrierPiece, stretch: Stretch) {
    if (piece.halfWidth === undefined) return;
    const item = solids.add(stretchRing(piece, stretch, piece.halfWidth), 0, 0, "fence");
    if (item) stretches.set(item, { ref, stretch });
  }
  pieces.forEach((piece, ref) => stand(ref, piece, [0, piece.length]));
  const things = new Map<object, ReturnType<typeof collectThings>[number]>();
  for (const thing of collectThings(street)) {
    const { footprint, x, z } = thing;
    const kind = typeof footprint === "number" ? undefined : "fence";
    const item = solids.add(footprint, x, z, kind);
    if (item) things.set(item, thing);
  }
  const treeAt = new Map(trees.map(({ x, z }, index) => [placeKey(x, z), index]));

  const breaks: Break[] = [];
  const falling = new Set<Fallen>();
  let clock = 0;
  const torn = new Map<BreakKind, number>();

  function treeOf(item: GridItem) {
    if (item.kind !== undefined || !("radius" in item)) return undefined;
    const index = treeAt.get(placeKey(item.x, item.z));
    return index === undefined ? undefined : { index, ...(trees[index] as TreeSite) };
  }

  function fall(
    item: GridItem,
    car: Hitter,
    travel: PointXZ,
    speed: number,
    what: Omit<Fallen, "state" | "lying">,
  ): Fallen {
    solids.remove(item);
    const { tree, height, x, z } = what;
    const toward = fallDirection(car, travel, x, z, car.width);
    const grown = tree !== undefined;
    const fallen: Fallen = {
      ...what,
      ...(grown && { lying: lyingAngle({ x, z, height }, toward, groundAt) }),
      state: {
        ...UPRIGHT,
        stage: "broken",
        toward,
        rate: grown
          ? Math.min(TREE_RATE, (TREE_KICK * speed) / height)
          : Math.min(THING_RATE, (THING_KICK * speed) / height),
        slideSpeed: grown ? 0 : speed * SLIDE_SHARE,
        resting: false,
      },
    };
    falling.add(fallen);
    return fallen;
  }

  function tear(item: GridItem, contact: CrashContact, car: Hitter) {
    const { ref, stretch } = stretches.get(item) as { ref: number; stretch: Stretch };
    const piece = pieces[ref] as BarrierPiece;
    const opening = openingAt(piece, stretch, contact.point, car, car.width);
    const rests = cutStretch(stretch, opening);
    const before = standing.get(ref) ?? [stretch];
    const others = before.filter(([from]) => from !== stretch[0]);
    const left = [...others, ...rests].sort((a, b) => a[0] - b[0]);
    // The first stretch keeps the box of the piece; each other one needs a spare box. Without one
    // left it could not be drawn, so the piece holds.
    const more = Math.max(1, left.length) - before.length;
    if (more > spare) return undefined;
    spare -= more;
    solids.remove(item);
    stretches.delete(item);
    for (const rest of rests) stand(ref, piece, rest);
    standing.set(ref, left);
    // The rests that were too short to stand went with the opening.
    const from = rests.some(([start]) => start === stretch[0]) ? opening[0] : stretch[0];
    const to = rests.some(([, end]) => end === stretch[1]) ? opening[1] : stretch[1];
    return { ref, from: pointOn(piece, from), to: pointOn(piece, to), standing: left };
  }

  return {
    get grid() {
      return solids.grid;
    },
    /** Takes a thing that the tank has rolled over out of the grid (REQ-058). */
    drop(obstacle: object) {
      solids.remove(obstacle as GridItem);
    },
    /** True for what breaks when it is hit hard enough: no house, no parked car and no post. */
    gives: (obstacle: object): boolean =>
      things.has(obstacle) || stretches.has(obstacle) || treeOf(obstacle as GridItem) !== undefined,
    /** True while a post at x, z stops a car (REQ-041). */
    hasPost: (x: number, z: number): boolean => solids.circlesAt("post", x, z).length > 0,
    /** Takes the broken posts at x, z out of the grid (REQ-041). */
    dropPost(x: number, z: number) {
      for (const post of solids.circlesAt("post", x, z)) solids.remove(post);
    },
    /**
     * A contact of a vehicle with an obstacle of the grid. Breaks it and returns what happened, or
     * undefined when it holds: a house, a parked car, a post, or a hit below the limit (A-57).
     * `earlier` is the share of its speed that other obstacles left the vehicle in this step.
     */
    strike(obstacle: object, contact: CrashContact, car: Hitter, earlier = 1): Break | undefined {
      const item = obstacle as GridItem;
      const thing = things.get(item);
      const tree = thing ? undefined : treeOf(item);
      const line = stretches.get(item);
      const kind =
        thing?.kind ??
        (tree && treeKind(tree.height)) ??
        (line && (pieces[line.ref] as BarrierPiece).kind);
      if (!kind) return undefined;
      const speed = contact.impactSpeed;
      if (!breaksAt(kind, (speed / earlier) * 3.6, car.mass)) return undefined;
      const way = Math.sign(car.speed) || 1;
      const travel: PointXZ = [way * Math.sin(car.heading), way * Math.cos(car.heading)];
      const hit = { kind, point: contact.point, speed, travel, keep: speedKept(kind, car.mass) };
      let impact = softened(kind, speed, car.mass);
      let done: Break;
      if (line) {
        const barrier = tear(item, contact, car);
        if (!barrier) return undefined;
        if (clock - (torn.get(kind) ?? -Infinity) < CLEAR_SECONDS) impact = 0;
        torn.set(kind, clock);
        done = { ...hit, impact, barrier };
      } else {
        const what = thing ?? {
          kind,
          tree: (tree as { index: number }).index,
          x: (tree as TreeSite).x,
          z: (tree as TreeSite).z,
          height: (tree as TreeSite).height,
          lift: TRUNK_SHARE * (tree as TreeSite).height,
        };
        done = { ...hit, impact, fallen: fall(item, car, travel, speed, what) };
      }
      breaks.push(done);
      return done;
    },
    /** One fixed step: what falls, and what touched the ground in it with its turn rate (rad/s). */
    step(dt: number) {
      clock += dt;
      const moved: Fallen[] = [];
      const landed: { fallen: Fallen; rate: number }[] = [];
      for (const fallen of falling) {
        const { state, bounce } = stepPost(fallen.state, fallen.height, dt);
        fallen.state = state;
        moved.push(fallen);
        if (bounce !== undefined) landed.push({ fallen, rate: bounce });
        if (state.resting) falling.delete(fallen);
      }
      return { moved, landed };
    },
    /** Everything broken so far, in order. */
    breaks: breaks as readonly Break[],
  };
}

export type Breakables = ReturnType<typeof createBreakables>;
