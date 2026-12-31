// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: everything but the houses breaks when it is hit hard enough. Pure state: the grid of
 * the car with fences, hedges, street furniture and trees in it, what stands and what fell. A
 * hit takes the obstacle out of the grid, for the car, thrown cars and the police alike. A fence
 * or hedge opens only where it was hit. Nothing stands up again until the world loads again.
 */
import type { Matrix4 } from "three";
import {
  createCarCollisionGrid,
  type CarCollisionGrid,
  type CollisionRing,
  type CrashContact,
  type Passing,
} from "../car/collision";
import type { GaveWay } from "../car/breakThrough";
import { impactCost } from "../car/damage";
import type { CarState } from "../car/physics";
import {
  barrierPieces,
  cutStretch,
  openingAt,
  pointOn,
  runsAlong,
  spareBoxes,
  stretchBox,
  stretchRing,
  type BarrierPiece,
  type Stretch,
} from "./barriers";
import {
  breaksAt,
  hitDamage,
  softened,
  speedKept,
  treeKind,
  yields,
  type BreakKind,
} from "./breakRules";
import { bumperHeight, createHurtTrees, type HurtTree, type TreeSite } from "./breakTrees";
import type { StreetLifeData } from "./furniture";
import { ringOf } from "./parkedCars";
import type { Standing } from "./postPose";
import { LYING, stepPost, UPRIGHT, type PointXZ, type PostState } from "./posts";
import { collectThings, type Thing } from "./things";
import { boxOutline, createParkedField, type Knock } from "./shoved";
import {
  fallAside,
  mayTouch,
  outline,
  pushedOut,
  stemPieces,
  type Aside,
  type Hull,
} from "./trunk";
import { circleOutOfBox, isOver, travelOf, type Box, type CarBox } from "../cars/collision";
import type { Wreck } from "../cars/pileup";
import type { Lying } from "../npc/simulation";

type GridItem =
  CarCollisionGrid["cells"] extends ReadonlyMap<string, readonly (infer Item)[]> ? Item : never;

export type { TreeSite };

/** A vehicle that breaks things: its motion at the hit, its mass (kg) and width (m). */
export type Hitter = Pick<CarState, "x" | "z" | "heading" | "speed" | "tyres" | "flight"> & {
  readonly mass: number;
  readonly width: number;
};

/** Furniture or a tree that fell; `name` is the one of its instance, `tree` the row of the tree. */
export interface Fallen extends Standing {
  readonly kind: BreakKind;
  readonly name?: string;
  readonly tree?: number;
  readonly height: number;
  readonly show?: Thing["show"];
  state: PostState;
  shift?: PointXZ;
  /** How a hurt tree leaned when it began to fall (REQ-076). */
  readonly lean?: PointXZ;
}

/** REQ-076: a hit that has torn the bark of a tree. */
export interface Wounded extends Pick<Break, "kind" | "point" | "speed" | "travel"> {
  readonly tree: HurtTree;
  /** The damage of this hit. */
  readonly added: number;
  /** The damage for which bark and leaves fly now; 0 while a push only gets a little stronger. */
  readonly burst: number;
  /** The height of the bumper above the ground (m). */
  readonly height: number;
}

/** What happened in one step. */
export interface Step {
  readonly moved: readonly Fallen[];
  /** The hurt trees that went on to lean (REQ-076). */
  readonly leaning: readonly HurtTree[];
  /** What touched the ground, with its turn rate (rad/s). */
  readonly landed: readonly { readonly fallen: Fallen; readonly rate: number }[];
  /** The shoved cars that moved, and their hits at walls. */
  readonly slid: readonly Wreck[];
  readonly knocks: readonly Knock[];
}

/** A felled tree that is still in the world. */
interface Felled {
  readonly fallen: Fallen;
  aside: Aside;
  /** What of the trunk lies on a street, in short pieces. */
  across: readonly Box[];
  /** The rest of these pieces: in the way of people, not of the traffic. */
  beside: readonly Lying[];
  /** The clock when it first lay on the street; undefined beside it. */
  since: number | undefined;
  /** Its foot, its middle and its top, for the view. */
  ends: readonly PointXZ[];
}

/** What stands of a fence, for people: a box without a width, and its height above the ground (m). */
export interface FenceBox extends Box {
  readonly height: number;
}

/** One break, for the picture and the sound. */
export interface Break extends GaveWay {
  readonly kind: BreakKind;
  /** Where the car touched it, and the speed into it in m/s. */
  readonly point: PointXZ;
  readonly speed: number;
  /** Unit direction the car moves in, also when it slides. */
  readonly travel: PointXZ;
  /** The torn piece of fence or hedge: its ends, its number and what stands of the whole piece. */
  readonly barrier?: {
    readonly ref: number;
    readonly from: PointXZ;
    readonly to: PointXZ;
    readonly standing: readonly Stretch[];
  };
  readonly fallen?: Fallen;
  /** The row of the parked car that was shoved, and its dent. */
  readonly parked?: number;
  readonly knock?: Knock;
}

/** Furniture falls at most this far (rad) beside the way of the car, on the side it stands on. */
const ASIDE = (25 * Math.PI) / 180;
/** A vehicle higher than this (m) in the air flies over whatever has fallen on the street. */
const FALLEN = { height: 1.5 };
/** A tree starts to turn with this share of the speed over its height (rad/s), at most so fast. */
const TREE_KICK = 1.5;
const TREE_RATE = 1.2;
const THING_KICK = 0.6;
const THING_RATE = 8;
/** Furniture slides on with this share of the hit speed; a tree only leaves the car's way. */
const SLIDE_SHARE = 0.3;
/** The branches hold the trunk of a lying tree this far off the ground (rad), and its foot (m). */
const PROPPED = (5 * Math.PI) / 180;
const TRUNK_SHARE = 0.025;
/**
 * Along one mapped line, or a fence and its hedge, only the first stretch costs health, until the car
 * was clear of it so long (s).
 */
const CLEAR_SECONDS = 1;
/**
 * A hedge or fence that was torn gives way at any speed for so long (s) and costs nothing more. Else
 * the end of the opening would stop a slow car that drives through it at an angle.
 */
const TORN_SECONDS = 3;
/**
 * A vehicle that pushes against a hedge or fence gets through after so many steps of 1/60 s in a row,
 * also from standing. In a row means at most so long (s) apart. Each step along it costs 2 % of the
 * speed, so with more steps a graze would cost more than a tenth of it.
 */
const PUSH_STEPS = 3;
const PUSH_PAUSE = 0.1;
/** A trunk or a shoved car stays on a street at least so long (s) and goes when nobody looks. */
const STREET_SECONDS = 30;
/** The trunks near the vehicle are looked up again after it has moved so far (m). */
const NEAR_WAY = 20;

/** True where the camera sees a place. */
type Sees = (x: number, z: number) => boolean;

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
    get items() {
      return new Set([...cells.values()].flat());
    },
    /** The circles of this kind that are centred on x, z. */
    circlesAt: (kind: GridItem["kind"], x: number, z: number) =>
      (cells.get(`${cell(x)},${cell(z)}`) ?? []).filter(
        (item) => item.kind === kind && "radius" in item && item.x === x && item.z === z,
      ),
    /** Adds one outline or circle and returns its obstacle; none for an outline without an area. */
    add(
      footprint: number | CollisionRing,
      x: number,
      z: number,
      kind?: "fence" | "parked",
      passing?: Passing,
    ) {
      const round = typeof footprint === "number";
      const alone = createCarCollisionGrid(
        round ? [] : [footprint],
        round ? [{ x, z, radius: footprint }] : [],
        cellSize,
        kind,
        passing,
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

/** The way furniture falls: along the travel, turned to the side on which it stands. */
function fallDirection(travel: PointXZ, offset: number, width: number): PointXZ {
  const angle = ASIDE * Math.max(-1, Math.min(1, offset / (width / 2)));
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
  /** True on a carriageway: a trunk that lies there blocks the traffic. */
  readonly onStreet?: (x: number, z: number) => boolean;
}) {
  const { street, trees, groundAt, onStreet = () => false } = options;
  const solids = editable(options.grid);
  const pieces = barrierPieces(street);
  /** What stands of each piece that was hit. */
  const standing = new Map<number, readonly Stretch[]>();
  let spare = spareBoxes(pieces);
  const stretches = new Map<
    object,
    { readonly ref: number; readonly stretch: Stretch; readonly fence: FenceBox | undefined }
  >();
  function stand(ref: number, piece: BarrierPiece, stretch: Stretch) {
    if (piece.halfWidth === undefined) return;
    // A piece and a rest have a least length (barriers.ts), so there is always an outline.
    const item = solids.add(stretchRing(piece, stretch, piece.halfWidth), 0, 0, "fence", {
      top: piece.height,
    }) as GridItem;
    const fence = piece.kind === "fence" && !piece.rail;
    const { height } = piece;
    stretches.set(item, {
      ...{ ref, stretch },
      fence: fence ? { ...stretchBox(piece, stretch), height } : undefined,
    });
  }
  pieces.forEach((piece, ref) => stand(ref, piece, [0, piece.length]));
  /** What stands of the railings of the bridges. */
  const rails = pieces.flatMap((piece, ref) => (piece.rail ? [{ piece, ref }] : []));
  const railings = () =>
    rails.flatMap(({ piece, ref }) =>
      (standing.get(ref) ?? [[0, piece.length] as const]).map((stretch) =>
        stretchBox(piece, stretch),
      ),
    );
  /**
   * CR-09: what stands of the fences less than `reach` (m) from a place, each stretch once. It asks
   * only the cells of the grid there, so a walker can call it in every step. The railings of the
   * bridges are not in it.
   */
  function fencesNear(x: number, z: number, reach: number): readonly FenceBox[] {
    const { cells, cellSize } = solids.grid;
    const cell = (value: number) => Math.floor(value / cellSize);
    const found = new Set<FenceBox>();
    for (let cx = cell(x - reach); cx <= cell(x + reach); cx++) {
      for (let cz = cell(z - reach); cz <= cell(z + reach); cz++) {
        for (const item of cells.get(`${cx},${cz}`) ?? []) {
          const fence = stretches.get(item)?.fence;
          if (fence && circleOutOfBox(x, z, reach, fence)) found.add(fence);
        }
      }
    }
    return [...found];
  }
  const things = new Map<object, Thing>();
  for (const thing of collectThings(street)) {
    const { footprint, x, z, height: top } = thing;
    const kind = typeof footprint === "number" ? undefined : "fence";
    // Each of them has a size (things.ts), so none is without an obstacle.
    things.set(solids.add(footprint, x, z, kind, { top }) as GridItem, thing);
  }
  const parked = createParkedField(street.parkedCars, solids, groundAt);
  /** REQ-098: the vehicles that the player has left. */
  const left = new Set<CarBox>();
  /** REQ-101: the bicycles that stand, by their obstacles; `left` for one in a new place. */
  const bikes = new Map<object, { readonly box: Box; readonly left: boolean }>();
  const bikeBoxes = (moved: boolean) =>
    [...bikes.values()].filter((bike) => !moved || bike.left).map(({ box }) => box);
  const treeAt = new Map(trees.map(({ x, z }, index) => [placeKey(x, z), index]));
  const hurt = createHurtTrees(trees);
  /** The torn bark that nobody has shown yet. */
  let wounds: Wounded[] = [];

  const breaks: Break[] = [];
  /** Where each parked car, by its row, and each bicycle, by its name, is in this list. */
  const knownAt = new Map<number | string, number>();
  /** What all hits on each parked car have cost it (A-259), by its row. */
  const parkedCost = new Map<number, number>();
  const falling = new Set<Fallen>();
  let felled: Felled[] = [];
  /** The trunks on a street as boxes; undefined after one of them has moved. */
  let trunks: readonly Box[] | undefined;
  /** The pieces beside the streets, for people; undefined after a trunk has moved. */
  let beside: readonly Lying[] | undefined;
  /** The felled trees of these boxes. */
  let blockers: readonly Felled[] = [];
  /** The trunks that can move, in the order of `felled`, and the vehicles for which they were found. */
  let near: { readonly hulls: readonly Hull[]; readonly felled: Felled[] } | undefined;
  /** The clock when each shoved car came to be on a street, by its row. */
  const blocking = new Map<number, number>();
  let clock = 0;
  /** When each mapped line was torn last (clock). */
  const torn = new Map<number, number>();
  /** The stretches that vehicles push against: the steps in a row, and the clock at the last one. */
  const pushes = new WeakMap<object, { steps: number; at: number }>();

  /** One more step of a push against a stretch; true when it was long enough. */
  function pushed(item: object): boolean {
    const last = pushes.get(item);
    const steps = last && clock - last.at <= PUSH_PAUSE ? last.steps + 1 : 1;
    pushes.set(item, { steps, at: clock });
    return steps >= PUSH_STEPS;
  }

  function treeOf(item: GridItem) {
    if (item.kind !== undefined || !("radius" in item)) return undefined;
    const index = treeAt.get(placeKey(item.x, item.z));
    return index === undefined ? undefined : { index, ...(trees[index] as TreeSite) };
  }

  /** REQ-076: adds a hit to the damage of a tree. Returns the tree once it has to fall. */
  function wound(
    index: number,
    hit: Pick<Wounded, "kind" | "point" | "speed" | "travel">,
    side: PointXZ,
    kmh: number,
    car: Hitter,
  ): HurtTree | undefined {
    const damage = hitDamage(hit.kind, kmh, car.mass);
    const height = bumperHeight(car.width, car.flight?.above);
    const torn = hurt.hit(
      index,
      { damage, side, travel: hit.travel, height, mass: car.mass },
      clock,
    );
    if (!torn) return undefined;
    wounds.push({ ...hit, ...torn, height });
    return torn.tree.damage === 1 ? torn.tree : undefined;
  }

  function fall(
    item: GridItem,
    car: Hitter,
    travel: PointXZ,
    speed: number,
    what: Omit<Fallen, "state" | "lying">,
  ): Fallen {
    solids.remove(item);
    bikes.delete(item);
    const { tree, height, x, z, kind, lift } = what;
    const grown = tree !== undefined;
    // How far to the left of the middle of the car it stands.
    const offset = (x - car.x) * travel[1] - (z - car.z) * travel[0];
    const after = { width: car.width, speed: speed * speedKept(kind, car.mass) };
    const way = fallAside(travel, offset, after, lift);
    const toward = grown ? way.toward : fallDirection(travel, offset, car.width);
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
    if (grown) {
      const one = { fallen, aside: way.aside, across: [], beside: [], since: undefined, ends: [] };
      felled.push(one);
      near?.felled.push(one);
    }
    return fallen;
  }

  /**
   * CR-14: the hedges that run along a fence where a car hits it. The two are torn as one line, so only
   * the first of them costs speed and health.
   */
  function hedgesAlong(fence: BarrierPiece, { point }: CrashContact) {
    if (fence.kind !== "fence" || fence.rail) return [];
    return pieces.filter((piece) => runsAlong(piece, fence, point));
  }

  function tear(item: GridItem, contact: CrashContact, car: Hitter) {
    const { ref, stretch } = stretches.get(item) as { ref: number; stretch: Stretch };
    const piece = pieces[ref] as BarrierPiece;
    const opening = openingAt(piece, stretch, contact.point, car, car.width);
    let rests = cutStretch(stretch, opening);
    const before = standing.get(ref) ?? [stretch];
    const others = before.filter(([from]) => from !== stretch[0]);
    // The first stretch keeps the box of the piece; each other one needs a spare box. Without one
    // left it could not be drawn, so the shorter rest falls too.
    const boxes = () => Math.max(1, others.length + rests.length) - before.length;
    if (boxes() > spare) rests = rests.sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, 1);
    spare -= boxes();
    const left = [...others, ...rests].sort((a, b) => a[0] - b[0]);
    solids.remove(item);
    stretches.delete(item);
    for (const rest of rests) stand(ref, piece, rest);
    standing.set(ref, left);
    // The rests that were too short to stand went with the opening.
    const from = rests.some(([start]) => start === stretch[0]) ? opening[0] : stretch[0];
    const to = rests.some(([, end]) => end === stretch[1]) ? opening[1] : stretch[1];
    return { ref, from: pointOn(piece, from), to: pointOn(piece, to), standing: left };
  }

  function move(fallen: Fallen, [dx, dz]: PointXZ) {
    const [x, z] = fallen.shift ?? [0, 0];
    fallen.shift = [x + dx, z + dz];
  }

  /** The trunks that fell on in this step or still make way, and those a vehicle may touch. */
  function nearby(moved: ReadonlySet<Fallen>, hulls: readonly Hull[]): readonly Felled[] {
    const isNear = (hull: Hull, last: Hull | undefined) =>
      last?.length === hull.length &&
      last.width === hull.width &&
      Math.hypot(hull.x - last.x, hull.z - last.z) <= NEAR_WAY;
    const last = near?.hulls ?? [];
    if (!near || !hulls.every((hull, i) => isNear(hull, last[i]))) {
      const canMove = ({ fallen, aside }: Felled) =>
        aside.room > 0 ||
        moved.has(fallen) ||
        hulls.some((hull) => mayTouch(fallen, hull, NEAR_WAY));
      near = { hulls, felled: felled.filter(canMove) };
    }
    return near.felled;
  }

  /** One step of a trunk to the side and out of each hull; true when it moved. */
  function giveWay(one: Felled, dt: number, hulls: readonly Hull[]): boolean {
    const { fallen, aside } = one;
    const way = Math.min(aside.room, aside.rate * dt);
    if (way > 0) {
      move(fallen, [aside.toward[0] * way, aside.toward[1] * way]);
      one.aside = { ...aside, room: aside.room - way };
    }
    let pushed = false;
    for (const hull of hulls) {
      const push = mayTouch(fallen, hull) ? pushedOut(fallen, hull) : undefined;
      if (!push) continue;
      move(fallen, push);
      pushed = true;
    }
    return way > 0 || pushed;
  }

  /** Looks again where a trunk lies that has moved, and since when it is on a street. */
  function track(one: Felled) {
    const before = one.across.length;
    const pieces = stemPieces(one.fallen).map((piece): Lying =>
      onStreet(piece.x, piece.z) ? piece : { ...piece, offStreet: true },
    );
    one.across = pieces.filter(({ offStreet }) => !offStreet);
    one.beside = pieces.filter(({ offStreet }) => offStreet);
    beside = undefined;
    one.since = one.across.length > 0 ? (one.since ?? clock) : undefined;
    one.ends = outline(one.fallen);
    if (before + one.across.length > 0) trunks = undefined;
  }

  /** The same for a shoved car. */
  function trackCar(row: number) {
    if (!boxOutline(parked.boxes[row] as Box).some(([x, z]) => onStreet(x, z)))
      blocking.delete(row);
    else if (!blocking.has(row)) blocking.set(row, clock);
  }

  /** True for a thing that has lain on a street long enough and that nobody sees. */
  const mayGo = (since: number, points: readonly PointXZ[], canSee: Sees) =>
    clock - since >= STREET_SECONDS && !points.some(([x, z]) => canSee(x, z));

  function onStreets(): readonly Box[] {
    if (trunks) return trunks;
    blockers = felled.filter(({ across }) => across.length > 0);
    return (trunks = blockers.flatMap(({ across }) => across));
  }

  return {
    get grid() {
      return solids.grid;
    },
    /** Adds an outline that never breaks, such as a ramp (REQ-067). */
    addSolid(ring: CollisionRing, passing: Passing) {
      solids.add(ring, 0, 0, "fence", passing);
    },
    /**
     * REQ-098: a vehicle that the player has left stands here, solid for everybody, until the result
     * runs.
     */
    standVehicle(box: CarBox): () => void {
      const item = solids.add(ringOf(box), 0, 0, "fence", { top: box.height });
      left.add(box);
      return () => {
        if (left.delete(box) && item) solids.remove(item);
      };
    },
    /**
     * REQ-101: a bicycle that stands here until the result runs, or until a vehicle hits it.
     * `moved`: the player has left it here, so the traffic and the people go round it.
     */
    standBike(box: CarBox, name: string, show: (pose: Matrix4) => void, moved = false): () => void {
      const { x, z, heading, halfWidth, height } = box;
      const item = solids.add(ringOf(box), x, z, "fence", { top: height }) as GridItem;
      things.set(item, {
        ...{ kind: "bicycle", name, x, z, height, show, footprint: ringOf(box) },
        // It falls on its side; the faces of things are from +x toward +z.
        ...{ lift: halfWidth / 2, face: -heading },
      });
      bikes.set(item, { box, left: moved });
      return () => {
        things.delete(item);
        if (bikes.delete(item)) solids.remove(item);
      };
    },
    /** What the traffic must not drive through: the trunks on a street, in short pieces. */
    trunks: onStreets,
    /** Takes the trunks off the streets that have lain there for 30 s and that nobody sees. */
    clearTrunks(canSee: Sees): Fallen[] {
      onStreets();
      const gone = blockers.filter(({ since, ends }) => mayGo(since as number, ends, canSee));
      if (gone.length === 0) return [];
      felled = felled.filter((one) => !gone.includes(one));
      trunks = near = beside = undefined;
      return gone.map(({ fallen }) => fallen);
    },
    /** Tows the shoved cars off the streets by the same rule. Returns their rows. */
    towCars(canSee: Sees): number[] {
      const gone = [...blocking]
        .filter(([row, since]) => mayGo(since, boxOutline(parked.boxes[row] as Box), canSee))
        .map(([row]) => row);
      for (const row of gone) {
        parked.tow(row);
        blocking.delete(row);
      }
      return gone;
    },
    /** REQ-098: the player drives off with a parked car. Its place is free from now on. */
    takeParked(row: number) {
      parked.tow(row);
      blocking.delete(row);
    },
    /** True for a parked car that stands whole: it does not slide, and no tank has pressed it. */
    parkedWhole(row: number): boolean {
      const car = parked.shoved.find(({ id }) => id === row);
      return parked.stands(row) && (!car || (car.body.resting && !car.press));
    },
    /** What the hits on a parked car have left of 100 (A-259); below 0 after many of them. */
    parkedHealth: (row: number): number => 100 - (parkedCost.get(row) ?? 0),
    /** Where each parked car is now, by its row in the street data. */
    parkedCars: () => parked.boxes,
    /**
     * What stops a walker: the parked cars, but not the flat and the towed ones, and the railings
     * of bridges.
     */
    standingCars: (): readonly Box[] => [
      ...parked.boxes.filter((_, index) => parked.stands(index)),
      ...left,
      ...bikeBoxes(false),
      ...railings(),
    ],
    /** What stands of the railings of the bridges. */
    railings,
    fencesNear,
    /** The parked cars that were shoved away or dented, for the picture. */
    shoved: () => parked.shoved,
    roofs: parked.roofs,
    press: (...hit: Parameters<typeof parked.press>) => parked.press(...hit),
    /** What may lie in the way: trunks, marked off the street, and shoved cars, but no flat ones. */
    lying: (): readonly Lying[] => [
      ...onStreets(),
      ...(beside ??= felled.flatMap((one) => one.beside)),
      ...left,
      ...bikeBoxes(true),
      ...parked.shoved
        .filter(({ id }) => parked.stands(id))
        .map(({ id, body }) => ({
          ...(parked.boxes[id] as Box),
          ...(!body.resting && { sliding: body }),
        })),
    ],
    /**
     * Takes a thing that the tank has rolled over out of the grid (REQ-058). Returns the row of a
     * parked car, which is flat from now on.
     */
    drop(obstacle: object): number | undefined {
      solids.remove(obstacle as GridItem);
      const row = parked.rowOf(obstacle);
      if (row !== undefined) parked.flatten(row);
      return row;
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
    /** REQ-076: every tree that was hit, with its damage. */
    get hurtTrees(): readonly HurtTree[] {
      return hurt.all;
    },
    /** True for a tree that leans (REQ-076). */
    leans: hurt.leans,
    /** The torn bark since the last call, also of a tree that the hit has felled. */
    takeWounds(): readonly Wounded[] {
      const taken = wounds;
      wounds = [];
      return taken;
    },
    /**
     * A contact of a vehicle with an obstacle of the grid. Breaks it and returns what happened, or
     * undefined when it holds: a house, a post, or a hit below the limit (A-57). A tree keeps the
     * damage of such a hit and breaks when the sum is whole (REQ-076).
     * `earlier` is the share of its speed that other obstacles left the vehicle in this step.
     */
    strike(obstacle: object, contact: CrashContact, car: Hitter, earlier = 1): Break | undefined {
      const item = obstacle as GridItem;
      const thing = things.get(item);
      const tree = thing ? undefined : treeOf(item);
      const line = stretches.get(item);
      const row = parked.rowOf(item);
      const kind =
        (row === undefined ? undefined : "parkedCar") ??
        thing?.kind ??
        (tree && treeKind(tree.height)) ??
        (line && (pieces[line.ref] as BarrierPiece).kind);
      if (!kind) return undefined;
      const speed = contact.impactSpeed;
      const kmh = (speed / earlier) * 3.6;
      const travel = travelOf(car);
      const piece = line && (pieces[line.ref] as BarrierPiece);
      const mapped = piece ? [piece, ...hedgesAlong(piece, contact)].map((one) => one.line) : [];
      const since = clock - Math.max(...mapped.map((one) => torn.get(one) ?? -Infinity));
      const rule = piece?.rail ? "railing" : kind;
      const soft = yields(rule, car.mass);
      const open = soft && since < TORN_SECONDS;
      const keep = open ? 1 : speedKept(rule, car.mass);
      const hit = { kind, point: contact.point, speed, travel, keep };
      const felled = tree && wound(tree.index, hit, contact.normal, kmh, car);
      const gives = open || breaksAt(rule, kmh, car.mass) || (soft && speed > 0 && pushed(item));
      if (tree ? !felled : !gives) return undefined;
      let impact = softened(rule, speed, car.mass);
      let done: Break;
      if (row !== undefined) {
        parkedCost.set(row, (parkedCost.get(row) ?? 0) + impactCost(speed * 3.6));
        done = { ...hit, impact, parked: row, ...parked.shove(item, row, contact, car) };
      } else if (line) {
        const barrier = tear(item, contact, car);
        if (open || since < CLEAR_SECONDS) impact = 0;
        for (const one of mapped) torn.set(one, clock);
        done = { ...hit, impact, barrier };
      } else {
        const what = thing ?? {
          kind,
          tree: (tree as { index: number }).index,
          x: (tree as TreeSite).x,
          z: (tree as TreeSite).z,
          height: (tree as TreeSite).height,
          lift: TRUNK_SHARE * (tree as TreeSite).height,
          lean: (felled as HurtTree).lean,
        };
        done = { ...hit, impact, fallen: fall(item, car, travel, speed, what) };
      }
      // Only parked cars and bicycles break more than once: the last hit stays, so the list has an
      // end (REQ-080).
      const again = kind === "bicycle" ? (thing as Thing).name : row;
      const known = again === undefined ? undefined : knownAt.get(again);
      if (again !== undefined && known === undefined) knownAt.set(again, breaks.length);
      breaks[known ?? breaks.length] = done;
      return done;
    },
    /**
     * One fixed step (60 Hz). The `vehicles` are those of the players. Each pushes a trunk and a
     * sliding car out of its way, but not while it flies over them.
     */
    step(dt: number, ...vehicles: readonly Hull[]): Step {
      const hulls = vehicles.filter((vehicle) => !isOver(vehicle, FALLEN));
      clock += dt;
      const moved = new Set<Fallen>();
      const landed: Step["landed"][number][] = [];
      for (const fallen of falling) {
        const { state, bounce } = stepPost(fallen.state, fallen.height, dt);
        fallen.state = state;
        moved.add(fallen);
        if (bounce !== undefined) landed.push({ fallen, rate: bounce });
        if (state.resting) falling.delete(fallen);
      }
      for (const one of nearby(moved, hulls)) {
        if (giveWay(one, dt, hulls)) moved.add(one.fallen);
        if (moved.has(one.fallen)) track(one);
      }
      const { slid, knocks } = parked.step(...vehicles);
      for (const { id } of slid) trackCar(id);
      return { moved: [...moved], leaning: hurt.step(dt), landed, slid, knocks };
    },
    /** Everything broken so far, in order; a parked car and a bicycle once, with the last hit. */
    breaks: breaks as readonly Break[],
  };
}

export type Breakables = ReturnType<typeof createBreakables>;
