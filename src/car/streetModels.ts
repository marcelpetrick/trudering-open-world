// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: makes the red car, the buggy and the school bus of the traffic out of the very models of the
 * menu, so that they look the same. All parts of a model become one mesh, with fewer triangles for a
 * look from near and very few for one from afar. It is work for idle turns after the first picture.
 */
import {
  Color,
  Mesh,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { ALL_SHAPES, BUGGY, BUS, RED_CAR, type CarShape } from "../cars/carShapes";
import { KIND, PIECES, menuGeometry, type Kind, type Look, type MenuForms } from "../cars/menuForm";
import { createMenuMaterial } from "../cars/menuMaterial";
import { joined, reduce, shaded, type Form } from "../cars/simplify";
import type { Steps } from "../guard/steps";
import type { VehicleModel } from "./vehicleModel";

interface Recipe {
  /** The most triangles from near and from afar, without the ground. */
  readonly near: number;
  readonly far: number;
  /**
   * From afar the windows are dark, so what is behind them goes: these parts, and what is nearer to
   * the middle than this (m): to the side, and between these heights and these ends.
   */
  readonly inside?: {
    readonly side: number;
    readonly heights: readonly [number, number];
    readonly ends: readonly [number, number];
  };
}

export const RECIPES: Readonly<Record<number, Recipe>> = {
  [RED_CAR]: {
    ...{ near: 14_000, far: 1450 },
    inside: { side: 0.68, heights: [0.35, 1.38], ends: [-1.85, 0.85] },
  },
  [BUGGY]: { near: 14_000, far: 1450 },
  [BUS]: {
    ...{ near: 14_000, far: 1950 },
    inside: { side: 1.2, heights: [0.4, 2.9], ends: [-4.8, 4.8] },
  },
};

/** These are small, and they stay longer than other things as small. */
const SMALL_WEIGHT = 60;
const SMALL = ["headlight", "lenses", "taillight", "number plate"];
/** The parts that shine, by the names of their meshes (src/night/vehicles.ts reads them too). */
const LAMPS: Readonly<Record<string, Kind>> = {
  headlight: KIND.headlamp,
  lenses: KIND.headlamp,
  taillight: KIND.taillamp,
};
/** The wheels in the order of CarDamage: front left, front right, rear left, rear right. */
const WHEELS = ["wheel-front-left", "wheel-front-right", "wheel-rear-left", "wheel-rear-right"];
/** The front one and the rear one of the red car, with all that hangs on them. */
const BUMPERS = ["frontBumper", "rearBumper"];
const DRIVER = "driver";

/** The names of a part and of all that it hangs on. */
function namesOf(part: Object3D): string[] {
  const names: string[] = [];
  for (let at: Object3D | null = part; at; at = at.parent) names.push(at.name);
  return names;
}

function kindOf(part: Mesh, names: readonly string[]): Kind {
  const material = part.material as MeshStandardMaterial;
  if (names.includes(DRIVER)) return KIND.driver;
  if (material.transparent) return KIND.glass;
  return LAMPS[part.name] ?? ("clearcoat" in material ? KIND.paint : KIND.plain);
}

/** The number of what moves or comes off with this part: 0 for the body. */
function pieceOf(part: Mesh, names: readonly string[]): number {
  const wheel = WHEELS.findIndex((name) => names.includes(name));
  if (wheel >= 0) return PIECES.wheel + wheel;
  const beside = (part.parent as Object3D).children.map(({ name }) => name);
  const bumper = BUMPERS.findIndex((name) => beside.includes(name));
  return bumper >= 0 ? PIECES.bumper + bumper : 0;
}

/** The corners of a model with their looks, each as a place in the table. */
interface Corners {
  readonly table: Look[];
  /** How much each look of the table counts when points go. */
  readonly weights: number[];
  readonly points: number[];
  readonly looks: number[];
}

/** Adds what one mesh of a model shows. */
function addPart(part: Mesh, { table, weights, points, looks }: Corners) {
  const { geometry } = part;
  const material = part.material as MeshStandardMaterial;
  const names = namesOf(part);
  const [kind, piece] = [kindOf(part, names), pieceOf(part, names)];
  const { roughness, metalness } = material;
  const place = geometry.getAttribute("position");
  const colours = geometry.getAttribute("color") as BufferAttribute | undefined;
  const { index } = geometry;
  const [point, colour] = [new Vector3(), new Color()];
  const known = new Map<string, number>();
  const count = index ? index.count : place.count;
  for (let i = 0; i < count; i++) {
    const corner = index ? index.getX(i) : i;
    points.push(
      ...point.fromBufferAttribute(place, corner).applyMatrix4(part.matrixWorld).toArray(),
    );
    colour.copy(material.color);
    if (colours) colour.fromBufferAttribute(colours, corner);
    const key = colour.getHexString();
    let look = known.get(key);
    if (look === undefined) {
      const { r, g, b } = colour;
      look = table.push({ kind, piece, colour: [r, g, b], roughness, metalness }) - 1;
      weights.push(SMALL.includes(part.name) ? SMALL_WEIGHT : 1);
      known.set(key, look);
    }
    looks.push(look);
  }
}

/** All visible parts of the model, one after the other. */
function* cornersOf(root: Object3D): Steps<Corners> {
  const corners: Corners = { table: [], weights: [], points: [], looks: [] };
  const parts: Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverseVisible((part) => {
    if (part instanceof Mesh) parts.push(part as Mesh);
  });
  for (const part of parts) {
    addPart(part, corners);
    yield;
  }
  return corners;
}

/** The form without what the dark windows hide from afar. */
function outside(form: Form, table: readonly Look[], { inside }: Recipe): Form {
  if (!inside) return form;
  const { points, looks, triangles } = form;
  const { side, heights, ends } = inside;
  const within = (value: number, [low, high]: readonly [number, number]) =>
    value > low && value < high;
  const hidden = (point: number) => {
    const [x, y, z] = points.slice(3 * point, 3 * point + 3) as [number, number, number];
    const { kind, piece } = table[looks[point] as number] as Look;
    if (kind === KIND.driver) return true;
    // The wheels turn, so all of a wheel is seen.
    return (
      kind === KIND.plain &&
      piece === 0 &&
      Math.abs(x) < side &&
      within(y, heights) &&
      within(z, ends)
    );
  };
  const left: number[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const corners = triangles.slice(i, i + 3);
    if (!corners.every(hidden)) left.push(...corners);
  }
  return { points, looks, triangles: left };
}

/** The ground under the vehicle; the shader makes its edge soft. */
const SHADE: Look = {
  ...{ kind: KIND.shade, piece: 0, colour: [0.004, 0.004, 0.005], roughness: 1, metalness: 0 },
};
const SHADE_HEIGHT = 0.02;

function* geometryOf(
  form: Form,
  table: readonly Look[],
  { width, length }: CarShape,
): Steps<BufferGeometry> {
  const { positions, normals, looks, index } = yield* shaded(form);
  const first = looks.length;
  for (const [x, z] of [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ] as const) {
    positions.push((x * width) / 2, SHADE_HEIGHT, (z * length) / 2);
    normals.push(0, 1, 0);
    looks.push(table.length);
  }
  index.push(...[0, 1, 2, 0, 2, 3].map((corner) => first + corner));
  return menuGeometry({ positions, normals, looks, index }, [...table, SHADE]);
}

/** The forms for the traffic of a model as new. The model may go afterwards. */
export function* bakeStreetModel(
  type: number,
  model: Pick<VehicleModel, "root" | "place">,
): Steps<MenuForms> {
  const recipe = RECIPES[type] as Recipe;
  const shape = ALL_SHAPES[type] as CarShape;
  // The springs and the wheels take their places.
  model.place({ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 }, () => 0, 0);
  const { table, weights, points, looks } = yield* cornersOf(model.root);
  const whole = yield* joined(points, looks);
  const weightOf = (look: number) => weights[look] as number;
  const near = yield* reduce(whole, recipe.near, weightOf);
  const far = yield* reduce(outside(near, table, recipe), recipe.far, weightOf);
  return {
    near: yield* geometryOf(near, table, shape),
    far: yield* geometryOf(far, table, shape),
    material: createMenuMaterial,
  };
}
