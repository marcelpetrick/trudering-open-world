// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: the points of a menu vehicle as the traffic draws it (menuCars.ts). The numbers of the
 * points say what the shader does with them; src/car/streetModels.ts makes them from the models.
 */
import { BufferAttribute, BufferGeometry, type MeshPhysicalMaterial } from "three";

/** What a point is made of. The numbers are in the shader too. */
export const KIND = {
  plain: 0,
  paint: 1,
  glass: 2,
  headlamp: 3,
  taillamp: 4,
  driver: 5,
  /** The dark ground under the vehicle. */
  shade: 6,
} as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** What moves or comes off: 0 is the body. The wheels and the bumpers are in the order of CarDamage. */
export const PIECES = { wheel: 1, bumper: 5 } as const;

/** What a hit has broken, as bits of one number: four lamps, four wheels, the glass, two bumpers. */
export const BROKEN = { lamp: 0, wheel: 4, glass: 8, bumper: 9 } as const;

export interface Look {
  readonly kind: Kind;
  readonly piece: number;
  /** Linear red, green and blue. Paint takes the colour of the car. */
  readonly colour: readonly [number, number, number];
  readonly roughness: number;
  readonly metalness: number;
}

/**
 * One type of vehicle at its two levels of detail. The forms bring their material (menuMaterial.ts), so
 * that its shader is not in the code of the start (REQ-073).
 */
export interface MenuForms {
  readonly near: BufferGeometry;
  readonly far: BufferGeometry;
  readonly material: (near: boolean) => MeshPhysicalMaterial;
}

interface Corners {
  readonly positions: readonly number[];
  readonly normals: readonly number[];
  readonly looks: readonly number[];
  readonly index: readonly number[];
}

/** A mesh of these corners; each `looks` is a place in the `table`. */
export function menuGeometry(corners: Corners, table: readonly Look[]): BufferGeometry {
  const { positions, normals, looks, index } = corners;
  const count = looks.length;
  const [tint, look] = [new Float32Array(3 * count), new Uint8Array(4 * count)];
  looks.forEach((at, i) => {
    const { kind, piece, colour, roughness, metalness } = table[at] as Look;
    tint.set(colour, 3 * i);
    look.set([kind, piece, Math.round(255 * roughness), Math.round(255 * metalness)], 4 * i);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute("tint", new BufferAttribute(tint, 3));
  geometry.setAttribute("look", new BufferAttribute(look, 4));
  geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  return geometry;
}
