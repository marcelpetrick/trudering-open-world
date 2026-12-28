// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: where grass grows, as one bit for each square metre. The map of the land classes knows
 * parks and meadows, but most gardens have no class; there the green of the aerial photo decides.
 */
import { isPlantOrSoil, STRIP_ROWS, type SoftGroundTools } from "../fx/softBits";

/** The land classes of the pipeline (landclass.py): 2 is forest, 3 is paved land and 4 is water. */
const NO_CLASS = 0;
const GRASS = 1;
/** Redder than a lawn by more than this it is bare soil. */
const BROWN = 6;

/** Whether grass grows on a square metre of this class and with this colour in the photo. */
export function isLawn(kind: number, r: number, g: number, b: number): boolean {
  if (kind !== GRASS && kind !== NO_CLASS) return false;
  return isPlantOrSoil(r, g, b) && (kind === GRASS || r - g <= BROWN);
}

export interface LawnRequest {
  readonly classes: Blob;
  readonly photo: Blob;
  /** The size of the world (m). */
  readonly width: number;
  readonly height: number;
}

/** Reads both pictures, one after the other: decoded, each takes about 60 MB. */
export async function readLawnBits(
  { classes, photo, width, height }: LawnRequest,
  open: SoftGroundTools["open"],
): Promise<Uint8Array> {
  async function read(
    file: Blob,
    use: (cell: number, pixels: ArrayLike<number>, at: number) => void,
  ) {
    const picture = await open(file, width, height);
    for (let top = 0; top < height; top += STRIP_ROWS) {
      const count = Math.min(STRIP_ROWS, height - top);
      const pixels = picture.rows(top, count);
      for (let i = 0; i < width * count; i++) use(top * width + i, pixels, 4 * i);
    }
    picture.close();
  }
  const kinds = new Uint8Array(width * height);
  await read(classes, (cell, pixels, at) => {
    kinds[cell] = pixels[at] as number;
  });
  const bits = new Uint8Array(Math.ceil(kinds.length / 8));
  await read(photo, (cell, pixels, at) => {
    const [r, g, b] = [pixels[at], pixels[at + 1], pixels[at + 2]] as [number, number, number];
    if (isLawn(kinds[cell] as number, r, g, b))
      bits[cell >> 3] = (bits[cell >> 3] as number) | (1 << (cell & 7));
  });
  return bits;
}
