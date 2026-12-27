// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: the forest grid of pipeline/wildlife.py. In each of its places a whole wild animal has forest
 * ground, far from streets, houses, fences and hedges. Trunks are not in it: they can fall, so the
 * collider has them.
 */
export interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface Places {
  /** An animal may stand here. */
  readonly has: (x: number, z: number) => boolean;
  readonly count: number;
  /** The middle of a place, by its number from 0 on. */
  readonly at: (index: number) => Spot;
}

/** The magic word, the columns, the rows, the north-west corner (m) and the edge of a cell (m). */
const HEADER = 14;
const MAGIC = "WLD1";

/** Reads the unpacked wildlife.bin.gz. */
export function parsePlaces(bytes: ArrayBuffer): Places {
  const need = (good: boolean, part: string) => {
    if (!good) throw new Error(`Wildlife: bad ${part}`);
  };
  const magic = new TextDecoder().decode(bytes.slice(0, MAGIC.length));
  need(bytes.byteLength >= HEADER && magic === MAGIC, "header");
  const view = new DataView(bytes);
  const [columns, rows, cell] = [4, 6, 12].map((at) => view.getUint16(at, true)) as [
    number,
    number,
    number,
  ];
  const [west, north] = [view.getInt16(8, true), view.getInt16(10, true)];
  const cells = columns * rows;
  const bits = new Uint8Array(bytes, HEADER);
  need(cell > 0 && bits.length === Math.ceil(cells / 8), "size");
  const isSet = (index: number) => ((bits[index >> 3] as number) & (1 << (index & 7))) !== 0;
  const found: number[] = [];
  for (let index = 0; index < cells; index++) if (isSet(index)) found.push(index);
  need(found.length > 0, "wood");
  return {
    has(x, z) {
      const column = Math.floor((x - west) / cell);
      const row = Math.floor((z - north) / cell);
      const inside = column >= 0 && column < columns && row >= 0 && row < rows;
      return inside && isSet(row * columns + column);
    },
    count: found.length,
    at(index) {
      const place = found[index] as number;
      return {
        x: west + cell * ((place % columns) + 0.5),
        z: north + cell * (Math.floor(place / columns) + 0.5),
      };
    },
  };
}

/** All of the straight way between two places is forest ground; it is asked every 10 cm. */
export function woodBetween({ has }: Places, from: Spot, to: Spot): boolean {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.1);
  for (let step = 1; step <= steps; step++) {
    const share = step / steps;
    if (!has(from.x + (to.x - from.x) * share, from.z + (to.z - from.z) * share)) return false;
  }
  return true;
}
