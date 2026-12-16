// SPDX-License-Identifier: GPL-3.0-or-later

export const FACADE_PALETTE = [0xe9e3d6, 0xd7bda4, 0xe2caaf, 0xddd8cd, 0xcfbfae, 0xe7d1b3] as const;
export const STOREY_HEIGHT = 3;
export const MIN_WINDOW_HEIGHT = 3.5;
const TARGET_BAY_WIDTH = 3;

/** Pick one sRGB plaster colour from a building ID or legacy XZ anchor. */
export function facadeColor(x: number, z: number): number {
  const hash = (Math.imul(Math.round(x), 73856089) ^ Math.imul(Math.round(z), 19349663)) >>> 0;
  // The unsigned hash modulo the palette length always addresses an entry.
  return FACADE_PALETTE[hash % FACADE_PALETTE.length] as number;
}

/** Fit symmetric bays where possible and leave partial top storeys blank. */
export function windowGrid(wallWidth: number, buildingHeight: number) {
  if (wallWidth <= 0) return { bayCount: 0, bayWidth: 0, storeyCount: 0 };
  const closest = Math.max(1, Math.round(wallWidth / TARGET_BAY_WIDTH));
  const min = Math.ceil(wallWidth / 3.5);
  const max = Math.floor(wallWidth / 2.5);
  const bayCount = min <= max ? Math.min(max, Math.max(min, closest)) : closest;
  const storeyCount =
    buildingHeight >= MIN_WINDOW_HEIGHT ? Math.floor(buildingHeight / STOREY_HEIGHT) : 0;
  return { bayCount, bayWidth: wallWidth / bayCount, storeyCount };
}
