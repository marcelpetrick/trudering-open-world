// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: the lamps of the player's vehicle: where they are on each kind, and when they shine. */
import { Mesh, Vector3, type MeshStandardMaterial, type Object3D } from "three";
import { panelState, type DamageState } from "../car/damage";
import type { VehicleId } from "../car/spec";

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

/** The dipped light falls a little: so far (m) down on each metre. */
const DIP = 0.012;
/** Strengths of the glass: lit in front, behind, behind while braking, and dark. */
const GLASS = { front: 2.6, rear: 1.4, brake: 4, dark: 0.02 } as const;
const FRONTS = ["headlight", "lenses"];
/** A mesh that moves with the body, in the frame of the vehicle. The bicycle has no glass of its own. */
const BODIES = [...FRONTS, "fittings"];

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
}

export function playerLamps() {
  const known = new WeakMap<Object3D, Parts>();
  /** The glass as the day has it; it comes back after the picture. */
  const before: [MeshStandardMaterial, number][] = [];

  function partsOf(root: Object3D): Parts {
    const parts = known.get(root);
    if (parts) return parts;
    const find = (names: readonly string[]) =>
      names.map((name) => root.getObjectByName(name)).find((part) => part instanceof Mesh);
    const glass = (names: readonly string[]) =>
      (find(names) as Mesh | undefined)?.material as MeshStandardMaterial | undefined;
    const found = { body: find(BODIES), front: glass(FRONTS), rear: glass(["taillight"]) };
    known.set(root, found);
    return found;
  }

  function shine(glass: MeshStandardMaterial | undefined, strength: number) {
    if (!glass) return;
    before.push([glass, glass.emissiveIntensity]);
    glass.emissiveIntensity = strength;
  }

  return {
    /** Lights the glass, and says where the light comes from; undefined for a parked vehicle. */
    show: (root: Object3D, id: VehicleId, { driven, broken, braking }: Drive) => {
      const { body, front, rear } = partsOf(root);
      shine(front, driven && !broken ? GLASS.front : GLASS.dark);
      shine(rear, driven ? (braking ? GLASS.brake : GLASS.rear) : GLASS.dark);
      if (!driven || !body) return undefined;
      body.updateWorldMatrix(true, false);
      const { front: ahead, rear: behind, power, wide } = LAMPS_OF[id];
      const at = (x: number, y: number, z: number) =>
        new Vector3(x, y, z).applyMatrix4(body.matrixWorld);
      const both = ([x, y, z]: Spot) => (x === 0 ? [at(x, y, z)] : [at(x, y, z), at(-x, y, z)]);
      return {
        at: at(0, ahead[1], ahead[2]),
        ahead: new Vector3(0, -DIP, 1).transformDirection(body.matrixWorld),
        ...{ power, wide },
        fronts: broken ? [] : both(ahead),
        rears: both(behind),
      };
    },
    rest: () => {
      for (const [glass, strength] of before.splice(0).reverse())
        glass.emissiveIntensity = strength;
    },
  };
}
export type PlayerLamps = NonNullable<ReturnType<ReturnType<typeof playerLamps>["show"]>>;
