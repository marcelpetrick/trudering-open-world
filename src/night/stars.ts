// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: reads the stars that tools/cut_stars.py wrote; the format stands there. REQ-080: a file
 * that is missing or broken gives a night without stars and the reason, never an error.
 */
import { optional } from "../guard/files";

/** "STA1", read as one number with the low byte first. */
const MAGIC = 0x31415453;
const HEAD = 8;
const RECORD = 9;

export interface Star {
  /** Right ascension and declination of the catalogue (J2000), in degrees. */
  readonly ra: number;
  readonly dec: number;
  /** Small is bright: Sirius has -1.44, the weakest star that an eye sees about 6. */
  readonly magnitude: number;
  /** Red, green and blue in sRGB, 0 to 255; the largest is 255. */
  readonly colour: readonly [number, number, number];
}

export interface StarList {
  /** The brightest first. */
  readonly stars: readonly Star[];
  /** Why there are none. */
  readonly problem: string | undefined;
}

function parseStars(bytes: ArrayBuffer): Star[] {
  const data = new DataView(bytes);
  if (bytes.byteLength < HEAD || data.getUint32(0, true) !== MAGIC) {
    throw new Error("has no head of a star file");
  }
  const count = data.getUint32(4, true);
  if (count === 0 || bytes.byteLength !== HEAD + count * RECORD) {
    throw new Error(`has ${bytes.byteLength} bytes for ${count} stars`);
  }
  let before = -Infinity;
  return Array.from({ length: count }, (_, index) => {
    const at = HEAD + index * RECORD;
    const ra = data.getUint16(at, true) / 100;
    const dec = data.getInt16(at + 2, true) / 100;
    const magnitude = data.getInt16(at + 4, true) / 100;
    if (ra >= 360 || Math.abs(dec) > 90 || magnitude < before) {
      throw new Error(`star ${index} has wrong numbers`);
    }
    before = magnitude;
    const colour = [data.getUint8(at + 6), data.getUint8(at + 7), data.getUint8(at + 8)] as const;
    return { ra, dec, magnitude, colour };
  });
}

/** Loads the stars; `load` fetches the file and may fail. */
export async function loadStars(load: () => Promise<ArrayBuffer>): Promise<StarList> {
  let problem: string | undefined;
  const stars = await optional(
    "The file of the stars",
    async () => parseStars(await load()),
    [],
    (text) => (problem = text),
  );
  return { stars, problem };
}
