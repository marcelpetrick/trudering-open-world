// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: the lamps of the player's vehicle: where they are on each kind, and when they shine. */
import {
  Box3,
  Vector3,
  type BufferAttribute,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { panelState, type DamageState } from "../car/damage";
import type { VehicleId } from "../car/spec";
import type { TakenType } from "../car/taken";
import { CAR_DESIGNS, type CarDesign, type LampDesign } from "../cars/carDesigns";
import { CAR_SHAPES, POLICE_VARIANT } from "../cars/carShapes";

type Spot = readonly [aside: number, high: number, ahead: number];

interface Lamps {
  /** The left lamp in front and behind, in the frame of the vehicle (m); the right one mirrors it. */
  readonly front: Spot;
  readonly rear: Spot;
  /** Strength of the light on the street as a share of the red car, and how wide it opens. */
  readonly power: number;
  readonly wide: number;
  /** A dent moves the glass, as it is in the shell of the model (src/car/model.ts). */
  readonly dents?: true;
}

export const LAMPS_OF: Readonly<Record<VehicleId, Lamps>> = {
  hatchback: { front: [0.6, 0.66, 2], rear: [0.6, 0.7, -2], power: 1, wide: 0.42, dents: true },
  buggy: { front: [0.2, 0.71, 1.6], rear: [0.36, 0.79, -1.76], power: 1.1, wide: 0.5, dents: true },
  tank: { front: [1.2, 1.32, 3.41], rear: [1.45, 1.5, -3.63], power: 1, wide: 0.42 },
  bus: {
    front: [0.83, 0.82, 4.98],
    rear: [0.9, 0.835, -4.97],
    power: 1.15,
    wide: 0.46,
    dents: true,
  },
  bicycle: { front: [0, 0.625, 0.44], rear: [0, 0.548, -0.72], power: 0.45, wide: 0.3 },
};

const middleOf = ({ low, high }: LampDesign) => (low[0] + high[0]) / 2;
/** The lamps of each car of the street shine as those of the red car. */
const DRAWN_LAMPS: readonly Lamps[] = CAR_SHAPES.map(({ width, length }, variant) => {
  const { headlamp, taillamp } = CAR_DESIGNS[variant] as CarDesign;
  const aside = 0.5 * width - 0.26;
  // The tail lamps of the vans are narrow and stand at the corners.
  const corner = taillamp.to < 4 ? 0.5 * width - 0.1 : aside;
  const { power, wide } = LAMPS_OF.hatchback;
  return {
    front: [aside, middleOf(headlamp), 0.5 * length - 0.06],
    rear: [corner, middleOf(taillamp), 0.03 - 0.5 * length],
    ...{ power, wide },
  };
});
/** By the place in ALL_SHAPES: from RED_CAR on they are the vehicles of the menu (REQ-103). */
export const STREET_LAMPS: readonly Lamps[] = [
  ...DRAWN_LAMPS,
  ...[LAMPS_OF.hatchback, LAMPS_OF.buggy, LAMPS_OF.bus],
];

/** A vehicle of the menu, or the type of a car that the player has taken (REQ-098). */
export type LampsId = VehicleId | TakenType;
export function lampsOf(id: LampsId): Lamps {
  if (id === "police") return STREET_LAMPS[POLICE_VARIANT] as Lamps;
  return typeof id === "number" ? (STREET_LAMPS[id] as Lamps) : LAMPS_OF[id];
}

/** The dipped light falls a little: so far (m) down on each metre. */
const DIP = 0.012;
/** Strengths of the glass: lit in front, behind, behind while braking, and dark. */
const GLASS = { front: 2.6, rear: 1.4, brake: 4, dark: 0.02 } as const;
const FRONTS = ["headlight", "lenses"];
/**
 * What moves with the body, in the frame of the vehicle. The bicycle has no glass of its own, and the
 * springs of a taken car are in its shader (src/car/taken.ts).
 */
const BODIES = [...FRONTS, "fittings", "lamps"];
/** The blue lights on the roof of a police car, also in src/police/model.ts. */
export const BLUE_LIGHT = "blue light";

/** The front is badly damaged: its bumper hangs or is gone, or the vehicle is a wreck. */
export const frontBroken = ({ health, wear }: DamageState): boolean =>
  health <= 0 || ["loose", "torn-off"].includes(panelState(wear?.panels.frontBumper));

export interface Drive {
  readonly driven: boolean;
  readonly broken: boolean;
  readonly braking: boolean;
}

/** The lamps where the design has them: both, the left one first, or the one of a bicycle. */
const asBuilt = ([x, y, z]: Spot): readonly Spot[] =>
  x === 0
    ? [[x, y, z]]
    : [
        [x, y, z],
        [-x, y, z],
      ];
/** The buggy has lamps on its roof in the same glass: they are higher than this above the others (m). */
const SAME_HEIGHT = 0.3;

/**
 * The lamps in the middle of their glass, wherever dents have moved it. A dent moves it aside but not
 * up or down, and never one lamp across the other, so the widest gap from side to side is between them.
 */
function inGlass(glass: Mesh, high: number): readonly Spot[] {
  const { array } = glass.geometry.getAttribute("position");
  const corners: Vector3[] = [];
  for (let i = 0; i < array.length; i += 3) {
    const corner = new Vector3().fromArray(array, i);
    if (Math.abs(corner.y - high) < SAME_HEIGHT) corners.push(corner);
  }
  corners.sort((a, b) => b.x - a.x);
  const gapAfter = (i: number) => (corners[i] as Vector3).x - (corners[i + 1] as Vector3).x;
  let last = 0;
  for (let i = 1; i < corners.length - 1; i++) if (gapAfter(i) > gapAfter(last)) last = i;
  return [corners.slice(0, last + 1), corners.slice(last + 1)].map((lamp) => {
    const { x, y, z } = new Box3().setFromPoints(lamp).getCenter(new Vector3());
    return [x, y, z];
  });
}

/** The same, read again only after a dent or a repair: each gives the corners a new version. */
function glassReader() {
  const read = new WeakMap<Mesh, { readonly version: number; readonly spots: readonly Spot[] }>();
  return (glass: Mesh, spot: Spot): readonly Spot[] => {
    const { version } = glass.geometry.getAttribute("position") as BufferAttribute;
    const known = read.get(glass);
    if (known?.version === version) return known.spots;
    const spots = inGlass(glass, spot[1]);
    read.set(glass, { version, spots });
    return spots;
  };
}

interface Parts {
  readonly body: Object3D | undefined;
  readonly front: Mesh | undefined;
  readonly rear: Mesh | undefined;
  /** The headlamps in the paint of a taken car (src/cars/carMaterial.ts): 1 as its driver has them. */
  readonly painted: { value: number } | undefined;
  readonly blue: readonly Object3D[];
}

export function playerLamps() {
  const known = new WeakMap<Object3D, Parts>();
  const inTheGlass = glassReader();
  /** The glass as the day has it; it comes back after the picture. */
  const before: [MeshStandardMaterial, number][] = [];
  /** The paint of the taken cars in this picture; with two players there can be two. */
  const painted: NonNullable<Parts["painted"]>[] = [];

  function partsOf(root: Object3D): Parts {
    const parts = known.get(root);
    if (parts) return parts;
    const find = (names: readonly string[]) =>
      names.map((name) => root.getObjectByName(name)).find((part) => part !== undefined);
    const glass = (names: readonly string[]) => find(names) as Mesh | undefined;
    const paint = glass(["NPC wreck"])?.material as MeshStandardMaterial | undefined;
    const found: Parts = {
      ...{ body: find(BODIES), front: glass(FRONTS), rear: glass(["taillight"]) },
      // A repair gives a taken car a new mesh, but the material stays.
      painted: paint?.userData.headlamps as Parts["painted"],
      blue: root.getObjectsByProperty("name", BLUE_LIGHT),
    };
    known.set(root, found);
    return found;
  }

  function shine(glass: Mesh | undefined, strength: number) {
    if (!glass) return;
    const material = glass.material as MeshStandardMaterial;
    before.push([material, material.emissiveIntensity]);
    material.emissiveIntensity = strength;
  }
  function darken(root: Object3D) {
    const { front, rear } = partsOf(root);
    shine(front, GLASS.dark);
    shine(rear, GLASS.dark);
  }

  return {
    /** Dark glass, for a vehicle that the player has left. That of the traffic knows its driver. */
    darken,
    /** Lights the glass, and says where the light comes from; undefined for a parked vehicle. */
    show: (root: Object3D, id: LampsId, { driven, broken, braking }: Drive) => {
      const { body, front, rear, blue, ...parts } = partsOf(root);
      if (!driven || !body) {
        darken(root);
        return undefined;
      }
      shine(front, broken ? GLASS.dark : GLASS.front);
      shine(rear, braking ? GLASS.brake : GLASS.rear);
      if (parts.painted) {
        painted.push(parts.painted);
        parts.painted.value = broken ? 0 : 1;
      }
      body.updateWorldMatrix(true, false);
      const { front: ahead, rear: behind, power, wide, dents } = lampsOf(id);
      // Each vehicle that a dent changes has glass of its own.
      const spotsOf = (glass: Mesh | undefined, spot: Spot) =>
        dents ? inTheGlass(glass as Mesh, spot) : asBuilt(spot);
      const inWorld = (spots: readonly Spot[]) =>
        spots.map((spot) => new Vector3(...spot).applyMatrix4(body.matrixWorld));
      const lamps = inWorld(spotsOf(front, ahead));
      const [left, right = left] = lamps as [Vector3, Vector3?];
      return {
        at: left.clone().lerp(right, 0.5),
        ahead: new Vector3(0, -DIP, 1).transformDirection(body.matrixWorld),
        ...{ power, wide },
        fronts: broken ? [] : lamps,
        rears: inWorld(spotsOf(rear, behind)),
        blue,
      };
    },
    rest: () => {
      for (const [glass, strength] of before.splice(0).reverse())
        glass.emissiveIntensity = strength;
      for (const paint of painted.splice(0)) paint.value = 1;
    },
  };
}
export type PlayerLamps = NonNullable<ReturnType<ReturnType<typeof playerLamps>["show"]>>;
