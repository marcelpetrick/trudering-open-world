// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferGeometry, Float32BufferAttribute, Mesh } from "three";
import { prepareFacadeGeometry } from "../../../src/look/facadeGeometry";
import type { Door, HouseStyles } from "../../../src/look/houseStyle";
import { fakeCanvas, fakeContext } from "../street/fakeCanvas";

/** A canvas for the speech bubbles; each character is 20 pixels wide. */
export function speechCanvas() {
  const context = {
    ...fakeContext(),
    measureText: (text: string) => ({ width: text.length * 20 }),
  };
  return { ...fakeCanvas(), getContext: () => context };
}

export interface HouseShape {
  readonly door: Door | null;
  readonly garage?: boolean;
  readonly storeys?: number;
  readonly height?: number;
  readonly finish?: "plaster" | "concrete";
  readonly details?: number;
  /** The outline, with the house on the right of each edge seen from above (x east, z south). */
  readonly ring?: readonly (readonly [number, number])[];
  readonly id?: number;
}

/** Ten metres wide and eight deep behind its front wall (wall 0) at z = 0. */
const BOX: NonNullable<HouseShape["ring"]> = [
  [0, 0],
  [10, 0],
  [10, -8],
  [0, -8],
];

/** The wall mesh of one house as the look leaves it: flat triangles with the facade layout. */
export function houseMesh(shape: HouseShape): Mesh {
  const { ring = BOX, height = 6.5, id = 7, garage = false, storeys = 2 } = shape;
  const base = 100;
  const [position, uv, building, wall, index]: number[][] = [[], [], [], [], []] as const as never;
  ring.forEach(([ax, az], number) => {
    const [bx, bz] = ring[(number + 1) % ring.length] as readonly [number, number];
    const length = Math.hypot(bx - ax, bz - az);
    const first = number * 4;
    position?.push(ax, base, az, bx, base, bz, bx, base + height, bz, ax, base + height, az);
    uv?.push(0, 0, length, 0, length, height, 0, height);
    building?.push(id, id, id, id);
    wall?.push(number, number, number, number);
    index?.push(first, first + 1, first + 2, first, first + 2, first + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setIndex(index ?? []);
  geometry.setAttribute("position", new Float32BufferAttribute(position ?? [], 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv ?? [], 2));
  geometry.setAttribute("_building", new Float32BufferAttribute(building ?? [], 1));
  geometry.setAttribute("_wall", new Float32BufferAttribute(wall ?? [], 1));
  const mesh = new Mesh(geometry);
  const styles: HouseStyles = {
    [id]: [
      shape.finish ?? "plaster",
      "#f0ede5",
      "roof_tiles",
      storeys,
      shape.details ?? 0,
      garage,
      shape.door,
    ],
  };
  prepareFacadeGeometry(mesh, styles);
  mesh.geometry = geometry.toNonIndexed();
  return mesh;
}
