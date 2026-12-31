// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: things in squares on the ground, so that who asks what is near a place does not look at all
 * of them. Pure.
 */
import { cellKey } from "../worldPositions";

export interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface Cells<T> {
  add(item: T, spot: Spot): void;
  /** Takes it out again; `spot` is where it was added. */
  remove(item: T, spot: Spot): void;
  /** All that are at most `reach` (m) from a place, in no order. */
  near(spot: Spot, reach: number): T[];
}

/** `size` is the edge of a square (m): about as long as most of the questions reach. */
export function createCells<T>(size: number): Cells<T> {
  const cells = new Map<number, { readonly item: T; readonly x: number; readonly z: number }[]>();
  const at = (value: number) => Math.floor(value / size);
  const keyOf = ({ x, z }: Spot) => cellKey(at(x), at(z));
  return {
    add(item, spot) {
      const entry = { item, x: spot.x, z: spot.z };
      const cell = cells.get(keyOf(spot));
      if (cell) cell.push(entry);
      else cells.set(keyOf(spot), [entry]);
    },
    remove(item, spot) {
      const rest = (cells.get(keyOf(spot)) ?? []).filter((entry) => entry.item !== item);
      cells.set(keyOf(spot), rest);
    },
    near({ x, z }, reach) {
      const found: T[] = [];
      const most = reach * reach;
      for (let i = at(x - reach); i <= at(x + reach); i++)
        for (let j = at(z - reach); j <= at(z + reach); j++)
          for (const entry of cells.get(cellKey(i, j)) ?? [])
            if ((entry.x - x) ** 2 + (entry.z - z) ** 2 <= most) found.push(entry.item);
      return found;
    },
  };
}
