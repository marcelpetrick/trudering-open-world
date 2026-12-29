// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: the lamps of the player's vehicle: where they are on each kind, and when they shine. */
import { Mesh, Vector3, type MeshStandardMaterial, type Object3D } from "three";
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
}

export const LAMPS_OF: Readonly<Record<VehicleId, Lamps>> = {
  hatchback: { front: [0.6, 0.66, 2], rear: [0.6, 0.7, -2], power: 1, wide: 0.42 },
  buggy: { front: [0.2, 0.71, 1.6], rear: [0.36, 0.79, -1.76], power: 1.1, wide: 0.5 },
  tank: { front: [1.2, 1.32, 3.41], rear: [1.45, 1.5, -3.63], power: 1, wide: 0.42 },
  bus: { front: [0.83, 0.82, 4.98], rear: [0.9, 0.835, -4.97], power: 1.15, wide: 0.46 },
  bicycle: { front: [0, 0.625, 0.44], rear: [0, 0.548, -0.72], power: 0.45, wide: 0.3 },
};

const middleOf = ({ low, high }: LampDesign) => (low[0] + high[0]) / 2;
/** The lamps of each car of the street, by its place in CAR_SHAPES. They shine as those of the red car. */
export const STREET_LAMPS: readonly Lamps[] = CAR_SHAPES.map(({ width, length }, variant) => {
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

interface Parts {
  readonly body: Object3D | undefined;
  readonly front: MeshStandardMaterial | undefined;
  readonly rear: MeshStandardMaterial | undefined;
  /** The headlamps in the paint of a taken car (src/cars/carMaterial.ts): 1 as its driver has them. */
  readonly painted: { value: number } | undefined;
  readonly blue: readonly Object3D[];
}

export function playerLamps() {
  const known = new WeakMap<Object3D, Parts>();
  /** The glass as the day has it; it comes back after the picture. */
  const before: [MeshStandardMaterial, number][] = [];
  let painted: Parts["painted"];

  function partsOf(root: Object3D): Parts {
    const parts = known.get(root);
    if (parts) return parts;
    const find = (names: readonly string[]) =>
      names.map((name) => root.getObjectByName(name)).find((part) => part !== undefined);
    const glass = (names: readonly string[]) =>
      (find(names) as Mesh | undefined)?.material as MeshStandardMaterial | undefined;
    const found: Parts = {
      ...{ body: find(BODIES), front: glass(FRONTS), rear: glass(["taillight"]) },
      // A repair gives a taken car a new mesh, but the material stays.
      painted: glass(["NPC wreck"])?.userData.headlamps as Parts["painted"],
      blue: root.getObjectsByProperty("name", BLUE_LIGHT),
    };
    known.set(root, found);
    return found;
  }

  function shine(glass: MeshStandardMaterial | undefined, strength: number) {
    if (!glass) return;
    before.push([glass, glass.emissiveIntensity]);
    glass.emissiveIntensity = strength;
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
      painted = parts.painted;
      if (painted) painted.value = broken ? 0 : 1;
      body.updateWorldMatrix(true, false);
      const { front: ahead, rear: behind, power, wide } = lampsOf(id);
      const at = (x: number, y: number, z: number) =>
        new Vector3(x, y, z).applyMatrix4(body.matrixWorld);
      const both = ([x, y, z]: Spot) => (x === 0 ? [at(x, y, z)] : [at(x, y, z), at(-x, y, z)]);
      return {
        at: at(0, ahead[1], ahead[2]),
        ahead: new Vector3(0, -DIP, 1).transformDirection(body.matrixWorld),
        ...{ power, wide },
        fronts: broken ? [] : both(ahead),
        rears: both(behind),
        blue,
      };
    },
    rest: () => {
      for (const [glass, strength] of before.splice(0).reverse())
        glass.emissiveIntensity = strength;
      if (painted) painted.value = 1;
      painted = undefined;
    },
  };
}
export type PlayerLamps = NonNullable<ReturnType<ReturnType<typeof playerLamps>["show"]>>;
