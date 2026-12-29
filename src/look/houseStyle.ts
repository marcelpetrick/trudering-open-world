// SPDX-License-Identifier: GPL-3.0-or-later

export const WALL_MATERIALS = { plaster: 0, brick: 1, clinker: 2, wood: 3, concrete: 4 } as const;
export const ROOF_MATERIALS = { roof_tiles: 0, slate: 1, metal: 2 } as const;

/** The facade details of a house, added up: shutters or balconies, and whether it is public. */
export const SHUTTERS = 1;
export const BALCONIES = 2;
/** A school, a shop, an office or a hall: nobody lives there (REQ-075). houseRules.ts sets it. */
export const PUBLIC_USE = 4;

export type Door = readonly [wall: number, along: number, width: number, height: number];

type HouseStyle = readonly [
  material: keyof typeof WALL_MATERIALS,
  colour: string,
  roof: keyof typeof ROOF_MATERIALS,
  storeys: number,
  details: number,
  garage: boolean,
  door: Door | null,
];

export type HouseStyles = Readonly<Record<string, HouseStyle>>;
